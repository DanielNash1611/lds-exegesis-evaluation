import { neon } from "@neondatabase/serverless";
import { createBookmarkStore, type BookmarkStore, type Sql } from "./reader-bookmark.js";

/** Optional on the private installation. Never falls back to another app's database. */
export function configuredReaderBookmarks(connection=process.env.SCRIPTURE_BOOKMARK_DATABASE_URL): BookmarkStore | undefined {
  if(!connection)return undefined;
  try {
    const url=new URL(connection);
    if (!["postgresql:","postgres:"].includes(url.protocol) || !url.hostname.endsWith(".neon.tech"))return undefined;
    const query=neon(connection);
    const sql:Sql=async <T extends object>(statement:string,values:readonly unknown[])=>{
      return await query.query(statement,[...values],{fetchOptions:{signal:AbortSignal.timeout(5000)}}) as T[];
    };
    return createBookmarkStore(sql);
  } catch {
    return undefined;
  }
}
