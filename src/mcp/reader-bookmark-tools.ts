import { registerAppTool } from "@modelcontextprotocol/ext-apps/server";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { type BookmarkResult, type BookmarkStore } from "../services/reader-bookmark.js";

const token=z.string().regex(/^br1_[0-9a-f]{64}$/u);
const ownerVisibility={ ui:{visibility:["app" as const]} };

export function registerBookmarkTools(server: McpServer, store?: BookmarkStore) {
  const hiddenResponse=async (op: (()=>Promise<BookmarkResult>) | undefined) => {
    let result: BookmarkResult={ok:false,reason:"unavailable"};
    if (op) try { result=await op(); } catch { /* Never expose DB errors or credentials to ChatGPT. */ }
    return {content:[{type:"text" as const,text:result.ok?"Bookmark operation complete.":"Bookmark operation unavailable."}],_meta:{result}};
  };

  registerAppTool(server,"pair_bookmark",{
    title:"Link a private reading bookmark",
    description:"Pair this browser with the owner’s private reading position using a one-time code generated on the Original Reader site. Only the reader panel can use this action.",
    inputSchema:{code:z.string().max(80).transform(value=>value.replace(/[\s\u200b-\u200d\ufeff]/gu,"").toLowerCase()).pipe(z.string().regex(/^pair1_[0-9a-f]{32}$/u))},_meta:ownerVisibility,
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false,idempotentHint:false},
  },async ({code})=>hiddenResponse(store?()=>store.claimPairCode(code):undefined));

  registerAppTool(server,"read_bookmark",{
    title:"Read the linked private reading bookmark",
    description:"Read this browser’s linked private reading position.",
    inputSchema:{syncToken:token},_meta:ownerVisibility,
    annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false,idempotentHint:true},
  },async ({syncToken})=>hiddenResponse(store?()=>store.readForToken(syncToken):undefined));

  registerAppTool(server,"write_bookmark",{
    title:"Update the linked private reading bookmark",
    description:"Replace the current reading position only when its previous revision matches.",
    inputSchema:{
      syncToken:token,
      bookmark:z.object({work:z.enum(["bom","dc","dc1833","pearl","bible"]),reference:z.string().trim().min(1).max(72)}),
      expectedRevision:z.number().int().min(0).max(2147483646),
    },
    _meta:ownerVisibility,
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false,idempotentHint:true},
  },async ({syncToken,bookmark,expectedRevision})=>hiddenResponse(store?()=>store.writeForToken(syncToken,bookmark,expectedRevision):undefined));
}
