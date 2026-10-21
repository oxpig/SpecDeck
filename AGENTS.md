# SpecDeck development

Build a small vendor-independent viewer and reporting runtime, distributed as a plugin. The original SpecDeck repository is a visual/interaction reference, not this project's data contract or analysis policy.

- Product code belongs in `plugins/specdeck-dev/`; `specdeck-dev` keeps development installs distinct from the existing SpecDeck plugin.
- Viewer operations are MCP-only. Installed entry point: `src/mcp-launch.mjs` retains a content-addressed runtime snapshot for active connections. Protocol source: `src/mcp.mjs`; shipped bundle: `src/mcp-server.mjs`. Run `npm ci` and `npm run build:mcp` after protocol changes. Installed users use the packaged Node resolver (Codex's bundled Node, then Node 20+ on PATH), with no npm install. Use internal modules and MCP clients for development checks; do not reintroduce a viewer CLI or invoke original SpecDeck.
- Scientific Python: use `sh plugins/specdeck-dev/scripts/science python ...` on POSIX or `& "plugins/specdeck-dev/scripts/science.cmd" python ...` in Windows PowerShell. The plugin provisions its own locked environment; do not rely on the original SpecDeck runtime. Deliberate dependency updates use the pinned uv version to regenerate `plugins/specdeck-dev/runtime/uv.lock`, followed by a cold setup and scientific checks.
- Keep data representation, scientific interpretation, display and agent instructions separate. Validate numerical integrity and references without imposing a scientific workflow.
- Preserve original experimental files. Generated packages, private data, browser captures and caches stay outside Git.
- Keep the skill concise; schemas and examples belong in its reference. Test behaviour with real files and independent agents when requested.
- Use `npm test`, syntax checks and a real browser smoke test for affected interactions. Do not claim support merely because a parser returned an array.
- All user-facing plot styling should match the original SpecDeck viewer unless a change is requested. Tab labels and order belong to the agent-authored views.

## Installation requests

For “Install SpecDeck from https://github.com/oxpig/SpecDeck2”, follow the GitHub marketplace installation in README.md. Use Codex's plugin installation flow and packaged setup skill; do not build the repository or manually add another MCP server. Private repository access is required while the repository remains private. Do not change repository visibility or its GitHub name.

## Development approach

- Consult relevant current official OpenAI documentation on plugins, skills, MCP and prompting during planning and before implementation; cite the guidance used.
- Keep work focused on the requested outcome. Propose exact changes to AGENTS.md, skills and MCP interfaces for user approval before applying them.
- Keep instructions concise and nonduplicative; put syntax/examples in references. Verify new and changed behaviour with targeted checks.

## Verification during rapid development

Use targeted checks for the affected behavior. Run the full local suite for broad changes when warranted. Platform CI is manual-only; do not add automatic push/PR checks or treat release certification as a development gate unless the user asks.
