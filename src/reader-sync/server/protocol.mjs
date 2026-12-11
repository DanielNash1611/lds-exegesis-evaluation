import { z } from 'zod';
const books = '1 Nephi|2 Nephi|Jacob|Enos|Jarom|Omni|Words of Mormon|Mosiah|Alma|Helaman|3 Nephi|4 Nephi|Mormon|Ether|Moroni|D&C|Moses|Abraham|Joseph Smith—Matthew|Joseph Smith—History|Articles of Faith|Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Solomon’s Song|Solomon\'s Song|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation'.split('|');
const workBooks={bom:books.slice(0,15),dc:['D&C'],dc1833:['D&C'],pearl:books.slice(16,21),bible:books.slice(21)};
const refParts=/^(.+) ([1-9]\d{0,2}):([1-9]\d{0,2})$/u;
const official=new Set(['Salutation','Press dispatches','Denial','Endowment House','Submission to the law','Counsel to the Church','Signature','Office','Motion introduced','Conference acceptance','Date of acceptance']);
export const Work=z.enum(['bom','dc','dc1833','pearl','bible']);
export const Device=z.enum(['android','chatgpt']);
const NoControls=/^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$/u;
const str=(max, min=1)=>z.string().trim().min(min).max(max).regex(NoControls);
const ref=(x)=>str(x).refine(s=> !/[\r\n\t]/u.test(s));
function referenceExists(work,ref,range=false){
 if ((work==='dc'||work==='dc1833')&&/^Official Declaration [12]$/u.test(ref))return true;
 const declared=/^Official Declaration 1 · (.+)$/u.exec(ref);
 if ((work==='dc'||work==='dc1833')&&declared&&official.has(declared[1]))return true;
 const endpoints = range?ref.split(/\s+[–—-]\s+/u):[ref];
 if(endpoints.length>2)return false;
 const found=endpoints.map(s=>refParts.exec(s));
 return found.every(r=>r&&workBooks[work].includes(r[1]))&&(found.length<2||found[0][1]===found[1][1]&&Number(found[0][2])*1000+Number(found[0][3])<=Number(found[1][2])*1000+Number(found[1][3]));
}
const anchor={work:Work,reference:ref(175)};
const place=z.strictObject(anchor).refine(x=>referenceExists(x.work,x.reference));
function validChatUrl(value){
 try {
   const url=new URL(value);
   return url.origin==='https://chatgpt.com'&&!url.username&&!url.password&&!url.search&&!url.hash&&/^\/c\/[0-9a-f-]{36}$/iu.test(url.pathname);
 }catch{return false;}
}
const note=z.strictObject({...anchor,edition:str(110),quote:str(2200),note:str(2200,0).optional(),question:str(1100,0).optional(),analysis:str(2500,0).optional(),chatUrl:str(150).refine(validChatUrl).optional()}).refine(x=>referenceExists(x.work,x.reference,true));
const uuid=z.uuid().regex(/^[a-f0-9-]{36}$/u);
const base=z.int().min(0).max(2147483646);
const entry=z.discriminatedUnion('kind',[
 z.strictObject({kind:z.literal('cursor'),id:z.literal('current'),base,payload:place.nullable()}),
 z.strictObject({kind:z.literal('bookmark'),id:uuid,base,payload:place.nullable()}),
 z.strictObject({kind:z.literal('note'),id:uuid,base,payload:note.nullable()})
]);
export const tokenPattern=/^rd1_[a-f0-9]{64}$/u;
export const codePattern=/^rs1_[a-f0-9]{32}$/u;
export const ownerPattern=/^[a-f0-9]{64}$/u;
export const Body=z.discriminatedUnion('action',[
 z.strictObject({action:z.literal('claim'),device:Device,code:z.string().regex(codePattern)}),
 z.strictObject({action:z.literal('exchange'),after:z.string().regex(/^(?:cursor:current|(?:bookmark|note):[a-f0-9-]{36})$/u).optional(),changes:z.array(entry).max(25)
   .refine(items=>new Set(items.map(x=>x.kind+'|'+x.id)).size===items.length)}).refine(x=>!x.after||x.changes.length===0),
 z.strictObject({action:z.literal('unlink')})
]);
