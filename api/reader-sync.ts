// Add to existing Vercel handler before body parsing in a dedicated exact path.
// Imports resolve to a server-only copy of the sync module in the target repository.
import express, { type Request as ExpressRequest, type Response as ExpressResponse } from 'express';
import { Readable } from 'node:stream';
import { createSyncHandler, dbFromUrl } from '../src/reader-sync/server/index.mjs';

export async function vercelReaderSync(req: ExpressRequest,res: ExpressResponse) {
  if(req.method!=='POST')return res.status(405).set('Cache-Control','private, no-store').json({ok:false,error:'method_not_allowed'});
  const connection=process.env.SCRIPTURE_SYNC_API_DATABASE_URL;
  if(!connection)return res.status(503).set('Cache-Control','private, no-store').json({ok:false,error:'unavailable'});
  try {
    const reqHeaders=new Headers();
    for(const key of ['authorization','origin','content-type','content-length']){
      const value=req.header(key);if(value!==undefined)reqHeaders.set(key,value);
    }
    const response=await createSyncHandler(dbFromUrl(connection))(new globalThis.Request('https://reader-sync.invalid/reader-sync',{
      method:'POST',headers:reqHeaders,
      body:Readable.toWeb(req) as ReadableStream<Uint8Array>,duplex:'half'
    } as RequestInit));
    response.headers.forEach((value,key)=>res.setHeader(key,value));
    return res.status(response.status).send(await response.text());
  }catch {
    return res.status(503).set('Cache-Control','private, no-store').json({ok:false,error:'unavailable'});
  }
}

const app=express();
app.disable('x-powered-by');
app.use(vercelReaderSync); // The Vercel rewrite points only /reader-sync at this entry.
export default app;
