import {describe,expect,it} from "vitest";
import {originalChapter,originalPassage,readerCatalog,readerWorks,readerLibrary,searchReader,type ReaderWorkId} from "../src/mcp/original-reader.js";

describe("historical reader library",()=>{
  const counts:Record<ReaderWorkId,[number,number]>={bom:[15,114],dc:[2,140],dc1833:[2,140],pearl:[5,16],bible:[66,1189]};
  it("includes all five work/edition choices, without loading all text in the catalog",()=>{
    expect(readerWorks().map(x=>x.id)).toEqual(Object.keys(counts));
    for(const [work,[books,chapters]] of Object.entries(counts)){
      const data=readerLibrary(work as ReaderWorkId);
      expect(data.catalog).toHaveLength(books);
      expect(data.catalog.flatMap(b=>b.chapters)).toHaveLength(chapters);
      expect(data.initial.ok).toBe(true);
      expect(JSON.stringify(data).length).toBeLessThan(60_000);
    }
  });
  it("opens Bible chapters through Psalm 150 and keeps work on relative navigation",()=>{
    expect(originalChapter("ps",150,"bible")).toMatchObject({ok:true,work:"bible",firstRef:"Psalms 150:1",
      next:{work:"bible",book:"prov",chapter:1}});
    expect(readerCatalog("pearl").find(x=>x.slug==="moses")?.modernChapters).toContainEqual({number:6,reference:"Moses 6:43"});
  });
  it("distinguishes historical documents, printed editions, and official-source links",()=>{
    const p=originalPassage("D&C 121:34","dc");
    expect(p).toMatchObject({ok:true,work:"dc",source:{edition:"Historical document excerpt",url:expect.stringContaining("circa-22-march-1839")}});
    expect(p.ok&&p.verses[0].text).toMatch(/ma\[n\]y called but few are chosen/i);
    expect(originalPassage("D&C 2:1","dc").ok).toBe(false);
    expect(originalChapter("doctrine-and-covenants",2,"dc")).toMatchObject({ok:true,
      chapter:{access:"source-link",paragraphs:[],sourceUrl:expect.stringContaining("/dc/2")}});
    expect(originalChapter("official-declarations",1,"dc")).toMatchObject({ok:true,source:{edition:"1890 Manifesto and conference acceptance"}});
    expect(originalChapter("official-declarations",2,"dc")).toMatchObject({ok:true,chapter:{access:"source-link",paragraphs:[]}});
    expect(originalPassage("Moses 6:1","pearl").ok).toBe(false);
    expect(originalPassage("Moses 6:43","pearl").ok).toBe(true);
  });
  it("handles aliases, editions, dense references and different chapter/verse addresses",()=>{
    const first=originalPassage("Gen 1:23","bible"), second=originalPassage("Genesis12:3","bible");
    expect(first).toMatchObject({ok:true,reference:"Genesis 1:23"});
    expect(second).toMatchObject({ok:true,reference:"Genesis 12:3"});
    expect(first.ok&&first.verses[0].text).not.toBe(second.ok&&second.verses[0].text);
    expect(searchReader("1 Ne 2:2","bom","work")).toMatchObject({kind:"reference",results:[
      {work:"bom",book:"1-nephi",chapter:1,reference:"1 Nephi 2:2"}
    ]});
    expect(searchReader("JSH 1:17","bom","library")).toMatchObject({kind:"reference",results:[
      {work:"pearl",book:"js-h",chapter:1,reference:expect.stringMatching(/History 1:17$/u)}
    ]});
    expect(searchReader("John 3:16","bom","work")).toMatchObject({results:[]});
    expect(searchReader("Mosiah 2:16-18","bible","library")).toMatchObject({kind:"reference",results:[
      {work:"bom",chapter:1,matchingRefs:["Mosiah 2:16","Mosiah 2:17","Mosiah 2:18"]}
    ]});
  });
  it("bounds phrase searches and points coverage requests to the right historical book",()=>{
    expect(searchReader("so loved the world","bible","work")).toMatchObject({kind:"text",results:[
      {work:"bible",book:"john",chapter:3,reference:"John 3:16",text:expect.stringContaining("so loved the world")}
    ]});
    expect(searchReader("D&C 2:1","dc","work")).toMatchObject({kind:"reference",results:[
      {work:"dc",book:"doctrine-and-covenants",chapter:2,availability:"source-link"}
    ]});
    const common=searchReader("the","bible","library");
    expect(common.ok&&common.results).toHaveLength(24);
    expect(common.ok&&common.results.every(x=>x.text.length<=302)).toBe(true);
    expect(searchReader("x".repeat(121)).ok).toBe(false);
  });
});
