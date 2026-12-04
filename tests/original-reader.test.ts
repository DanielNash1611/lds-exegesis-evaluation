import { describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { createExegesisMcpServer } from "../src/mcp/server.js";
import { LEGACY_ORIGINAL_READER_URIS, ORIGINAL_READER_URI, originalChapter, originalPassage, readerCatalog } from "../src/mcp/original-reader.js";

describe("Original Reader extension", () => {
  it("covers all 15 books and 114 original chapters with their headings and paragraphs", () => {
    const catalog = readerCatalog();
    expect(catalog).toHaveLength(15);
    expect(catalog.flatMap(b => b.chapters)).toHaveLength(114);
    const chapter = originalChapter("1-nephi", 1);
    expect(chapter).toMatchObject({ ok: true, chapter: { title: "CHAPTER I." },
      firstRef: "1 Nephi 1:1", previous: null, next: { book: "1-nephi", chapter: 2 } });
    expect(chapter.ok && chapter.chapter.paragraphs[0].kind).toBe("preface");
    expect(originalChapter("moroni", 11)).toMatchObject({ ok: false });
  });

  it("returns the 1830 transcription, locates familiar references and validates bounded ranges", () => {
    const result = originalPassage("mosiah 2:16–18");
    expect(result).toMatchObject({ ok: true, reference: "Mosiah 2:16–18", source: { edition: "1830 Palmyra first edition" } });
    expect(result.ok && result.verses).toHaveLength(3);
    expect(result.ok && result.verses[1].text).toMatch(/service of your fellow beings/i);
    for (const invalid of ["John 3:16", "1 Nephi 1:0", "Moroni 10:8-2", "1 Nephi 1:1-25", "Mosiah 2:17; 2:18", "Mosiah 2:999"])
      expect(originalPassage(invalid).ok).toBe(false);
  });

  it("exposes sidebar/thread entrypoints and 1830 results alongside the unchanged evaluation tools", async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({name:"study-test", version:"1"});
    const server = createExegesisMcpServer();
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    try {
      const {tools} = await client.listTools();
      expect(tools.find(t=>t.name==="open_scripture_reader")?._meta).toMatchObject({
        ui: {resourceUri: ORIGINAL_READER_URI},
        "openai/ui": {entrypoints: [{type:"global"},{type:"thread"}]}
      });
      expect(tools.find(t=>t.name==="read_original_chapter")?._meta?.ui).toMatchObject({visibility:["app"]});
      const widget = await client.readResource({uri:ORIGINAL_READER_URI});
      for (const uri of LEGACY_ORIGINAL_READER_URIS) {
        const legacy = await client.readResource({uri});
        expect(legacy.contents[0]).toEqual({...widget.contents[0], uri});
      }
      expect(widget.contents[0]).toMatchObject({uri:ORIGINAL_READER_URI,mimeType:"text/html;profile=mcp-app"});
      const open = await client.callTool({name:"open_scripture_reader",arguments:{}});
      expect(open._meta).toMatchObject({initial:{ok:true,slug:"1-nephi"}});
      expect(open.structuredContent).toBeUndefined();
      const passage = await client.callTool({name:"read_original_passage",arguments:{reference:"Alma 32:21"}});
      expect(passage.structuredContent).toMatchObject({ok:true,reference:"Alma 32:21"});
      const study = await client.callTool({name:"evaluate_exegesis_contract",arguments:{userText:"A study of faith and hope.",passage:"Alma 32:21",requestedDepth:"quick"}});
      expect(study.structuredContent).toMatchObject({requiredSections:expect.arrayContaining(["Textual grounding","Alternative plausible readings"])});
    } finally {
      await Promise.all([client.close(),server.close()]);
    }
  });
});
