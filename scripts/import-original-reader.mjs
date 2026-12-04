// Regenerate from Original Reader's public/data/books.json, not its modern-edition or user data.
import { readFileSync, writeFileSync } from "node:fs";
import { gzipSync } from "node:zlib";
import { fileURLToPath } from "node:url";

const input = process.argv[2];
if (!input) throw new Error("Usage: node scripts/import-original-reader.mjs /path/to/public/data/books.json");
const raw = JSON.parse(readFileSync(input, "utf8"));
const books = raw.map(({ name, slug, chapters }) => ({
  name, slug, chapters: chapters.map(({ number, title, modernRange, paragraphs }) => ({
    number, title, modernRange, paragraphs: paragraphs.map(({kind, parts}) => ({
      kind, parts: parts.map(({ref,text}) => ({ref,text}))
    }))
  }))
}));
const chapterCount = books.reduce((sum,b) => sum+b.chapters.length,0);
const refs = new Set(books.flatMap(b => b.chapters.flatMap(c =>
  c.paragraphs.flatMap(p => p.parts.map(s => s.ref).filter(Boolean)))));
if(books.length !== 15 || chapterCount !== 114 || refs.size !== 6604)
  throw new Error("Unexpected 1830 edition coverage; review the input before replacing the corpus.");
const encoded = gzipSync(JSON.stringify(books),{level:9}).toString("base64");
writeFileSync(fileURLToPath(new URL("../fixtures/original-reader-1830.json.gz.b64",import.meta.url)),
  encoded.match(/.{1,96}/gu).join("\n")+"\n");
