import { gunzipSync } from "node:zlib";
import { z } from "zod";
import { readProjectFileText } from "../services/project-file.js";

export const ORIGINAL_READER_URI = "ui://exegesis/original-reader-v1.html";

export const originalSource = {
  edition: "1830 Palmyra first edition",
  transcription: "Joseph Smith Papers",
  url: "https://www.josephsmithpapers.org/paper-summary/book-of-mormon-1830/1",
  alignment: "BYU OpenScripture",
  alignmentUrl: "https://github.com/BYU-ODH/OpenScripture/tree/b1cad8239c0909ee1afe4a1e010ce93a271a6a18",
  note: "Modern verse numbers are approximate navigation aids; the wording is from the 1830 edition."
};

type Part = { ref: string | null; text: string };
type Chapter = { number: number; title: string; modernRange: string; paragraphs: { kind: string; parts: Part[] }[] };
type Book = { slug: string; name: string; chapters: Chapter[] };
type Location = { book: string; chapter: number };
type Verse = { location: Location; parts: string[] };

let cached: { books: Book[]; references: Map<string, Verse> } | undefined;
function corpus() {
  if (cached) return cached;
  const books = JSON.parse(gunzipSync(Buffer.from(
    readProjectFileText("fixtures/original-reader-1830.json.gz.b64"), "base64",
  )).toString("utf8")) as Book[];
  const references = new Map<string, Verse>();
  for (const book of books)
    for (const chapter of book.chapters)
      for (const paragraph of chapter.paragraphs)
        for (const part of paragraph.parts) {
          if (!part.ref) continue;
          let verse = references.get(part.ref);
          if (!verse) {
            verse = { location: { book: book.slug, chapter: chapter.number }, parts: [] };
            references.set(part.ref, verse);
          }
          verse.parts.push(part.text);
        }
  return cached = { books, references };
}

export const readerChapterShape = {
  book: z.string().regex(/^[a-z0-9-]{1,24}$/u),
  chapter: z.number().int().min(1).max(114)
};

export const readerPassageShape = {
  reference: z.string().trim().min(3).max(64),
};

export function readerCatalog() {
  return corpus().books.map(({slug, name, chapters}) => ({
    slug, name, chapters: chapters.map(({number, modernRange}) => ({number, modernRange}))
  }));
}

export function originalChapter(bookSlug: string, chapterNumber: number) {
  const books = corpus().books;
  const book = books.find(({slug}) => slug === bookSlug);
  const chapter = book?.chapters.find(({number}) => number === chapterNumber);
  if (!book || !chapter) return { ok: false as const, error: "That original chapter was not found." };
  const locations = books.flatMap(({slug, chapters}) => chapters.map(({number}) => ({book: slug, chapter: number})));
  const position = locations.findIndex(x => x.book === bookSlug && x.chapter === chapterNumber);
  const firstRef = chapter.paragraphs.flatMap(({parts}) => parts).find(({ref}) => ref)?.ref;
  return { ok: true as const, book: book.name, slug: book.slug, chapter, firstRef,
    previous: locations[position - 1] ?? null, next: locations[position + 1] ?? null };
}

export function originalPassage(input: string) {
  const match = /^(.+?)\s+(\d{1,3}):(\d{1,3})(?:\s*[-–—]\s*(\d{1,3}))?$/u.exec(input.trim());
  if (!match) return { ok: false as const, error: "Enter a verse or same-chapter range like 1 Nephi 3:7 or Mosiah 2:16–18." };
  const [, rawName, rawChapter, rawStart, rawEnd] = match;
  const {books, references} = corpus();
  const name = rawName.replace(/\s+/gu, " ").toLowerCase();
  const book = books.find(({name: actual}) => actual.toLowerCase() === name);
  const chapter = Number(rawChapter), start = Number(rawStart), end = Number(rawEnd ?? rawStart);
  if (!book || chapter < 1 || start < 1 || end < start || end - start >= 12)
    return { ok: false as const, error: "Choose a Book of Mormon reference with at most 12 verses in one chapter." };
  const verses: { reference: string; text: string; location: Location }[] = [];
  for (let n = start; n <= end; n++) {
    const reference = `${book.name} ${chapter}:${n}`;
    const hit = references.get(reference);
    if (!hit)
      return { ok: false as const, error: `${reference} is not in the aligned index. Browse the original paragraphs instead.` };
    verses.push({reference, text: hit.parts.join("").trim(), location: hit.location});
  }
  return { ok: true as const, reference: `${book.name} ${chapter}:${start}${end > start ? `–${end}` : ""}`,
    location: verses[0].location, verses, source: originalSource };
}
