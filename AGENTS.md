# SpecDeck2 development

Build a small vendor-independent viewer and reporting runtime, distributed as a plugin. The original SpecDeck repository is a visual/interaction reference, not this project's data contract or analysis policy.

- Product code belongs in `plugins/specdeck-dev/`; `specdeck-dev` keeps development installs distinct from the existing SpecDeck plugin.
- Runtime: Node 20+, standard library, no npm installation needed. Invoke `node plugins/specdeck-dev/scripts/specdeck.mjs`; do not invoke the original global `specdeck` for product operations.
- Scientific Python: use `node plugins/specdeck-dev/scripts/specdeck.mjs python ...`. The plugin provisions its own locked environment; do not rely on the original SpecDeck runtime. Deliberate dependency updates use the pinned uv version to regenerate `plugins/specdeck-dev/runtime/uv.lock`, followed by a cold setup and scientific checks.
- Keep data representation, scientific interpretation, display and agent instructions separate. Validate numerical integrity and references without imposing a scientific workflow.
- Preserve original experimental files. Generated packages, private data, browser captures and caches stay outside Git.
- Keep the skill concise; schemas and examples belong in its reference. Test behaviour with real files and independent agents when requested.
- Use `node --test tests/*.test.mjs`, syntax checks and a real browser smoke test for affected interactions. Do not claim support merely because a parser returned an array.
- All user-facing plot styling should match the original SpecDeck viewer unless a change is requested. Tab labels and order belong to the agent-authored views.
