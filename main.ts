import { McpServer } from "npm:@modelcontextprotocol/sdk@1.29.0/server/mcp.js";
import { StdioServerTransport } from "npm:@modelcontextprotocol/sdk@1.29.0/server/stdio.js";
import { WebStandardStreamableHTTPServerTransport } from "npm:@modelcontextprotocol/sdk@1.29.0/server/webStandardStreamableHttp.js";
import { z } from "npm:zod@4.3.6";

// --- Startup checks ---

const FRED_API_KEY = Deno.env.get("FRED_API_KEY");
if (!FRED_API_KEY) {
  console.error("Error: FRED_API_KEY environment variable is required.");
  Deno.exit(1);
}

// Load OpenAPI spec once at startup for search_api
const OPENAPI_YAML = await Deno.readTextFile(
  new URL("./openapi.yaml", import.meta.url),
);
const OPENAPI_LINES = OPENAPI_YAML.split("\n");

// --- Server factory ---
// Returns a freshly configured McpServer. Called once for stdio mode,
// and once per request in HTTP mode.

function createServer(): McpServer {
  const server = new McpServer({
    name: "fred-mcp-server",
    version: "1.0.0",
  });

  // Tool 1: search_api
  // Grep the OpenAPI spec so the agent can discover endpoints and parameters
  // before writing code for run_api.
  server.registerTool(
    "search_api",
    {
      title: "Search FRED API Spec",
      description:
        "Search the FRED OpenAPI specification to discover available endpoints, " +
        "parameters, and response schemas. Use this before calling run_api to " +
        "understand what endpoints exist and what parameters they accept. " +
        "Returns matching lines with surrounding context and line numbers.",
      inputSchema: z.object({
        query: z.string().describe(
          "Search term or regex pattern to find in the FRED OpenAPI spec (case-insensitive). " +
            'Examples: "series/observations", "series_id", "realtime_start"',
        ),
      }),
    },
    async ({ query }) => {
      const CONTEXT_LINES = 3;
      const MAX_OUTPUT_LINES = 300;

      let pattern: RegExp;
      try {
        pattern = new RegExp(query, "i");
      } catch {
        return {
          content: [{ type: "text" as const, text: `Invalid regex pattern: ${query}` }],
          isError: true,
        };
      }

      // Collect all line indices that match, plus context window around each
      const matchSet = new Set<number>();
      for (let i = 0; i < OPENAPI_LINES.length; i++) {
        if (pattern.test(OPENAPI_LINES[i])) {
          for (
            let c = Math.max(0, i - CONTEXT_LINES);
            c <= Math.min(OPENAPI_LINES.length - 1, i + CONTEXT_LINES);
            c++
          ) {
            matchSet.add(c);
          }
        }
      }

      if (matchSet.size === 0) {
        return {
          content: [{
            type: "text" as const,
            text:
              `No matches found for: ${query}\n\nTry searching for: "paths", "series", "releases", "categories", "tags", or "sources"`,
          }],
        };
      }

      const sorted = [...matchSet].sort((a, b) => a - b);
      const truncated = sorted.length > MAX_OUTPUT_LINES;
      const display = truncated ? sorted.slice(0, MAX_OUTPUT_LINES) : sorted;

      const output = display
        .map((i) => `${String(i + 1).padStart(5)}: ${OPENAPI_LINES[i]}`)
        .join("\n");

      const suffix = truncated
        ? `\n\n[Showing first ${MAX_OUTPUT_LINES} of ${sorted.length} matching lines. Use a more specific query to narrow results.]`
        : "";

      return { content: [{ type: "text" as const, text: output + suffix }] };
    },
  );

  // Tool 2: run_api
  // Executes user-supplied code via AsyncFunction with a pre-built fred client.
  // Network access is restricted to api.stlouisfed.org by --allow-net at startup.
  server.registerTool(
    "run_api",
    {
      title: "Run FRED API Call",
      description:
        "Execute an async arrow function that calls the FRED API. " +
        "A `fred` client object is available with `fred.request({ method, path, params })`. " +
        "The FRED API key is injected automatically — never include it in your code.\n\n" +
        "Example:\n" +
        "async () => {\n" +
        "  const data = await fred.request({\n" +
        "    method: 'GET',\n" +
        "    path: '/fred/series/observations',\n" +
        "    params: { series_id: 'GDP' }\n" +
        "  });\n" +
        "  return data;\n" +
        "}",
      inputSchema: z.object({
        code: z.string().describe(
          "An async TypeScript arrow function. Use `fred.request({ method, path, params })` " +
            "to call FRED API endpoints. The function may accept `fred` as an argument " +
            "or access it from scope: both `async () => { ... }` and `async (fred) => { ... }` work.",
        ),
      }),
    },
    async ({ code }: { code: string }) => {
      // Build a plain-JS harness and execute it via AsyncFunction.
      // Network access is restricted to api.stlouisfed.org by the --allow-net
      // flag passed to the Deno process at startup — no sandbox required.
      const harness = `
const fred = {
  async request({ method, path, params = {} }) {
    const url = new URL("https://api.stlouisfed.org" + path);
    url.searchParams.set("api_key", Deno.env.get("FRED_API_KEY") ?? "");
    url.searchParams.set("file_type", "json");
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, String(v));
    }
    const res = await fetch(url.toString(), { method });
    if (!res.ok) throw new Error(\`FRED API \${res.status}: \${await res.text()}\`);
    return res.json();
  },
};
const userFn = ${code};
return await userFn(fred);
`;

      try {
        // deno-lint-ignore no-new-func
        const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;
        const fn = new AsyncFunction(harness) as () => Promise<unknown>;
        const result = await fn();
        return {
          content: [{
            type: "text" as const,
            text: JSON.stringify(result, null, 2),
          }],
        };
      } catch (err) {
        return {
          content: [{
            type: "text" as const,
            text: `Execution error: ${err instanceof Error ? err.message : String(err)}`,
          }],
          isError: true,
        };
      }
    },
  );

  return server;
}

// --- Transport selection ---
// Set the PORT env var to start an HTTP server; omit it for stdio mode (default).

async function main() {
  const port = Deno.env.get("PORT");

  if (port) {
    console.error(`Starting FRED MCP server via HTTP on port ${port}`);
    Deno.serve({ port: Number(port) }, async (req: Request) => {
      const server = createServer();
      const transport = new WebStandardStreamableHTTPServerTransport({
        sessionIdGenerator: undefined, // stateless — new transport per request
      });
      await server.connect(transport);
      return await transport.handleRequest(req);
    });
  } else {
    const server = createServer();
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("FRED MCP Server running on stdio");
  }
}

main().catch((error) => {
  console.error("Fatal error in main():", error);
  Deno.exit(1);
});
