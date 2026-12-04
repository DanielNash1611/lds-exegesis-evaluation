import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { describe, expect, it } from "vitest";
import { registerBookmarkTools } from "../src/mcp/reader-bookmark-tools.js";
import { configuredReaderBookmarks } from "../src/services/configured-reader-bookmarks.js";
import { bookmarkOwnerKey, checkedPlace, createBookmarkStore, type Sql } from "../src/services/reader-bookmark.js";

describe("private reading bookmarks",()=>{
  it("accepts canonical single destinations, no notes or invalid works",()=>{
    expect(checkedPlace({work:"dc", reference:" D&C  121:7 "})).toEqual({work:"dc",reference:"D&C 121:7"});
    expect(checkedPlace({work:"dc", reference:"Official Declaration 1"})?.reference).toBe("Official Declaration 1");
    expect(checkedPlace({work:"bible", reference:"John 3:16-17"})).toBeNull();
    expect(checkedPlace({work:"bad", reference:"John 3:16"})).toBeNull();
    expect(checkedPlace({work:"bom", reference:"Personal study note"})).toBeNull();
    expect(checkedPlace({work:"bom", reference:"Private note 1:2"})).toBeNull();
    expect(checkedPlace({work:"pearl", reference:"Joseph Smith—History 1:1"})?.work).toBe("pearl");
    expect(checkedPlace({work:"dc", reference:"Official Declaration 1 · Salutation"})?.work).toBe("dc");
  });

  it("pseudonymizes Site identity and fails closed without feature-specific configuration",async()=>{
    const secret="1234567890123456789012345678901234567890";
    const a=await bookmarkOwnerKey("alpha",secret);
    expect(a).toMatch(/^[0-9a-f]{64}$/u);
    expect(await bookmarkOwnerKey("alpha",secret)).toBe(a);
    expect(await bookmarkOwnerKey("beta",secret)).not.toBe(a);
    await expect(bookmarkOwnerKey("alpha","short")).rejects.toThrow();
    expect(configuredReaderBookmarks("")).toBeUndefined();
    expect(configuredReaderBookmarks("postgres://host.unexpected.test/database")).toBeUndefined();
    expect(configuredReaderBookmarks("https://host.example.neon.tech/database")).toBeUndefined();
  });

  it("makes bookmark tools app-only and excludes capabilities and coordinates from model-facing content",async()=>{
    const [clientTransport,serverTransport]=InMemoryTransport.createLinkedPair();
    const client=new Client({name:"privacy-test",version:"1.0.0"});
    const server=new McpServer({name:"bookmark-test",version:"1.0.0"});
    const queries:{statement:string;values:readonly unknown[]}[]=[];
    const sql:Sql=async <T extends object>(statement:string,values:readonly unknown[])=>{
      queries.push({statement,values});
      return [{work:"bom",reference:"1 Nephi 11:18",revision:2,updated_at:"2026-12-04T05:15:00.000Z"}] as unknown as T[];
    };
    registerBookmarkTools(server,createBookmarkStore(sql));
    await server.connect(serverTransport);
    await client.connect(clientTransport);
    try {
      for (const t of (await client.listTools()).tools){
        expect(t._meta?.ui).toEqual({visibility:["app"]});
      }
      const code="pair1_"+"e".repeat(32);
      const response=await client.callTool({name:"pair_bookmark",arguments:{code:"  "+code.toUpperCase().replace("_","_\u200b ")+"  "}});
      const result=response._meta?.result as {ok:boolean;syncToken:string};
      expect(result.ok).toBe(true);
      expect(result.syncToken).toMatch(/^br1_[0-9a-f]{64}$/u);
      expect(JSON.stringify(response.content)).not.toContain(result.syncToken);
      expect(JSON.stringify(response.content)).not.toContain("Nephi");
      expect(queries[0].values[0]).toBe(Buffer.from(await crypto.subtle.digest("SHA-256",new TextEncoder().encode(code))).toString("hex"));
      expect(queries[0].values).not.toContain(code);
      expect(queries[0].values).not.toContain(result.syncToken);
      expect(queries[0].values).toHaveLength(2);
    } finally {
      await client.close();
      await server.close();
    }
  });
});
