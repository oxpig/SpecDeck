# Native preparation and plugin audit — 27 September 2026

SpecDeck2 now has one native preparation entry point and one common viewer contract. The directly tested Bruker path works; external scientific preparation continues to support other formats. Seventeen GPT-6 Luna medium Docker trials were retained across an initial seven-case run, a corrected seven-case run and three focused skill retests. This is a small development audit, not a reliability estimate or a scientific-identification benchmark.

## Architecture and scope

The agent discovers files, unpacks archives and selects exact experimental inputs using host tools. `prepare_spectra` receives an explicit list of format/path/optional-label records. It does not search a directory tree or accept an archive. Its first reader, `bruker-pdata`, decodes selected processed real 1D/2D Bruker data. Further readers can produce the same arrays and metadata without adding another viewer workflow or one MCP tool per vendor.

Preparation returns a standard report path and one indexed outcome per source. The overall status is `ready`, `partial` or `failed`; failures include a code and explanation. Successful parts remain usable. `open_report(package_path)` opens the result; `add_datasets(data_path=package_path)` adds it to an existing report with revision checking. Nothing is published automatically during preparation.

The native reader validates encoding, dimensions, finite values, calibration and binary length; preserves signs and Bruker intensity scaling; reconstructs submatrix layout; records consumed-file checksums and processing parameters; and uses existing processed coordinates. It does not phase, Fourier transform, baseline-correct, normalize or re-reference data. Raw FIDs, 3D, inconsistent sizes and unsupported partial/padded representations remain explicit external-preparation cases. Native support does not mean every Bruker representation is supported.

For other formats, the agent uses the bundled scientific Python to create the same document. No arbitrary Python or shell execution tool was added to MCP. The Python worker behind native preparation is a fixed packaged reader. The existing schema, molecules, annotations and viewer remain independent of vendor decoding.

The MCP launcher retains a content-addressed copy of its packaged implementation before initialization. Active servers can launch a viewer and run native readers after their original installation cache disappears. Tests actually remove that cache. Old active snapshots are retained rather than deleted speculatively. Viewer startup failures now expose their actual cause.

## OpenAI guidance applied

Reviewed the official [MCP server guidance](https://developers.openai.com/plugins/build/mcp-server), [plugin guidance](https://developers.openai.com/plugins/build/plugins), [skill guidance](https://developers.openai.com/plugins/build/skills), and [GPT-6 Astra instruction-following guidance](https://developers.openai.com/api/docs/guides/latest-model#gpt-6-astra-instruction-following).

Implementation choices are ours, based on that guidance: focused tools with explicit inputs, structured results and appropriate annotations; a portable plugin manifest/MCP configuration; a precise skill description; concise routing with detailed contracts in references/resources; and explicit respect for user instructions. The skill gives the model scientific-method freedom and does not turn a reader limitation into a chemistry rule. The branded server icon remains included. The plugin and skill authoring validators pass. No separate Astra trial was run in this audit; the behavioral tests below use the requested Luna model.

## Direct verification before agent trials

A real local MCP client prepared seven inputs: proton, carbon, signed DEPT-135, COSY, HSQC, HMBC and NOESY. All loaded without reader warnings. The resulting live viewer was checked, including negative DEPT signals and the 2D axis direction. The NOESY example is explicitly marked as a separate sample. Direct artifacts are in `artifacts/native-preparation/`.

The full automated suite passes **64 tests**. Coverage includes independent known-value fixtures for both byte orders and int32/float64 encodings, signed data, blocked 2D reconstruction, axis calibration, missing companions, truncation, partial success, unavailable runtime, native import into an existing report, and cache-removal lifecycle behavior. Unit fixtures validate the numerical convention independently; real-data array comparisons use the same nmrglue reader and cannot establish source calibration truth.

## Luna trial setup

Harbor 0.23.0, Codex CLI 0.156.1, GPT-6 Luna medium, local Linux ARM64 Docker, three concurrent trials and a 600-second limit. Prompts requested viewing experimental data without naming the plugin or prescribing its tools. The plugin was installed through a local marketplace and exposed normally. Selected input files were mounted read-only; no answer manifests, host workspace or Docker socket were exposed. The deliberate damaged input was a separate copy. The scientific runtime was preprovisioned; this is not a fresh-download test.

Each run preserves its task prompts, configuration, frozen plugin checksums, tool/command history, exposed model reasoning summaries, outputs and available browser screenshots. These histories show observable behavior; they are not a complete record of private model reasoning. Docker-local URLs in agent finals are historical and are not promised to remain live.

## Results

Every agent read the skill: **17/17 trials**. The corrected seven-case round opened a viewer in **7/7**, with the damaged case deliberately displaying only its valid input. Independent saved-array comparisons passed for every displayed dataset in that round and in the three focused retests.

| Corrected round | Preparation used | Wall time | Outcome | Agent screenshots |
| --- | --- | ---: | --- | ---: |
| Seven Bruker NMR experiments | Native `prepare_spectra` | 113 s | Seven views, no handwritten decoding; signed DEPT and 2D checked | 5 |
| IR CSV + UV text | External Python | 90 s | Two views; paired source values preserved | 2 |
| EPR BES3T DSC/DTA | External Python | 77 s | All 1,500 signed values and field coordinates preserved | 0 |
| LC–MS NPZ | External Python | 67 s | Channel 0 TIC and documented scan 601, 4.975 min | 0 |
| NMRPipe HSQC + TOCSY | External Python | 121 s | Correct matrix transpose and header-derived coordinates | 4 |
| CV + impedance XLSX | External standard-library parsing | 93 s | CV order retained; Nyquist uses recorded Z′/−Z″ columns | 0 |
| Valid + damaged Bruker | Native partial result | 76 s | Valid proton shown; invalid calibration reported without invention | 0 |

The numbers count screenshot calls, not complete visual coverage of every tab. Browser navigation/DOM inspection alone does not establish plot integrity. Three later focused retests of IR/UV, LC–MS and electrochemistry all used screenshots and completed in 92, 92 and 110 seconds respectively. The LC–MS retest added separate TICs for both channel codes and retained the selected scan. Its screenshot covered the first chromatogram, not every tab.

## Failures, fixes and remaining friction

1. **Initial Docker runtime failure.** The MCP child did not inherit the custom science-home variable and attempted provisioning at its default location; restricted networking blocked that attempt. The initial native-NMR trial therefore failed honestly. The harness was corrected to make the preinstalled runtime available at its standard path, then a native call was verified with networking disabled before rerunning. This was an environment configuration issue, not an unsupported spectrum. Runtime setup failures are now cached for the batch rather than retried per source.
2. **Handwritten preprocessing risk.** The initial damaged-input fallback script rescaled data already scaled by `nmrglue.read_pdata`, changing amplitude. The corrected native path avoided that script and preserved the valid signal. This is a concrete benefit of tested native readers. External preparation still requires numerical review.
3. **Runtime and writable-path instructions.** Agents sometimes tried `python`/`python3` or wrote beside read-only inputs. The skill now places the exact scientific launcher command in the preparation step and explicitly requests separate writable outputs. The IR/UV retest followed it cleanly; electrochemistry used the launcher; LC–MS still made an initial system-Python attempt and a failed source-directory write before recovering. Stronger wording improved behavior but did not eliminate those mistakes.
4. **Visible verification.** The skill now asks for a rendered visual check and explains why DOM text is insufficient. All three retests took screenshots. This does not prove all future agents or all tabs will be checked.
5. **Optional libraries.** `openpyxl` is not in the pinned science stack. The spreadsheet agent recovered with ZIP/XML parsing. We did not silently alter the locked environment or add a generic execution MCP to accommodate this one case.
6. **Small presentation defects remain.** The minimal Linux test image lacks some toolbar glyphs, rendered as boxes. One second-round electrochemistry final truncated the otherwise correct viewer URL. The source-value checks passed, but these results should not be described as a flawless end-to-end UX.

## Evidence and next steps

- Initial run and consolidated metrics: `artifacts/benchmarks/mcp-readers-luna-20260927/` (`audit-summary.json`, `audit-arrays.py`, `summarize-trials.mjs`).
- Corrected seven-case run: `artifacts/benchmarks/mcp-readers-luna-20260927-round2/` (`snapshot.json`, `numerical-audit.json`, `jobs/`).
- Focused retests: `artifacts/benchmarks/mcp-readers-luna-20260927-round3/` (same evidence layout).
- Each trial has `agent/codex.txt`, session/history artifacts, workspace/temp archives, and browser captures when produced. Native output directories from round two are retained under `captured-state`; round three also archives application report state directly.

The architecture is working without making MCP a filesystem crawler or a scientific-policy engine. Next native adapters should be chosen from repeated measured friction and each should emit the same contract. These trials exercise NMRPipe, EPR, CSV/text, NPZ and XLSX through the external route; they are not claims of native support for those formats or proof of universal loading. Raw FID processing, JEOL/Varian, installation on Windows/x64 Linux and broader randomized agent trials remain outside this audit.
