# SpecDeck2 plugin and MCP deployment audit — 27 September 2026

This second pass reviews the local Codex plugin against current OpenAI documentation, following the implementation audit in `code-review-2026-09-27.md`. It covers packaging, skills, protocol schemas and annotations, runtime boundaries, publication/persistence, viewer transport, native preparation, and the automated verification path. It does not claim scientific validation of arbitrary experiments or certification for every deployment environment.

## Guidance and architectural decisions

- [Codex plugins](https://developers.openai.com/codex/plugins) and [portable plugin packaging](https://developers.openai.com/plugins/build/plugins): retain the packaged local stdio server, focused skill, assets and scripts. Portable and Codex manifests are checked for presentation/version agreement. The bundled MCP SDK requires no user npm install.
- [Codex MCP configuration](https://developers.openai.com/codex/mcp): the documented default tool timeout is 60 seconds. A multi-minute first-use Python installation inside an ordinary tool call is inappropriate; use the existing host-executed setup launcher and return a structured recovery command when required.
- [MCP server guidance](https://developers.openai.com/plugins/build/mcp-server): retain focused tools, structured outputs/errors, reference resources and accurate read/write annotations. Tools operate on bounded local reports; there is no arbitrary execution or outbound network tool.
- [Codex skills](https://developers.openai.com/codex/skills), [plugin skills](https://developers.openai.com/plugins/build/skills#review-instruction-following), and [GPT-6 Astra instruction following](https://developers.openai.com/api/docs/guides/latest-model#gpt-6-astra-instruction-following): preserve a specific trigger description, user-instruction precedence and conditional reference documents. The skill explains the new recovery path briefly rather than adding a mandatory preparation checklist.

The MCP remains a local transport over shared application modules. Archive discovery and arbitrary scientific preprocessing remain agent-owned external operations. Native readers consume explicitly selected datasets; prepared arrays remain the general fallback. No additional MCP tools, scientific constraints, authentication service, UI framework or runtime library were added.

## Findings fixed

| Finding | Implemented change |
| --- | --- |
| Cold native preparation or SMILES depiction could install Python inside a tool call | Shared `ready-runtime.mjs` only admits an already prepared runtime. A missing/unhealthy runtime returns `runtime_unavailable`, recovery text and an absolute structured `setup_command`. The external launcher still provisions the locked environment. Pure prepared spectral reports work without Python. |
| Useful runtime/startup details were lost across HTTP or child-process boundaries | Preserve an explicit diagnostic allowlist across those boundaries. Per-source preparation failures include the same actionable setup information. |
| Upserts/replacement tools understated their ability to overwrite accepted content | Mark the six replacement/upsert/removal tools destructive. Keep inspection/validation read-only and all tools bounded to the local workspace. Revision checks continue to reject stale mutations. |
| Inline base-directory ambiguity could resolve arrays against the wrong directory | Reject relative inline `base_dir` and reject `base_dir` with file-backed `package_path`. |
| Dot-only IDs passed validation but URL normalization removed their path segments | Reject exactly `.` and `..` in protocol/package/molecule ID validation. Ordinary dotted IDs remain supported. |
| Capability URLs lacked an explicit referrer policy | All viewer responses now set `Referrer-Policy: no-referrer`; regression tests exercise capability, Host and Origin boundaries and unchanged state after rejected publication. |
| Shipped source and bundled protocol could drift | `npm run check:package` compares a fresh in-memory build and third-party notices against the packaged files without rewriting them. A regression deliberately corrupts a copied bundle and checks rejection. |
| Shell wildcard expansion differed across supported environments | `npm test` now enumerates test files in Node and passes explicit paths, including molecule integration tests. |
| No reusable platform verification workflow | Added a manual-only, least-privilege workflow with pinned action commits, Node 20 on Linux x64 and Node 22 on Linux arm64, Windows and Apple Silicon macOS; install/runtime checks precede offline tests. |

The viewer rendering design is unchanged in this pass. Prior browser interaction checks are documented in the first audit.

## Verification

- macOS arm64: 78 tests passed, zero skipped or failed. Includes actual SDK stdio calls, native readers, molecular workers, replacement integrity, cold-runtime recovery, cache removal, concurrent startup and HTTP boundaries.
- Plugin and skill authoring validators passed; packaged bundle verification, frontend syntax and Git whitespace checks passed.
- Production npm audit reported zero known advisories. This is dependency-advisory evidence, not a comprehensive security guarantee.
- Workflow YAML and four-platform matrix were checked locally. GitHub jobs have not run. Per the development policy, this workflow is manual-only: no push/PR triggers or development release gate.
- Refreshed local installation: `0.1.0+codex.20260927195356`. Its actual launcher initialized, advertised the embedded PNG diamond, listed 13 tools and six resources, and successfully validated a numerical report.
- Clean Linux arm64 / Node 20.20.2: cold installation and full scientific checks passed. The offline suite passed 76 tests and exposed two fake-provisioning tests that incorrectly inherited the outer offline setting. Those fixtures now explicitly permit their injected, network-free builder. All eight runtime unit tests then passed on Linux with container networking disabled, and on macOS. The entire Linux suite was not rerun after that test-only correction.

## Deployment scope and remaining gates

This is a local Codex plugin. OpenAI documents stdio MCP for that use. The broader public plugin directory currently requires a public HTTPS MCP endpoint, with local MCP submissions directed to OpenAI for support. A successful local installation is therefore not evidence of public-directory admission. Converting this product to a hosted service would be a separate architecture/privacy decision, not a prerequisite for continued local development.

These are deferred release considerations, not requirements for rapid development. Before advertising general availability, run the optional platform matrix, including native Windows and Linux x64 installations. Choose the project's distribution license; no project LICENSE exists and this audit does not choose one. Third-party notices are present. Performance limits for large scientific arrays and an accessibility assessment remain separate release checks; the viewer still materializes accepted arrays in memory.

No repository visibility change, commit, push or public submission was performed. The existing live viewer was left running; use a new chat to pick up the refreshed plugin tools and skill.
