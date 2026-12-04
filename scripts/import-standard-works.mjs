// Imports historical data only. Input is the Original Reader public/data directory.
// No modern copies, account data, editorial notes or variant databases are exported.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const input = process.argv[2];
if (!input) throw new Error("Usage: node scripts/import-standard-works.mjs /path/to/OriginalReader/public/data");
const read = file => JSON.parse(readFileSync(join(input, file), "utf8"));
const sourceDocuments = read("dc-source-documents.json");
const historicalSections = new Set([121, 122, 123, 127, 136, 138]);
const counts = { dc: [2, 140], dc1833: [2, 140], pearl: [5, 16], bible: [66, 1189] };
const safeSource = value => {
  if (!value) return undefined;
  const url = new URL(value);
  if (url.protocol!=="https:" || url.username || url.password || !["www.josephsmithpapers.org","catalog.churchofjesuschrist.org","history.churchofjesuschrist.org","www.churchofjesuschrist.org","en.wikisource.org","archive.org"].includes(url.hostname))
    throw new Error("Unverified source URL host: "+url.hostname);
  return url.href;
};
const modern = item => item.historicalUnavailable === true || item.sourceEdition === "modern-2013" || item.witness === "modern" || item.coverageStatus === "modern-only";
const oldParagraphs = paragraphs => paragraphs.filter(p => !modern(p)).map(p => ({
  kind: p.kind ?? (p.label && p.parts.every(x=>!x.ref) ? "preface" : "text"),
  ...(typeof p.historicalNumber === "string" ? {historicalNumber:p.historicalNumber} : {}),
  parts: p.parts.filter(s=>typeof s.text==="string" && s.text.length).map(({ref,text})=>({ref:ref||null,text}))
})).filter(p=>p.parts.length);
function manuscript(number) {
  const paragraphs=[], documents=[];
  const prefix="D&C "+number+":";
  for(const doc of sourceDocuments) {
    const refs=Object.keys(doc.anchors);
    if(!doc.excerptEnds||!refs.some(r=>r.startsWith(prefix))) continue;
    const sourceUrl=safeSource(doc.sourceUrl);
    documents.push({label:doc.title,url:sourceUrl});
    const blocks=new Map();
    const add=(index,part)=> {
      if(!blocks.has(index)) blocks.set(index,{kind:"text",parts:[]});
      blocks.get(index).parts.push(part);
    };
    for(const [idx,ref] of refs.entries()){
      if(!ref.startsWith(prefix))continue;
      const p=doc.anchors[ref],text=doc.paragraphs[p],s=doc.anchorOffsets[ref],next=refs[idx+1];
      const end=doc.excerptEnds[ref] ?? (next && doc.anchors[next]===p?doc.anchorOffsets[next]:text.length);
      if(!Number.isInteger(s)||!Number.isInteger(end)||s<0||s>=end||end>text.length)
        throw new Error("Invalid manuscript alignment: "+ref);
      if(idx>0 && refs[idx-1].startsWith(prefix) && Object.hasOwn(doc.excerptEnds,refs[idx-1]))
        add(p,{ref:null,text:" […] ",editorialOmission:true});
      add(p,{ref,text:text.slice(s,end),sourceUrl});
      if(ref==="D&C 136:42" && doc.paragraphs[p+1]) add(p+1,{ref,text:" "+doc.paragraphs[p+1],sourceUrl});
    }
    paragraphs.push(...blocks.values());
  }
  return {paragraphs,documents};
}
for(const [work,[expectedBooks,expectedChapters]] of Object.entries(counts)){
  const raw=read("works/"+work+"/books.json");
  const books=raw.map(({name,slug,chapters})=>({name,slug,chapters:chapters.map(ch=>{
    const n=ch.number;
    const isDC=work==="dc"||work==="dc1833";
    const declaration=slug==="official-declarations";
    let title=ch.title ?? ("Chapter "+n), paragraphs=modern(ch)?[]:oldParagraphs(ch.paragraphs);
    let sourceUrl=ch.sourceUrl, coverageNote=ch.coverageNote, editionLabel, relatedSources;
    let historicalLabel=ch.historicalLabel, historicalOrder=ch.historicalOrder;
    if (isDC && !declaration) {
      if (historicalSections.has(n)) {
        const source=manuscript(n);
        if(!source.paragraphs.length)throw new Error("Missing manuscript for "+n);
        paragraphs=source.paragraphs;
        title="D&C "+n+" · Historical document excerpt";
        sourceUrl=source.documents[0]?.url;
        relatedSources=source.documents;
        editionLabel="Historical document excerpt";
        coverageNote="Aligned excerpts from original documents, not part of this early printing. Bracketed ellipses mark gaps in the excerpt.";
      } else if (!paragraphs.length) {
        editionLabel="Official edition link";
        coverageNote="Not in the selected early printing. Open the official edition for this section.";
      } else {
        editionLabel=work==="dc"?"1835 Kirtland printing":"1833 Book of Commandments";
        if(ch.coverageStatus==="historical-with-modern-only-blocks")
          coverageNote="Only historical portions from this printing are shown. Read the official edition for the modern text.";
      }
    }
    if(declaration) {
      editionLabel=n===1?"1890 Manifesto and conference acceptance":"Official edition link";
      coverageNote=n===1?
        "The 1890 Manifesto and conference acceptance are included. Later excerpts and the study introduction are available in the official edition.":
        "Read the 1978 letter and sustaining vote in the official edition.";
    }
    if (work==="pearl") {
      editionLabel=paragraphs.length?"1851 Liverpool edition":"Official edition link";
      if(ch.paragraphs.some(modern)) {
        coverageNote=paragraphs.length?
          "Only the aligned 1851 text is shown. Read the official edition for later material.":
          "No text from the 1851 edition is available here. Open the official edition.";
        sourceUrl=ch.modernSourceUrl ?? sourceUrl;
        if(paragraphs.length&&ch.sourceUrl)relatedSources=[{label:"1851 source",url:safeSource(ch.sourceUrl)},{label:"Official edition",url:safeSource(sourceUrl)}];
      }
    }
    const result={
      number:n,title,modernRange:ch.modernRange??(declaration?"Official Declaration "+n:name+" "+n),
      ...(sourceUrl?{sourceUrl:safeSource(sourceUrl)}:{}), ...((isDC&&!declaration)?{officialUrl:"https://www.churchofjesuschrist.org/study/scriptures/dc-testament/dc/"+n+"?lang=eng"}:{}),
      ...(coverageNote?{coverageNote}:{}), ...(editionLabel?{editionLabel}:{}), ...(relatedSources?{relatedSources}:{}),
      ...(historicalLabel?{historicalLabel}:{}), ...(historicalOrder?{historicalOrder}:{}),
      ...(!paragraphs.length?{access:"source-link"}:{}),paragraphs
    };
    if (!paragraphs.length && !sourceUrl) throw new Error("A link-only chapter needs a source: "+work+":"+name+":"+n);
    return result;
  })}));
  const actual=books.reduce((sum,b)=>sum+b.chapters.length,0);
  if(books.length!==expectedBooks||actual!==expectedChapters)throw new Error("Unexpected "+work+" coverage");
  const payload=gzipSync(JSON.stringify(books),{level:9}).toString("base64").match(/.{1,96}/gu).join("\n")+"\n";
  writeFileSync(fileURLToPath(new URL("../fixtures/reader-"+work+".json.gz.b64",import.meta.url)),payload);
  console.log(work,books.length,actual,"chapters; link-only",books.flatMap(b=>b.chapters).filter(c=>c.access).length,payload.length,"bytes");
}
