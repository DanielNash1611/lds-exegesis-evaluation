# Historical reader library and search

The extension reads public-domain **historical wording**, organized like the Original Reader, without importing the standalone Site's modern transcriptions, user data, comparison notes, or editorial front matter. The familiar chapter and verse numbers are approximate alignment labels; switching layouts does not change the underlying witness.

| Work | Reading data | Coverage |
| --- | --- | --- |
| Book of Mormon | [1830 Palmyra printing](https://www.josephsmithpapers.org/paper-summary/book-of-mormon-1830/1), courtesy of Joseph Smith Papers; familiar alignment by BYU OpenScripture | All fifteen books, 114 original chapters |
| Doctrine and Covenants | [1835 Kirtland printing](https://www.josephsmithpapers.org/paper-summary/doctrine-and-covenants-1835/1) | Early printed sections; manuscript excerpts for D&C 121–123, 127, 136, and 138; 1890 Manifesto and conference acceptance; direct links for the other later sections and Official Declaration 2 |
| Book of Commandments | [1833 printing](https://www.josephsmithpapers.org/paper-summary/book-of-commandments-1833/1) | Extant printed portions; the same labeled manuscript and declaration coverage; direct links for unprinted sections |
| Pearl of Great Price | [1851 Liverpool edition](https://en.wikisource.org/wiki/Pearl_of_Great_Price_(1851)) | All five catalog books; historical passages where aligned; modern-only verses omitted with official-edition links |
| Holy Bible | [1873 Cambridge Paragraph Bible](https://ebible.org/find/details.php?id=engkjvcpb), eBible's digitization | 66 books, 1,189 chapters; source identifies territorial UK printing restrictions for the KJV |

The six later historical-document extracts are cut along the verified canonical reference anchors already used by Original Reader. Each chapter identifies source links, and individual verses identify the specific letter or manuscript if more than one witness supplies excerpts for the section. Bracketed ellipses identify excerpt gaps. The 1890 reading is labeled separately and is not described as part of the 1833 or 1835 books.

The server lazily loads one compact gzip fixture per work. Catalogs return only headings, reference anchors and the first chapter of the chosen work; chapter reading loads one chapter. Phrase search compares normalized whole-word phrases against aligned historical verses and stops at 24 results. Reference lookup supports common abbreviated aliases and short ranges without sending a whole book with every search. The default portable catalog remains the Book of Mormon.

To reproduce the standard-works exports from the pinned review copy of Original Reader:

```sh
node scripts/import-standard-works.mjs /path/to/OriginalReader/public/data
npm run typecheck && npm test && npm run build && npm run test:built-mcp
```

Original Reader audit source revision: `3e90887ba5ab199ec75cd59f6d481e6315151afc`. Only the original-edition data and marked historical manuscript excerpts are needed; no account, session, or service credentials are involved.
