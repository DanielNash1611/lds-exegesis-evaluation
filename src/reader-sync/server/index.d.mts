type Query = (sql:string,params:unknown[])=>Promise<Array<Record<string,any>>>;
export function dbFromUrl(connection:string):Query;
export function createSyncHandler(db:Query):(req:Request)=>Promise<Response>;
export function issuer(db:Query):{
 issue(owner:string,device:'android'|'chatgpt'):Promise<{ok:true;code:string;device:string;expiresAt:string}>;
 list(owner:string):Promise<unknown[]>;
 revoke(owner:string,deviceId:string):Promise<boolean>;
};
