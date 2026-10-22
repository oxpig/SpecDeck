# Local plugin behaviour trials

Run from the SpecDeck repository with Node, Docker Desktop running, and a working
Codex account login (`codex login`). The runner uses a disposable copy of the
file-backed Codex login, never the host configuration, history or report library.
Credentials are not included in images or saved trial results. Model requests
still go to OpenAI; the container is local, the model is not. Use only data you
are authorised to send for analysis.

Write a normal user prompt in a text file, referring to the input directory as
`/data`. The runner passes it unchanged. For example:

> Use SpecDeck to analyse the data in /data and explain what it tells us about the sample.

```sh
node scripts/run-agent-trial.mjs \
  --data /absolute/path/to/experimental-data \
  --prompt /absolute/path/to/prompt.txt \
  --output /tmp/specdeck-trials/example \
  --model gpt-6.1-sol --effort medium --speed fast --timeout 1800
```

The output directory must not exist. Select just the experimental input folder;
its parent (including any answers or earlier analyses) is not mounted. Inputs and
the source snapshot are read-only. The container has network access, but Codex
web search is disabled. No host Docker socket or home directory is mounted.

Each run snapshots the current plugin, including uncommitted skill edits, and
installs it through Codex's normal local marketplace flow. The scientific runtime
is built and checked using the plugin's locked installer. Docker caches that
layer across skill edits. Concurrent runs use separate workspaces and libraries.
This is for trusted local development, not hostile-code isolation.

Saved results:

- `manifest.json`, `plugin-files.json`, `snapshot/`, `image.json`: exact plugin,
  runtime image, model, effort, status and times.
- `prompt.txt`, `events.jsonl`, `stderr.log`, `results/final.txt`: unchanged prompt,
  timestamped Codex events and final answer.
- `workspace/`: agent-authored files.
- `results/library/<report_id>/current.json`: materialised report, retained after
  the container exits. Open this file with SpecDeck's `open_report` to inspect it.
- `results/installation.json`, `plugins.json`, `runtime.json`: setup receipts.

Reports retain container paths in provenance; original inputs remain at the host
path recorded in the manifest. This runner tests tool use and report authoring,
not desktop app rendering or selection context. Review those in the desktop viewer.
No benchmark task, verifier, score or agent-facing analysis hints are added.
