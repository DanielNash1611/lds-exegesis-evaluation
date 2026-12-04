import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { readProjectFileText } from "../services/project-file.js";
import { normalizeBookName } from "../services/scriptures/reference-parser.js";

// The host caches widget HTML by URI. Keep this endpoint and its storage stable.
export const ORIGINAL_READER_URI = "ui://exegesis/original-reader-v4.html";
export const LEGACY_ORIGINAL_READER_URIS = ["ui://exegesis/original-reader-v3.html", "ui://exegesis/original-reader-v2.html", "ui://exegesis/original-reader-v1.html"] as const;
export const readerWorkId = z.enum(["bom","dc","dc1833","pearl","bible"]);
export type ReaderWorkId = z.infer<typeof readerWorkId>;

export const originalSource = {
  edition: "1830 Palmyra first edition",
  transcription: "Joseph Smith Papers",
  url: "https://www.josephsmithpapers.org/paper-summary/book-of-mormon-1830/1",
  alignment: "BYU OpenScripture",
  alignmentUrl: "https://github.com/BYU-ODH/OpenScripture/tree/b1cad8239c0909ee1afe4a1e010ce93a271a6a18",
  note: "Modern verse numbers are approximate navigation aids; the wording is from the 1830 edition."
};

type Edition = {edition:string;transcription:string;url:string;note:string;alignment?:string;alignmentUrl?:string};
const editions: Record<ReaderWorkId, {name:string;example:string;source:Edition;file:string}> = {
  bom:{name:"Book of Mormon",example:"Mosiah 2:17",source:originalSource,file:"original-reader-1830"},
  dc:{name:"Doctrine and Covenants",example:"D&C 1:1",file:"reader-dc",
    source:{edition:"1835 Kirtland printing",transcription:"Joseph Smith Papers",
      url:"https://www.josephsmithpapers.org/paper-summary/doctrine-and-covenants-1835/1",
      note:"Familiar references are approximate. Later material opens the official edition when no imported historical witness is available."}},
  dc1833:{name:"Doctrine and Covenants",example:"D&C 1:1",file:"reader-dc1833",
    source:{edition:"1833 Book of Commandments",transcription:"Joseph Smith Papers",
      url:"https://www.josephsmithpapers.org/paper-summary/book-of-commandments-1833/1",
      note:"The surviving print is incomplete. Where present, manuscript excerpts and the 1890 declaration are labeled separately."}},
  pearl:{name:"Pearl of Great Price",example:"Abraham 1:1",file:"reader-pearl",
    source:{edition:"1851 Liverpool edition",transcription:"1851 facsimile and transcription",
      url:"https://en.wikisource.org/wiki/Pearl_of_Great_Price_(1851)",
      note:"Some modern verse numbers have no surviving aligned reading in this edition."}},
  bible:{name:"Holy Bible",example:"John 3:16",file:"reader-bible",
    source:{edition:"1873 Cambridge Paragraph Bible",transcription:"eBible Cambridge Paragraph Bible",
      url:"https://ebible.org/find/details.php?id=engkjvcpb",
      note:"King James Version in the Cambridge Paragraph Bible. Modern reference numbers are used for navigation."}},
};

type Part = { ref: string | null; text: string; editorialOmission?:boolean;sourceUrl?:string };
type Chapter = { number: number; title: string; modernRange: string; paragraphs: { kind: string; parts: Part[] }[];
  sourceUrl?:string; officialUrl?:string; relatedSources?:{label:string;url:string}[]; coverageNote?:string;
  editionLabel?:string; historicalLabel?:string; historicalOrder?:number; access?:"source-link" };
type Book = { slug: string; name: string; chapters: Chapter[] };
type Location = { book: string; chapter: number; work?: ReaderWorkId };
type Verse = { reference:string; location: Location; parts: string[]; sourceUrl?:string; normalized?:string };
type Row = {chapter:Chapter;firstRef?:string;position:number;location:Location};
type Index = { books: Book[]; references: Map<string, Verse>; rows: Map<string, Row>;
  locations: Location[]; modern: Map<string, Map<number, string>>; chaptersByTitle:Map<string,Row>; aliases: Map<string,Book> };

const cached = new Map<ReaderWorkId, Index>();
const workIds = Object.keys(editions) as ReaderWorkId[];
function location(work:ReaderWorkId, book:string, chapter:number): Location {
  return work === "bom" ? {book,chapter} : {work,book,chapter};
}
function key(input:string) {
  return input.normalize("NFKC").toLowerCase()
    .replace(/\bfirst\b/gu,"1").replace(/\bsecond\b/gu,"2").replace(/\bthird\b/gu,"3")
    .replace(/[^\p{L}\p{N}]/gu,"");
}
function refKey(input:string) {
  const normalized=input.replace(/^psalm(?=\s+\d)/iu,"Psalms");
  const numbered=/(\d+):(\d+)$/u.exec(normalized);
  return numbered ? key(normalized.slice(0,numbered.index))+" "+numbered[1]+":"+numbered[2] : key(normalized);
}
function normalizePhrase(text:string) {
  return text.normalize("NFKD").toLowerCase().replace(/\p{M}/gu,"").replace(/[’']/gu,"")
    .replace(/[^\p{L}\p{N}]+/gu," ").trim();
}
const extraAliases: Record<string,string[]> = {
  "1 Nephi":["1 ne","1 ne.","1 n"],"2 Nephi":["2 ne","2 ne.","2 n"],"3 Nephi":["3 ne"],"4 Nephi":["4 ne"],
  "Doctrine and Covenants":["d&c","dc","d and c","doctrine covenants","section"],"Official Declarations":["official declaration","od"],
  "Joseph Smith—History":["jsh","js-h","joseph smith history"],
  "Joseph Smith—Matthew":["jsm","js-m","joseph smith matthew"],
  "Articles of Faith":["article of faith","a of f","aof"],"Psalms":["psalm","psa","ps"],
  "John":["jn","jhn"],"Matthew":["mt","mat"],"Mark":["mk","mrk"],"Luke":["lk","luk"],
  "Abraham":["abr","ab"],"Genesis":["gn"],"Revelation":["rv","revelations"],"Song of Solomon":["song of songs","sng"]
};
function corpus(work:ReaderWorkId):Index {
  const existing = cached.get(work);
  if(existing) return existing;
  const books = JSON.parse(gunzipSync(Buffer.from(
    readProjectFileText("fixtures/"+editions[work].file+".json.gz.b64"),"base64"
  )).toString("utf8")) as Book[];
  const result:Index = {books,references:new Map(),rows:new Map(),locations:[],modern:new Map(),chaptersByTitle:new Map(),aliases:new Map()};
  for(const book of books){
    for(const alias of [book.name,book.slug,...(extraAliases[book.name]??[])]) result.aliases.set(key(alias),book);
    // Some historical display labels use an em dash or a typographic hyphen.
    if(book.slug==="js-h")for(const alias of ["js history","joseph smith—history","jsh"])result.aliases.set(key(alias),book);
    if(book.slug==="js-m")for(const alias of ["js matthew","joseph smith—matthew","jsm"])result.aliases.set(key(alias),book);
    const modern = new Map<number,string>();
    result.modern.set(book.slug,modern);
    for(const chapter of book.chapters){
      const loc=location(work,book.slug,chapter.number);
      const row:Row={chapter,location:loc,position:result.locations.length};
      result.rows.set(book.slug+":"+chapter.number,row);
      result.chaptersByTitle.set(key(chapter.title),row);
      result.locations.push(loc);
      for(const paragraph of chapter.paragraphs)for(const part of paragraph.parts){
        if(!part.ref)continue;
        row.firstRef ??= part.ref;
        const rk=refKey(part.ref);
        let verse=result.references.get(rk);
        if(!verse){
          verse={reference:part.ref,location:loc,parts:[],sourceUrl:part.sourceUrl};
          result.references.set(rk,verse);
        }
        verse.parts.push(part.text);
        const n=/(\d{1,3}):\d{1,3}$/u.exec(part.ref);
        if(n&&!modern.has(Number(n[1])))modern.set(Number(n[1]),part.ref);
      }
    }
  }
  cached.set(work,result);
  return result;
}

export const readerWorkShape = { work:readerWorkId.optional() };
export const readerChapterShape = {
  ...readerWorkShape, book:z.string().regex(/^[a-z0-9-]{1,32}$/u),chapter:z.number().int().min(1).max(150)
};
export const readerPassageShape = { ...readerWorkShape,reference:z.string().trim().min(3).max(90) };
export const readerSearchShape = {
  ...readerWorkShape,query:z.string().trim().min(1).max(120),scope:z.enum(["work","library"]).optional()
};
export function readerWorks() {
  return workIds.map(id=>({id,name:editions[id].name,edition:editions[id].source.edition,example:editions[id].example}));
}
export function readerCatalog(work:ReaderWorkId="bom") {
  const index=corpus(work);
  return index.books.map(({slug,name,chapters})=>({
    slug,name,chapters:chapters.map(({number,title,modernRange,historicalLabel,historicalOrder,access})=>work==="bible"?{number}:({
      number,title,modernRange,historicalLabel,historicalOrder,access,
      modernAnchor:index.rows.get(slug+":"+number)?.firstRef
    })),
    ...(work==="bom" || work==="bible" ? {} : {
      modernChapters:[...(index.modern.get(slug)??new Map<number,string>())].map(([number,reference])=>({number,reference}))
    })
  }));
}
export function readerLibrary(work:ReaderWorkId="bom"){
  const index=corpus(work), first=index.locations[0];
  return {work,works:readerWorks(),catalog:readerCatalog(work),source:editions[work].source,
    initial:originalChapter(first.book,first.chapter,work)};
}
export function originalChapter(bookSlug:string,chapterNumber:number,work:ReaderWorkId="bom"){
  const index=corpus(work),row=index.rows.get(bookSlug+":"+chapterNumber);
  const book=index.books.find(x=>x.slug===bookSlug);
  if(!book||!row)return {ok:false as const,error:"That chapter was not found in this edition."};
  const {chapter,position,firstRef}=row;
  const source={...editions[work].source,
    ...(chapter.editionLabel?{edition:chapter.editionLabel}:{}),
    ...(chapter.sourceUrl?{url:chapter.sourceUrl}:{}),
    ...(chapter.coverageNote?{note:chapter.coverageNote}:{})};
  return {ok:true as const,work,source,book:book.name,slug:book.slug,chapter,firstRef,
    previous:index.locations[position-1]??null,next:index.locations[position+1]??null};
}

type Reference = {bookText:string;chapter:number;verse?:number;endVerse?:number};
function parseReference(input:string):Reference | undefined {
  const match=/^(.+?)\s*(\d{1,3})(?:\s*[:.]\s*(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?)?$/u.exec(input.trim());
  if(!match||!/[\p{L}]/u.test(match[1]))return;
  return {bookText:match[1].trim(),chapter:Number(match[2]),verse:match[3]===undefined?undefined:Number(match[3]),
    endVerse:match[4]===undefined?undefined:Number(match[4])};
}
function matchBook(index:Index,word:string):Book | undefined {
  const alias=index.aliases.get(key(word));
  if(alias)return alias;
  const normalized=normalizeBookName(word);
  return normalized ? index.aliases.get(key(normalized)) : undefined;
}
function displayBook(book:Book) { return book.slug==="doctrine-and-covenants"?"D&C":book.name; }
function finding(index:Index,book:Book,chapter:number,verse?:number) {
  const prefix=displayBook(book)+" "+chapter;
  const anchor=verse!==undefined ?
    index.references.get(refKey(prefix+":"+verse)):
    index.references.get(refKey(index.modern.get(book.slug)?.get(chapter)??""));
  if(anchor)return {anchor,row:index.rows.get(book.slug+":"+anchor.location.chapter),prefix};
  const row=index.rows.get(book.slug+":"+chapter);
  return {row,prefix,anchor:undefined};
}

export function originalPassage(input:string,work:ReaderWorkId="bom") {
  const parsed=parseReference(input);
  if(!parsed||parsed.verse===undefined)
    return {ok:false as const,error:"Enter a verse or same-chapter range like 1 Nephi 3:7 or Mosiah 2:16–18."};
  const {chapter,verse:start}=parsed;const finish=parsed.endVerse??start;
  const index=corpus(work),book=matchBook(index,parsed.bookText);
  if(!book||chapter<1||start<1||finish<start||finish-start>=12)
    return {ok:false as const,error:"Choose an aligned reference with at most 12 verses in one familiar chapter."};
  const verses:{reference:string;text:string;location:Location;sourceUrl?:string}[]=[];
  for(let n=start;n<=finish;n++){
    const {anchor}=finding(index,book,chapter,n);
    if(!anchor)return {ok:false as const,error:displayBook(book)+" "+chapter+":"+n+" is not present in this edition's aligned historical text."};
    verses.push({reference:anchor.reference,text:anchor.parts.join("").trim(),location:anchor.location,sourceUrl:anchor.sourceUrl});
  }
  const first=verses[0], page=originalChapter(first.location.book,first.location.chapter,work);
  return {ok:true as const,work,reference:first.reference+(finish>start?"–"+finish:""), location:first.location,verses,
    source:{...(page.ok?page.source:editions[work].source),...(first.sourceUrl?{url:first.sourceUrl}:{})}};
}

type Hit={work:ReaderWorkId;book:string;chapter:number;reference:string;text:string;edition:string;sourceUrl?:string;availability?:"source-link"|"historical-gap";matchingRefs?:string[]};
const resultLimit=24, resultTextLimit=300;
function snippet(text:string,rawQuery?:string){
  const value=text.replace(/\s+/gu," ").trim();
  const at=rawQuery?value.toLowerCase().indexOf(rawQuery.toLowerCase()):0;
  const start=Math.max(0,at-45);
  return (start?"…":"")+value.slice(start,start+resultTextLimit)+(value.length>start+resultTextLimit?"…":"");
}
export function searchReader(query:string,preferred:ReaderWorkId="bom",scope:"work"|"library"="library"){
  const term=query.trim();
  if(!term||term.length>120)return {ok:false as const,error:"Enter up to 120 characters to find a passage."};
  const searchable=scope==="work"?[preferred]:[...new Set<ReaderWorkId>([preferred,"bom","dc","pearl","bible"])];
  const parsed=parseReference(term);
  const results:Hit[]=[];
  let isReference=false;
  if(parsed)for(const work of searchable){
    const index=corpus(work),book=matchBook(index,parsed.bookText);
    if(!book)continue;
    isReference=true;
    const {anchor,row,prefix}=finding(index,book,parsed.chapter,parsed.verse);
    const actualRow = row ?? (book.slug==="official-declarations" ? index.chaptersByTitle.get(key(term)) : undefined);
    if(!actualRow)continue;
    const {chapter}=actualRow;
    const displayed=parsed.verse===undefined ? prefix : prefix+":"+parsed.verse;
    if(parsed.verse!==undefined&&!anchor&&work==="bom")continue;
    const target=anchor?.reference??(parsed.verse===undefined?actualRow.firstRef:undefined)??displayed;
    const availability=chapter.access||(!anchor&&parsed.verse!==undefined?"historical-gap" as const:undefined);
    const entries=anchor&&parsed.endVerse!==undefined?new Array(Math.min(12,Math.max(0,parsed.endVerse-(parsed.verse??0)+1))).fill(null).map((_,i)=>
      finding(index,book,parsed.chapter,(parsed.verse??0)+i).anchor).filter((v):v is Verse=>Boolean(v)):[];
    results.push({work,book:book.slug,chapter:actualRow.location.chapter,reference:target,
      text: anchor ? snippet((entries.length?entries:[anchor]).map(v=>v.parts.join("")).join(" ")) :
        chapter.coverageNote??(availability==="historical-gap"?"This reference is not aligned in the selected edition.":chapter.title),
      edition:chapter.editionLabel??editions[work].source.edition,sourceUrl:availability==="historical-gap"?(chapter.officialUrl??chapter.sourceUrl):(anchor?.sourceUrl??chapter.sourceUrl),
      availability, matchingRefs:entries.length?entries.map(x=>x.reference):undefined});
  }
  if(isReference)return {ok:true as const,kind:"reference" as const,results};
  const phrase=normalizePhrase(term);
  if(phrase.length<2)return {ok:true as const,kind:"text" as const,results};
  // Each edition retains its own source and reference. Prefer the current edition.
  for(const work of searchable){
    const index=corpus(work);
    for(const verse of index.references.values()){
      const text=verse.parts.join("");
      const normalized=verse.normalized??(verse.normalized=normalizePhrase(text));
      if(!(" "+normalized+" ").includes(" "+phrase+" "))continue;
      const chapter=index.rows.get(verse.location.book+":"+verse.location.chapter)?.chapter;
      results.push({work,book:verse.location.book,chapter:verse.location.chapter,reference:verse.reference,text:snippet(text,term),
        edition:chapter?.editionLabel??editions[work].source.edition,sourceUrl:verse.sourceUrl??chapter?.sourceUrl});
      if(results.length>=resultLimit)return {ok:true as const,kind:"text" as const,results};
    }
  }
  return {ok:true as const,kind:"text" as const,results};
}
