const works = ["bom", "dc", "dc1833", "pearl", "bible"] as const;
export type BookmarkWork = (typeof works)[number];
export type ReadingPlace = { work: BookmarkWork; reference: string };
export type SavedPlace = ReadingPlace & { revision: number; updatedAt: string };

export type Sql = <T extends object>(statement: string, values: readonly unknown[]) => Promise<T[]>;
export type BookmarkResult =
  | { ok: true; bookmark: SavedPlace | null; syncToken?: string }
  | { ok: false; reason: "unavailable" | "unauthorized" | "invalid_code" | "invalid_place" | "conflict"; bookmark?: SavedPlace | null };
type Row = { work: BookmarkWork | null; reference: string | null; revision: number; updated_at: string | Date | null };

const tokenPattern = /^br1_[0-9a-f]{64}$/u;
const codePattern = /^pair1_[0-9a-f]{32}$/u;
const ownerPattern = /^[0-9a-f]{64}$/u;
const labels: Record<BookmarkWork,readonly string[]> = {
  bom: "1 Nephi|2 Nephi|Jacob|Enos|Jarom|Omni|Words of Mormon|Mosiah|Alma|Helaman|3 Nephi|4 Nephi|Mormon|Ether|Moroni".split("|"),
  dc: ["D&C"],
  dc1833: ["D&C"],
  pearl: ["Moses","Abraham","Joseph Smith—Matthew","Joseph Smith—History","Articles of Faith"],
  bible: "Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|1 Samuel|2 Samuel|1 Kings|2 Kings|1 Chronicles|2 Chronicles|Ezra|Nehemiah|Esther|Job|Psalms|Proverbs|Ecclesiastes|Solomon's Song|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|1 Corinthians|2 Corinthians|Galatians|Ephesians|Philippians|Colossians|1 Thessalonians|2 Thessalonians|1 Timothy|2 Timothy|Titus|Philemon|Hebrews|James|1 Peter|2 Peter|1 John|2 John|3 John|Jude|Revelation".split("|"),
};
const declaration1Parts = new Set([
  "Salutation","Press dispatches","Denial","Endowment House","Submission to the law","Counsel to the Church",
  "Signature","Office","Motion introduced","Conference acceptance","Date of acceptance",
]);

const data = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, n => n.toString(16).padStart(2, "0")).join("");
}

function random(size: number): string {
  return hex(globalThis.crypto.getRandomValues(new Uint8Array(size)));
}

async function digest(value: string): Promise<string> {
  return hex(new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", data.encode(value))));
}

export async function bookmarkOwnerKey(userId: string, secret: string): Promise<string> {
  if (secret.length < 32 || secret.length > 200 || !userId || userId.length > 256) throw new Error("Bookmark owner configuration unavailable");
  const key = await globalThis.crypto.subtle.importKey("raw", data.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const result = await globalThis.crypto.subtle.sign("HMAC", key, data.encode("scripture-reader-bookmark/v1:" + userId));
  return hex(new Uint8Array(result));
}

export function checkedPlace(value: unknown): ReadingPlace | null {
  if (!value || typeof value !== "object") return null;
  const input = value as Partial<ReadingPlace>;
  if (!works.includes(input.work as BookmarkWork) || typeof input.reference !== "string") return null;
  const work=input.work as BookmarkWork;
  const reference = input.reference.trim().replace(/\s+/gu," ");
  if (reference.length > 72) return null;
  if (work==="dc"||work==="dc1833"){
    const declaration=/^Official Declaration ([12])(?: · (.+))?$/u.exec(reference);
    if (declaration && (!declaration[2] || (declaration[1]==="1" && declaration1Parts.has(declaration[2]))))return {work,reference};
  }
  // Only a known scripture book plus one numeric destination; no prose can be stored.
  const match=/^(.+) ([1-9]\d{0,2}):([1-9]\d{0,2})$/u.exec(reference);
  if(!match)return null;
  const label=labels[work].find(item=>item.toLowerCase()===match[1].toLowerCase());
  return label ? {work,reference:label+" "+match[2]+":"+match[3]} : null;
}

function saved(row?: Row): SavedPlace | null {
  if (!row?.work || !row.reference || !row.updated_at) return null;
  return {work:row.work,reference:row.reference,revision:Number(row.revision),updatedAt:new Date(row.updated_at).toISOString()};
}

export function createBookmarkStore(sql: Sql) {
  async function readForOwner(owner: string): Promise<BookmarkResult> {
    if (!ownerPattern.test(owner)) return {ok:false,reason:"unauthorized"};
    const [row] = await sql<Row>(`
      SELECT work, reference, revision, updated_at FROM scripture_reader.bookmarks WHERE owner_key = $1
    `, [owner]);
    return {ok:true,bookmark:saved(row)};
  }

  async function syncEnabledForOwner(owner: string): Promise<boolean> {
    if (!ownerPattern.test(owner)) return false;
    const [row] = await sql<{enabled:boolean}>(`
      SELECT (COALESCE(b.pairing_expires_at>clock_timestamp(),false) OR EXISTS (
        SELECT 1 FROM scripture_reader.bookmark_links l
        WHERE l.owner_key=b.owner_key AND l.link_epoch=b.link_epoch AND l.expires_at>clock_timestamp()
      )) AS enabled
      FROM scripture_reader.bookmarks b WHERE b.owner_key=$1
    `, [owner]);
    return row?.enabled === true;
  }

  async function writeForOwner(owner: string, next: unknown, expectedRevision: number, requireLinked = false): Promise<BookmarkResult> {
    if (!ownerPattern.test(owner)) return {ok:false,reason:"unauthorized"};
    const place = checkedPlace(next);
    if (!place || !Number.isSafeInteger(expectedRevision) || expectedRevision<0 || expectedRevision>2147483646) return {ok:false,reason:"invalid_place"};
    const [row] = await sql<Row>(`
      INSERT INTO scripture_reader.bookmarks (owner_key,work,reference,revision,updated_at)
      SELECT $1::char(64),$2::text,$3::text,1,clock_timestamp()
      WHERE ($4::int = 0 AND NOT $5::boolean) OR EXISTS (
        SELECT 1 FROM scripture_reader.bookmarks WHERE owner_key=$1
      )
      ON CONFLICT(owner_key) DO UPDATE
        SET work=EXCLUDED.work,reference=EXCLUDED.reference,revision=scripture_reader.bookmarks.revision+1,updated_at=EXCLUDED.updated_at
        WHERE scripture_reader.bookmarks.revision = $4::int AND (
          NOT $5::boolean OR scripture_reader.bookmarks.pairing_expires_at>clock_timestamp() OR EXISTS (
            SELECT 1 FROM scripture_reader.bookmark_links l WHERE l.owner_key=$1
               AND l.link_epoch=scripture_reader.bookmarks.link_epoch AND l.expires_at>clock_timestamp()
          )
        )
      RETURNING work, reference, revision, updated_at
    `, [owner,place.work,place.reference,expectedRevision,requireLinked]);
    if (row) return {ok:true,bookmark:saved(row)};
    const latest=await readForOwner(owner);
    return {ok:false,reason:"conflict",bookmark:latest.ok ? latest.bookmark : null};
  }

  async function createPairCode(owner: string): Promise<{code:string; expiresAt:string}> {
    if (!ownerPattern.test(owner)) throw new Error("Bookmark owner unavailable");
    const code="pair1_"+random(16);
    const [result] = await sql<{expires_at: string | Date}>(`
      INSERT INTO scripture_reader.bookmarks (owner_key,pairing_hash,pairing_expires_at)
      VALUES ($1,$2,clock_timestamp()+interval '10 minutes')
      ON CONFLICT(owner_key) DO UPDATE
        SET pairing_hash=EXCLUDED.pairing_hash,pairing_expires_at=EXCLUDED.pairing_expires_at
      RETURNING pairing_expires_at AS expires_at
    `, [owner,await digest(code)]);
    if(!result) throw new Error("Bookmark pairing unavailable");
    return {code,expiresAt:new Date(result.expires_at).toISOString()};
  }

  async function claimPairCode(input: string): Promise<BookmarkResult> {
    const code=input.trim();
    if (!codePattern.test(code)) return {ok:false,reason:"invalid_code"};
    const token="br1_"+random(32);
    const [row] = await sql<Row>(`
      WITH claim AS (
        UPDATE scripture_reader.bookmarks SET pairing_hash=NULL,pairing_expires_at=NULL
        WHERE pairing_hash=$1 AND pairing_expires_at>clock_timestamp()
        RETURNING owner_key,work,reference,revision,updated_at,link_epoch
      ), retire AS (
        DELETE FROM scripture_reader.bookmark_links
        WHERE owner_key=(SELECT owner_key FROM claim) AND expires_at <= clock_timestamp()
      ), link AS (
        INSERT INTO scripture_reader.bookmark_links (owner_key,token_hash,expires_at,link_epoch)
        SELECT owner_key,$2,clock_timestamp()+interval '90 days',link_epoch FROM claim
        RETURNING owner_key
      ) SELECT claim.work,claim.reference,claim.revision,claim.updated_at
        FROM claim JOIN link USING(owner_key)
    `, [await digest(code),await digest(token)]);
    return row ? {ok:true,bookmark:saved(row),syncToken:token} : {ok:false,reason:"invalid_code"};
  }

  async function readForToken(token: string): Promise<BookmarkResult> {
    if (!tokenPattern.test(token)) return {ok:false,reason:"unauthorized"};
    const [row] = await sql<Row>(`
      SELECT b.work,b.reference,b.revision,b.updated_at
      FROM scripture_reader.bookmark_links l JOIN scripture_reader.bookmarks b USING(owner_key)
      WHERE l.token_hash = $1 AND l.expires_at>clock_timestamp() AND l.link_epoch=b.link_epoch
    `, [await digest(token)]);
    return row ? {ok:true,bookmark:saved(row)} : {ok:false,reason:"unauthorized"};
  }

  async function writeForToken(token: string, next: unknown, expectedRevision: number): Promise<BookmarkResult> {
    if (!tokenPattern.test(token)) return {ok:false,reason:"unauthorized"};
    const place=checkedPlace(next);
    if (!place || !Number.isSafeInteger(expectedRevision) || expectedRevision<0 || expectedRevision>2147483646) return {ok:false,reason:"invalid_place"};
    const [row] = await sql<Row>(`
      UPDATE scripture_reader.bookmarks AS b
      SET work=$2,reference=$3,revision=b.revision+1,updated_at=clock_timestamp()
      FROM scripture_reader.bookmark_links l
      WHERE l.token_hash=$1 AND l.expires_at>clock_timestamp() AND l.owner_key=b.owner_key AND l.link_epoch=b.link_epoch AND b.revision=$4
      RETURNING b.work,b.reference,b.revision,b.updated_at
    `, [await digest(token),place.work,place.reference,expectedRevision]);
    if (row) return {ok:true,bookmark:saved(row)};
    const latest=await readForToken(token);
    return latest.ok ? {ok:false,reason:"conflict",bookmark:latest.bookmark} : latest;
  }

  async function revokeAll(owner: string): Promise<void> {
    if (!ownerPattern.test(owner)) throw new Error("Bookmark owner unavailable");
    await sql(`
      WITH clear AS (
        UPDATE scripture_reader.bookmarks SET pairing_hash=NULL,pairing_expires_at=NULL,link_epoch=link_epoch+1 WHERE owner_key=$1 RETURNING owner_key
      )
      DELETE FROM scripture_reader.bookmark_links USING clear
      WHERE scripture_reader.bookmark_links.owner_key=clear.owner_key
    `, [owner]);
  }

  return {readForOwner,syncEnabledForOwner,writeForOwner,createPairCode,claimPairCode,readForToken,writeForToken,revokeAll};
}
export type BookmarkStore=ReturnType<typeof createBookmarkStore>;
