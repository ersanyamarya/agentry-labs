# MCP servers in other coding agents

Where Codex, Antigravity, Cursor and Hermes keep user MCP servers, and how agentry writes to them. Copilot and OpenCode
have their own files: [copilot-config-sources.md](copilot-config-sources.md) and [opencode-support.md](opencode-support.md).

Checked on 2026-12-23. **docs** means the program's own documentation, **source** its source code, **tested** a run of the real
program. Only Codex was tested: the others are not installed on the author's machine. Cursor's documentation address now leads
to pages titled "Grok Build", which still describe `~/.cursor/mcp.json`.

| | Codex | Antigravity | Cursor | Hermes |
|---|---|---|---|---|
| User file | `~/.codex/config.toml` (`$CODEX_HOME`) | `~/.gemini/config/mcp_config.json` | `~/.cursor/mcp.json` | `~/.hermes/config.yaml` |
| Where | `[mcp_servers.<name>]` | `mcpServers` | `mcpServers` | `mcp_servers` |
| Local server | `command`, `args`, `env`, `env_vars` | `command`, `args`, `env` | `type: "stdio"`, `command`, `args`, `env` | `command`, `args`, `env` |
| Remote server | `url` | `serverUrl` (`url` also works) | `url` | `url` |
| Old SSE transport | no | no | yes | yes, `transport: sse` |
| A variable in a value | not expanded; fields name it instead | none documented | `${env:NAME}` in command, args, env, url and headers | `${NAME}` in command, args, url and headers |
| agentry writes it | yes | yes, servers without variables | yes | no |
| Evidence | docs, source, tested (`codex mcp list`, `mcp get`) | docs | docs | docs |

Sources: `developers.openai.com/codex/mcp`, `codex-rs/config/src/mcp_types.rs` and `codex-rs/cli/src/mcp_cmd.rs` in
`openai/codex`, `antigravity.google/docs/mcp`, `cursor.com/docs/mcp`, and the MCP pages of `hermes-agent.nousresearch.com/docs`.

## How a Claude server is written

| Claude | Codex | Cursor | Antigravity |
|---|---|---|---|
| env `KEY` with a value or `${KEY}` | `env_vars = ["KEY"]` | `"KEY": "${env:KEY}"` | refused |
| env `KEY` with `${OTHER}` | refused: only its own name can be passed on | `"KEY": "${env:OTHER}"` | refused |
| header `Authorization: Bearer ${NAME}` | `bearer_token_env_var = "NAME"` | `"Bearer ${env:NAME}"` | refused |
| another header with `${NAME}` | `env_http_headers = { "X" = "NAME" }` | `"${env:NAME}"` | refused |
| a header with a plain value | a variable named after server and header | the same | refused |
| an argument with a variable or secret | refused | `${env:NAME}` | refused |
| a secret in the command or URL | refused | refused | refused |

No value is ever copied, also not one that looks harmless: agentry cannot tell for sure. The preview names the variables to
set before the agent starts.

## Rules for the files

- **Codex's file is written by hand,** so a server is added as text at the end and taken out the same way. The file is parsed
  before and after; when anything else would change, agentry refuses.
- **Previews of a `.toml` file** show only headers, commands, arguments, addresses and variable names. Every other value is masked.
- **A link is not followed.** When the file is a link (dotfiles), agentry says so and leaves it alone.
- **Hermes is left out:** agentry has no way to edit YAML text and check the result, the Hermes docs do not list `env` among
  the expanded fields, and it could not be tested here. `hermes mcp add` and `hermes import-agent claude-code` do the same job.
