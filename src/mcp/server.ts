import { INPUT_LIMITS } from "./input-limits.js";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { registerAppResource, registerAppTool, RESOURCE_MIME_TYPE } from "@modelcontextprotocol/ext-apps/server";
import { fileURLToPath } from "node:url";
import {
  EvaluateExegesisContractInputSchema,
  EvaluateExegesisContractOutputSchema,
  FetchScriptureReferenceInputSchema,
  FetchScriptureReferenceOutputSchema,
  FindExegesisSourcesInputSchema,
  RenderExegesisResultInputSchema,
  RenderExegesisResultOutputSchema,
  SourceSearchResultSchema
} from "../schemas/index.js";
import { EXEGESIS_SERVER_INSTRUCTIONS } from "./contract.js";
import {
  evaluateExegesisContract,
  fetchScriptureReference,
  findExegesisSources,
  renderExegesisResult
} from "./tools.js";
import { readProjectFileText } from "../services/project-file.js";
import { configuredReaderBookmarks } from "../services/configured-reader-bookmarks.js";
import { registerBookmarkTools } from "./reader-bookmark-tools.js";
import {
  LEGACY_ORIGINAL_READER_URIS, ORIGINAL_READER_URI, originalChapter, originalPassage, readerLibrary,
  readerChapterShape, readerPassageShape, readerSearchShape, readerWorkShape, searchReader
} from "./original-reader.js";

const READ_ONLY_ANNOTATIONS = {
  readOnlyHint: true,
  destructiveHint: false,
  idempotentHint: true,
  openWorldHint: false
};

export const EXEGESIS_RESULT_WIDGET_URI = "ui://exegesis/result-v1.html";

const EXEGESIS_WIDGET_DESCRIPTION =
  "Displays a validated LDS exegesis evaluation with its support score, scripture grounding, modern prophetic witnesses, LDS scholarship, assumptions, alternative readings, and cautions.";

function textResult(text: string, structuredContent: unknown) {
  return {
    content: [{ type: "text" as const, text }],
    structuredContent: structuredContent as Record<string, unknown>
  };
}

export function createExegesisMcpServer(recordUsage?: (name: "scripture_fetched" | "sources_found" | "evaluation_requested" | "evaluation_completed" | "result_rendered") => Promise<void>) {
  const server = new McpServer(
    { name: "lds-exegesis-evaluation-assistant", version: "0.1.0" },
    { instructions: EXEGESIS_SERVER_INSTRUCTIONS, maxToolInputElements: INPUT_LIMITS.elements }
  );

  const bookmarkStore = configuredReaderBookmarks();
  if (bookmarkStore) registerBookmarkTools(server, bookmarkStore);

  registerAppResource(
    server,
    "Exegesis Result",
    EXEGESIS_RESULT_WIDGET_URI,
    {
      title: "Exegesis Result",
      description: "Renders validated exegesis evaluation sections as inspectable cards.",
      _meta: {
        "openai/widgetDescription": EXEGESIS_WIDGET_DESCRIPTION,
        ui: {
          prefersBorder: true,
          csp: {
            connectDomains: [],
            resourceDomains: []
          }
        }
      }
    },
    async () => ({
      contents: [
        {
          uri: EXEGESIS_RESULT_WIDGET_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: readProjectFileText("web/exegesis-result.html"),
          _meta: {
            "openai/widgetDescription": EXEGESIS_WIDGET_DESCRIPTION,
            ui: {
              prefersBorder: true,
              csp: {
                connectDomains: [],
                resourceDomains: []
              }
            }
          }
        }
      ]
    })
  );

  for (const uri of [ORIGINAL_READER_URI, ...LEGACY_ORIGINAL_READER_URIS]) {
    registerAppResource(server, uri === ORIGINAL_READER_URI ? "Scripture Reader" : `Scripture Reader (${uri.endsWith("v2.html") ? "v2" : "v1"} links)`, uri, {
      title: "Scripture Reader",
      description: "Browse and search historical scripture editions and carry an exact passage into Exegesis."
    }, async () => ({
      contents: [{
        uri, mimeType: RESOURCE_MIME_TYPE,
        text: readProjectFileText("web/original-reader.html"),
        _meta: { ui: { csp: { connectDomains: [], resourceDomains: [] } } }
      }]
    }));
  }

  registerAppTool(server, "open_scripture_reader", {
    title: "Scripture Reader",
    description: "Open the historical scripture library and start a passage study with Exegesis.",
    inputSchema: {},
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: {
      ui: { resourceUri: ORIGINAL_READER_URI },
      "openai/ui": { entrypoints: [{ type: "global" }, { type: "thread" }] }
    }
  }, async () => ({
    content: [{ type: "text" as const, text: "Opened the Scripture Reader." }],
    _meta: { ...readerLibrary(), bookmarkSyncEnabled: Boolean(bookmarkStore) }
  }));

  registerAppTool(server, "read_original_chapter", {
    title: "Read an original chapter",
    description: "Loads one historical chapter or a source link in the chosen work.",
    inputSchema: readerChapterShape,
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { visibility: ["app"] } }
  }, async ({book, chapter, work}) => {
    const result = originalChapter(book, chapter, work);
    return { content: [{ type: "text" as const, text: result.ok ? "Chapter loaded." : result.error }], _meta: { result } };
  });

  registerAppTool(server, "read_scripture_catalog", {
    title: "Open a historical scripture edition",
    description: "Lists the books, chapters and provenance for one work without returning the whole text.",
    inputSchema: readerWorkShape,
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { visibility: ["app"] } }
  }, async ({work}) => ({
    content: [{type:"text" as const,text:"Opened scripture contents."}],
    _meta: readerLibrary(work)
  }));

  registerAppTool(server, "search_scripture_reader", {
    title: "Find a scripture passage",
    description: "Search the chosen historical work or the library by exact verse text or familiar reference.",
    inputSchema: readerSearchShape,
    annotations: READ_ONLY_ANNOTATIONS,
    _meta: { ui: { visibility: ["app"] } }
  }, async ({query,work,scope}) => {
    const result=searchReader(query,work,scope);
    return { content: [{type:"text" as const,text:result.ok?"Search complete.":result.error}], _meta:{result} };
  });

  server.registerTool("read_original_passage", {
    title: "Read a passage in a historical edition",
    description: "Read up to twelve verses in one familiar chapter in the selected historical edition. Work IDs: bom (1830 Book of Mormon; default), dc (1835 D&C), dc1833 (1833 revelations), pearl (1851 Pearl of Great Price), bible (1873 Cambridge Paragraph Bible). Cite the actual edition and distinguish the reference alignment from the wording.",
    inputSchema: readerPassageShape,
    annotations: READ_ONLY_ANNOTATIONS
  }, async ({reference,work}) => {
    const result = originalPassage(reference,work);
    return textResult(result.ok ? `Retrieved ${result.reference} from ${result.source.edition}.` : result.error, result);
  });

  server.registerTool(
    "fetch_scripture_reference",
    {
      title: "Fetch scripture reference",
      description:
        "Use this when ChatGPT needs deterministic parsing and fixture-backed scripture text for one scripture reference or same-chapter range.",
      inputSchema: FetchScriptureReferenceInputSchema.shape,
      outputSchema: FetchScriptureReferenceOutputSchema.shape,
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (input) => {
      const output = await fetchScriptureReference(input);
      if (output.ok) await recordUsage?.("scripture_fetched");
      return textResult(
        output.ok
          ? `Fetched ${output.normalizedReference ?? "scripture reference"}.`
          : "Unable to fetch scripture reference.",
        output
      );
    }
  );

  server.registerTool(
    "find_exegesis_sources",
    {
      title: "Find exegesis source candidates",
      description:
        "Use this when ChatGPT needs deterministic source cards for scripture, modern prophetic witnesses, or LDS scholarship before writing an evaluation.",
      inputSchema: FindExegesisSourcesInputSchema.shape,
      outputSchema: SourceSearchResultSchema.shape,
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (input) => {
      const output = await findExegesisSources(input);
      await recordUsage?.("sources_found");
      return textResult("Returned exegesis source candidates and known limitations.", output);
    }
  );

  server.registerTool(
    "evaluate_exegesis_contract",
    {
      title: "Get exegesis evaluation contract",
      description:
        "Use this when ChatGPT needs the required LDS exegesis evaluation structure, rubric, constraints, and deterministic source context. This tool does not perform LLM evaluation.",
      inputSchema: EvaluateExegesisContractInputSchema.shape,
      outputSchema: EvaluateExegesisContractOutputSchema.shape,
      annotations: READ_ONLY_ANNOTATIONS
    },
    async (input) => {
      await recordUsage?.("evaluation_requested");
      const output = await evaluateExegesisContract(input);
      await recordUsage?.("evaluation_completed");
      return textResult("Returned the standard exegesis evaluation contract.", output);
    }
  );

  registerAppTool(
    server,
    "render_exegesis_result",
    {
      title: "Validate exegesis result",
      description:
        "Use this when ChatGPT has produced a StandardExegesisEvaluation payload and needs schema validation before future UI rendering.",
      inputSchema: RenderExegesisResultInputSchema.shape,
      outputSchema: RenderExegesisResultOutputSchema.shape,
      annotations: READ_ONLY_ANNOTATIONS,
      _meta: {
        ui: {
          resourceUri: EXEGESIS_RESULT_WIDGET_URI
        },
        "openai/outputTemplate": EXEGESIS_RESULT_WIDGET_URI
      }
    },
    async (input) => {
      const output = renderExegesisResult(input);
      if (output.ok) await recordUsage?.("result_rendered");
      return textResult(output.ok ? "Validated exegesis result." : "Exegesis result failed validation.", output);
    }
  );

  return server;
}

async function main() {
  const server = createExegesisMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

const currentFile = fileURLToPath(import.meta.url);
if (process.argv[1] === currentFile) {
  await main();
}
