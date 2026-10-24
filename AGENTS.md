# SpecDeck development

Build SpecDeck as a small vendor-independent viewer and reporting runtime, distributed as a plugin.

- Product code belongs in `plugins/specdeck/`; the plugin identifier is `specdeck`.
- Viewer operations are MCP-only. Installed entry point: `src/mcp-launch.mjs` retains a content-addressed runtime snapshot for active connections. Protocol source: `src/mcp.mjs`; shipped bundle: `src/mcp-server.mjs`. Run `npm ci` and `npm run build:mcp` after protocol changes. Both MCP and scientific commands use the packaged Node launcher. It reuses a saved compatible Node selection or discovers Codex’s bundled Node / Node 22+ on PATH; if none is available, it installs a pinned, checksum-verified private Node runtime automatically. No global Node installation or shell-profile edits are needed. Installed users do not run npm. Use internal modules and MCP clients for development checks; do not reintroduce a viewer CLI or invoke original SpecDeck.
- Scientific Python: use `sh plugins/specdeck/scripts/science python ...` on POSIX or `& "plugins/specdeck/scripts/science.cmd" python ...` in Windows PowerShell. The plugin provisions its own locked environment; do not rely on the original SpecDeck runtime. Deliberate dependency updates use the pinned uv version to regenerate `plugins/specdeck/runtime/uv.lock`, followed by a cold setup and scientific checks.
- Keep data representation, scientific interpretation, display and agent instructions separate. Validate numerical integrity and references without imposing a scientific workflow.
- Preserve original experimental files. Generated packages, private data, browser captures and caches stay outside Git.
- Keep the skill concise; schemas and examples belong in its reference. Test behaviour with real files and independent agents when requested.
- Use `npm test`, syntax checks and a real browser smoke test for affected interactions. Do not claim support merely because a parser returned an array.
- All user-facing plot styling should match the original SpecDeck viewer unless a change is requested. Tab labels and order belong to the agent-authored views.

## Installation requests

For installation requests, follow the host-specific workflow in README.md. Codex uses its plugin installation flow. Claude Code in Desktop uses the same plugin for skills and selection context, plus the packaged Claude setup script for its Desktop MCP connection. Do not create additional MCP connections beyond that workflow. Private repository access is required while the repository remains private. Do not change repository visibility or its GitHub name.

## Development approach

- Consult relevant current official OpenAI documentation on plugins, skills, MCP and prompting during planning and before implementation; cite the guidance used.
- Keep work focused on the requested outcome. Propose exact changes to AGENTS.md, skills and MCP interfaces for user approval before applying them.
- Keep instructions concise and nonduplicative; put syntax/examples in references. Verify new and changed behaviour with targeted checks.

## Verification during rapid development

Use targeted checks for the affected behavior. Run the full local suite for broad changes when warranted. Platform CI is manual-only; do not add automatic push/PR checks or treat release certification as a development gate unless the user asks.
