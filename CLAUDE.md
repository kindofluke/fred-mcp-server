# FRED MCP Server — Claude Code Guide

## What this project is

An MCP server exposing two tools (`search_api`, `run_api`) that let AI agents query the FRED economic data API. Built with Deno. Entry point is `main.ts`.

## Running the server

```bash
export FRED_API_KEY=your_key
deno task start      # stdio mode (for MCP clients)
deno task dev        # stdio mode with file watching
PORT=8080 deno task start  # HTTP mode
```

## Architecture

- **`main.ts`** — everything: server factory, tool registration, transport selection
- **`openapi.yaml`** — full FRED OpenAPI spec, loaded at startup and used by `search_api`
- **`deno.json`** — tasks and import map

Transport is selected at startup: if `PORT` is set, uses HTTP (`WebStandardStreamableHTTPServerTransport`); otherwise uses stdio (`StdioServerTransport`). HTTP mode creates a new server+transport per request (stateless).

## The two tools

### `search_api`
Regex grep over `openapi.yaml` with 3 lines of context around each match, capped at 300 output lines. Agents should use this first to discover endpoint paths and parameters before writing `run_api` code.

### `run_api`
Takes an async arrow function as a string, wraps it in a harness that provides a `fred` client, and executes it via `AsyncFunction`. The harness injects the API key and always appends `file_type=json`. Network is restricted to `api.stlouisfed.org` at the Deno process level — no additional sandboxing needed.

## Security model

Deno is started with `--allow-net=api.stlouisfed.org` — agent code cannot reach any other host. The `FRED_API_KEY` env var is read by the harness at call time via `Deno.env.get()` and never passed to agent-supplied code directly.

## Running tests

```bash
deno test --allow-env=FRED_API_KEY --allow-net=api.stlouisfed.org
```

Tests live in `main_test.ts`.

## Environment variables

| Variable | Required | Description |
|----------|----------|-------------|
| `FRED_API_KEY` | Yes | FRED API key — get one free at fred.stlouisfed.org |
| `PORT` | No | Set to enable HTTP mode instead of stdio |
