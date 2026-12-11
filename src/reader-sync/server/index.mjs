import { neon } from '@neondatabase/serverless';
import { Body, Device, ownerPattern, tokenPattern } from './protocol.mjs';
const maxBytes=128*1024;
const encoder=new TextEncoder();
const hex=(bytes)=>Array.from(bytes,x=>x.toString(16).padStart(2,'0')).join('');
const random=(length)=>hex(crypto.getRandomValues(new Uint8Array(length)));
const hash=async x=>hex(new Uint8Array(await crypto.subtle.digest('SHA-256',encoder.encode(x))));
const headers={'Cache-Control':'private, no-store, max-age=0','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer','X-Robots-Tag':'noindex, nofollow'};
const json=(body,status=200)=>Response.json(body,{status,headers});
export function dbFromUrl(connection){
 const url=new URL(connection);
 if(!['postgres:','postgresql:'].includes(url.protocol)||!url.hostname.endsWith('.neon.tech')) throw new Error('Reader sync database configuration unavailable');
 const db=neon(connection);
 return (q,args)=>db.query(q,args,{fetchOptions:{signal:AbortSignal.timeout(5000)}});
}
export function issuer(db){
 return {
   // Call only AFTER existing private Site account validation, never from the public API.
   async issue(owner,device){
    if(!ownerPattern.test(owner)||!Device.safeParse(device).success)throw new Error('Invalid account or target');
    const code='rs1_'+random(16);
    const [row]=await db('SELECT reader_sync.issue_pair($1,$2,$3) AS expires_at',[owner,await hash(code),device]);
    return {ok:true,code,device,expiresAt:new Date(row.expires_at).toISOString()};
   },
   async list(owner){if(!ownerPattern.test(owner))throw new Error('Invalid account');const [r]=await db('SELECT reader_sync.list_devices($1) AS result',[owner]);return r.result;},
   async revoke(owner,id){
    if(!ownerPattern.test(owner)||!/^[a-f0-9-]{36}$/u.test(id))throw new Error('Invalid account/device');
    const [r]=await db('SELECT reader_sync.revoke_device($1,$2::uuid) AS result',[owner,id]);return r.result;
   }
 };
}
async function readBounded(req){
 if (Number(req.headers.get('content-length'))>maxBytes) return {failure:413};
 if (!/^application\/json(?:\s*;.*)?$/iu.test(req.headers.get('content-type')||''))return {failure:415};
 const stream=req.body?.getReader();if(!stream)return {failure:400};
 const decoder=new TextDecoder('utf-8',{fatal:true});let text='',n=0;
 try{
  while (true){
   const {value,done}=await stream.read();if(done)break;
   n+=value.byteLength;if(n>maxBytes){await stream.cancel();return {failure:413};}
   text+=decoder.decode(value,{stream:true});
  }
  return {input:JSON.parse(text+decoder.decode())};
 }catch{return {failure:400};}
}
export function createSyncHandler(db){
 return async function handle(req){
  if(req.method!=='POST')return json({ok:false,error:'method_not_allowed'},405);
  // Only native/worker requests. Never use ambient browser credentials or
  // cross-origin CORS access; the private plugin calls through its MCP server.
  if(req.headers.has('origin'))return json({ok:false,error:'unavailable'},403);
  const body=await readBounded(req);if(body.failure)return json({ok:false,error:'invalid_request'},body.failure);
  const parsed=Body.safeParse(body.input);
  if(!parsed.success)return json({ok:false,error:'invalid_request'},400);
  const args=parsed.data;
  try{
   if(args.action==='claim'){
    const token='rd1_'+random(32);
    const [row]=await db('SELECT reader_sync.claim_pair($1,$2,$3,$4::uuid) AS result',[await hash(args.code),args.device,await hash(token),crypto.randomUUID()]);
    return row?.result?json({ok:true,token,...row.result}):json({ok:false,error:'invalid_or_expired_code'},401);
   }
   const token=req.headers.get('authorization')?.replace(/^Bearer /u,'')||'';
   if(!tokenPattern.test(token))return json({ok:false,error:'not_linked'},401);
   const secret=await hash(token);
   if(args.action==='unlink'){
    const [row]=await db('SELECT reader_sync.unlink($1) AS result',[secret]);
    return row?.result?json({ok:true}):json({ok:false,error:'not_linked'},401);
   }
   const [row]=await db('SELECT reader_sync.exchange($1,$2::jsonb,$3) AS result',[secret,JSON.stringify(args.changes),args.after??'']);
   return row?.result?json({ok:true,...row.result}):json({ok:false,error:'not_linked'},401);
  }catch(error){
   // Never log or return DB errors, note text, tokens, or connection information.
   if(error?.code==='54000')return json({ok:false,error:'limit_reached'},409);
   return json({ok:false,error:'unavailable'},503);
  }
 };
}
