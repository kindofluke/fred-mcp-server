# FRED MCP Server

An MCP (Model Context Protocol) server that gives AI agents access to the [Federal Reserve Bank of St. Louis FRED API](https://fred.stlouisfed.org/docs/api/fred/) — a comprehensive source of U.S. economic data.

Built with Deno. Network access is restricted to `api.stlouisfed.org` at the process level.

## Tools

### `search_api`
Grep-style search over the full FRED OpenAPI specification. Use this to discover endpoints, parameters, and response schemas before making API calls.

### `run_api`
Execute an async arrow function that calls the FRED API. A pre-built `fred` client is injected — the API key is handled automatically.

```typescript
async () => {
  const data = await fred.request({
    method: 'GET',
    path: '/fred/series/observations',
    params: { series_id: 'GDP' }
  });
  return data;
}
```

## Requirements

- [Deno](https://deno.com) (latest stable)
- A [FRED API key](https://fred.stlouisfed.org/docs/api/api_key.html) (free)

## Setup

```bash
export FRED_API_KEY=your_api_key_here
deno task start
```

## Deno Tasks

| Task | Description |
|------|-------------|
| `deno task start` | Run the server (stdio mode, for MCP clients) |
| `deno task dev` | Run with file watching (stdio mode) |

## Transport Modes

**Stdio (default)** — used by MCP clients like Claude Code. Start without a `PORT` env var.

**HTTP** — set `PORT` to start a stateless HTTP server instead:
```bash
PORT=8080 deno task start
```

## Adding to Claude Code

**Option 1: CLI**
```bash
cd /path/to/fred-mcp-server
FRED_API_KEY=your_key claude mcp add fred -- deno task start
```

**Option 2: Config file** — add to `~/.claude/claude_desktop_config.json`:
```json
{
  "mcpServers": {
    "fred": {
      "command": "deno",
      "args": ["task", "start"],
      "cwd": "/path/to/fred-mcp-server",
      "env": {
        "FRED_API_KEY": "your_api_key_here"
      }
    }
  }
}
```

## Security

The Deno process is started with `--allow-net=api.stlouisfed.org` — it cannot make outbound requests to any other host. The API key is injected server-side and never exposed to agent-supplied code.
