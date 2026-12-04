# Scripture Reader + Exegesis
This extension adds a reader to the existing Exegesis plug-in rather than provisioning another model service.

- `open_scripture_reader` advertises global and conversation-panel entrypoints. It opens a mobile-first MCP App resource and accepts the empty argument object required by the sidebar.
- The reader contains all 15 books and 114 original chapters from the Original Reader's 1830 Book of Mormon. Users can browse chapters, jump to a familiar verse or short range, and switch between paragraphs and visible verse markers. The markers do not replace the historical wording with modern text.
- **Ask Exegesis** prepares an editable prompt for the located reference, including a short excerpt when the reader resolved a verse lookup. The optional host capability `openai/message` enables a new editable conversation draft without sending. Otherwise users can copy the prompt. Reading and browsing do not send chat messages.
- `read_original_passage` gives ChatGPT the 1830 transcription for up to 12 same-chapter verses. The existing evaluation contract, source search, and validated result UI remain separate tools on the same server. The source-fixture index is still limited and does not become a comprehensive scholarship search.
- No private notes, bookmarks, reading history, modern edition text, page variant data, or account information were copied. This first version does not yet include the other standard works or synchronize reading progress.

## Source and regeneration
The original printed text is public domain. Text and paragraph boundaries come from [Joseph Smith Papers](https://www.josephsmithpapers.org/paper-summary/book-of-mormon-1830/1), via Original Reader's historical export. BYU's [OpenScripture alignment](https://github.com/BYU-ODH/OpenScripture/tree/b1cad8239c0909ee1afe4a1e010ce93a271a6a18) provides familiar verse references. Alignment is approximate near textual differences and original chapter boundaries; the facsimile is the source for exact typography. Scholarly annotations are omitted. The imported data is only book/chapter labels, paragraph kinds, verse reference anchors, and 1830 text.

Regenerate with `node scripts/import-original-reader.mjs /path/to/public/data/books.json` against the historical Original Reader export. Run `npm test`, `npm run build`, and `npm run test:built-mcp`.

## Test in ChatGPT
Use an accessible HTTPS test MCP endpoint or [Secure MCP Tunnel](https://developers.openai.com/plugins/deploy/connect-chatgpt); a sign-in-protected preview is not a plain public MCP endpoint. In ChatGPT's Plugins page, add the test server (or refresh the existing connection after deploying an approved update), enable the plugin, and look for **Scripture Reader** in global navigation or a conversation panel. On Android, open from navigation; don't use an app deep link. Confirm that the Exegesis plugin is active before asking for analysis. The hosted ChatGPT surfaces and app-draft handoff must be validated on a real supported account; the local test harness tests the protocol and reader, not the rollout.
