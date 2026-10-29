# Scientific runtime distribution

SpecDeck ships a small runtime definition and a first-use provisioner, rather than
committing platform-specific Python installations into its plugin. The Node viewer
remains independent. Scientific scripts run through the separate plugin-local scientific launcher:

```sh
sh plugins/specdeck/scripts/science python prepare.py
sh plugins/specdeck/scripts/science runtime setup
sh plugins/specdeck/scripts/science runtime doctor
sh plugins/specdeck/scripts/science runtime repair
```

On Windows PowerShell, use `& "plugins/specdeck/scripts/science.cmd"` with the same arguments. Both wrappers and the Claude MCP registration use the shared Node launcher. It remembers a compatible Node selection, checks Codex locations and PATH, then provisions a private pinned Node if needed. No shell-profile or global Node installation is required. Native Windows validation is still required. No system Python is needed.

Native `prepare_spectra` and molecule rendering use the prepared runtime through fixed packaged workers; MCP does not expose arbitrary Python execution.

The first `python` command installs automatically when necessary. `setup` prepares
it explicitly. `doctor` checks an existing runtime without downloading; `repair`
builds a verified replacement. Python arguments, stdin, output, working directory
and exit status pass through. Viewer and runtime diagnostics are JSON; installation
progress goes to stderr.

## Why first-use provisioning

[OpenAI's plugin guidance](https://developers.openai.com/plugins/build/plugins)
allows bundled scripts, skills and hooks, but installing a plugin does not
implicitly trust its hooks. Accordingly, this implementation uses an ordinary
packaged launcher, invoked by the declared
[onboarding skill](../plugins/specdeck/skills/setup/SKILL.md), and makes no
claim that downloading the plugin executes an installer. There is no additional
MCP server, mandatory SessionStart hook or unsupported dependency manifest field.
The concise skill links conditional setup details, following
[OpenAI's skill guidance](https://developers.openai.com/plugins/build/skills).

On minimal Debian/Ubuntu installations, RDKit drawing requires the system libraries
`libxrender1` and `libxext6`. Install these using the system package manager before
setup; SpecDeck does not elevate privileges or install system packages itself.
The scientific setup check verifies SVG drawing as well as molecular operations.

## Definition and activation

The plugin's `runtime/` directory contains:

- `pyproject.toml` and `.python-version`: exact top-level library and Python pins.
- `uv.lock`: resolved transitive dependencies, wheel URLs and SHA-256 hashes.
- `bootstrap.json`: pinned uv release archives and their upstream SHA-256 hashes.
- `check.py`: offline version and numerical/scientific checks.

The current stack uses Python 3.12.15, NumPy 2.4.6, SciPy 1.18.0, NMRGlue 0.11,
NMR-ESPy 2.1.0, RDKit 2026.3.4, Matplotlib 3.11.0, MessagePack 1.2.1, Pillow 13.0.0, and Typst 0.15.0. The six original scientific library pins
were selected from the working original SpecDeck environment; transitive versions
are resolved and tested independently here. Neither code nor runtime from that
repository is imported. The lock is the authoritative complete list.

The launcher downloads uv 0.13.4 directly from its
[official release](https://github.com/astral-sh/uv/releases/tag/0.13.4), verifies
its checksum before extracting or executing it, and uses managed Python with
`uv sync --locked --no-build --no-install-project`. Wheels and Python are installed
under SpecDeck's durable user-owned science directory. No shell installer, shell
profile edit or system Python installation is involved. uv verifies locked wheel
hashes, and its pinned release supplies managed-Python download metadata.
See uv's [locking/sync guidance](https://docs.astral.sh/uv/concepts/projects/sync/).

An environment's key covers platform, runtime definition and bootstrap code. The
plugin path and marketplace cachebuster are excluded, so copying the identical
plugin does not reinstall Python. Candidate environments are created at their
permanent paths: virtual environments contain absolute paths and must not be
renamed after creation. Activation is an atomic pointer replacement after all
scientific checks pass. Concurrent setup calls may prepare separate candidates;
only complete candidates can become active. Failed builds are removed, and failed
repairs preserve the existing activation. Abrupt process termination may leave an
unused candidate, never an accepted runtime. Previous environments are retained
for running processes; there is no automatic deletion or in-place upgrade.

Ambient Python/uv environment settings and user uv configuration cannot redirect
installation into another virtualenv. Invocation checks the pinned versions;
setup, repair and doctor also exercise scientific operations. Checks are runtime
health tests, not restrictions on the agent's analysis method.

See the [agent runtime reference](../plugins/specdeck/skills/specdeck/references/science-runtime.md)
for storage, custom location, offline operation and additional specialist software.
Libraries and downloaded tools retain their own upstream licenses and notices.

## MCP execution boundary

Native preparation and molecule depiction require a ready runtime and never install dependencies inside an MCP request. Missing or unhealthy runtimes return `runtime_unavailable` with a structured external `setup_command`. The agent runs that command with host execution permissions, then retries. A prepared environment is verified before use.

## Platform verification

| Target | Bootstrap prerequisites | Native verification in this change |
| --- | --- | --- |
| Apple Silicon macOS | macOS 12+, Node 22+, system tar | Cold install, science checks and CLI integration passed |
| Linux arm64 | glibc 2.28+, Node 22+, tar, libXrender/libXext | Cold Docker install, scientific checks, all 763 tests and offline reuse passed |
| Linux x64 | glibc 2.28+, Node 22+, tar, libXrender/libXext | Release archives configured; native execution not yet tested |
| Windows x64 | Windows 10/11, Node 22+, tar.exe | Release archive configured; native execution not yet tested |

The pinned scientific stack has wheels for these targets. An unsupported platform
fails clearly; installation does not silently substitute a system Python or compile
unverified dependencies. Intel macOS and Windows ARM are not bootstrap targets in
this version. The Node-only viewer does not depend on this target list.

The installation launchers were verified on Apple Silicon macOS using Codex's bundled Node 24.21.0 with no Node on PATH: clean scientific setup, offline reuse, MCP startup from a copied plugin without node_modules, recovery, and report persistence across restart. Codex's CLI recognises the repository marketplace. Native Windows launcher execution and desktop onboarding invocation remain unverified; the manual platform workflow includes the launcher tests.

## Native installation check

Refresh through Codex's supported installation flow from the owning source; do not patch the installed cache. For local development, register this checkout with `codex plugin marketplace add /absolute/path/to/SpecDeck2` and install `specdeck@specdeck`, matching the shipped app-link identity. Verify access to existing reports before disabling a duplicate personal installation.

Check that Codex parses the packaged MCP configuration, discovers SpecDeck's tools, and successfully calls `list_reports`. Verify the onboarding skill and an app view in the desktop host. Direct SDK startup tests do not exercise Codex's configuration parser. Test native installation on each intended platform; a passing test on macOS does not establish Windows support.

## Verification and updates

The regular suite covers checksum corruption, ambient environment isolation,
missing-runtime diagnosis, offline refusal, successful reuse, failed repair,
concurrent activation, dependency changes and plugin relocation:

```sh
node --test tests/*.test.mjs
```

The opt-in integration test downloads everything into a fresh temporary home,
uses `python` to trigger installation, runs all scientific checks, then verifies
offline operation, literal arguments, stdin, working directory and nonzero exit
status. It cleans up its test runtime afterward. Use `SPECDECK_TEST_PLUGIN` to
exercise an installed plugin directory instead of the checkout:

```sh
node --test tests/science-runtime.integration.mjs
```

Scientific checks exercise NumPy FFTs, SciPy linear algebra, NMRGlue signed
NMRPipe file round-tripping, NMR-ESPy synthesis and parameter fitting, RDKit
stereochemistry and 3D embedding, and Matplotlib PNG rendering. These establish
library operation, not universal vendor-format support or scientific correctness
for arbitrary experiments.

To change dependencies deliberately, edit the pins, regenerate the lock with the
pinned uv version, review the diff, run the regular suite and cold integration test
on each intended release platform. `uv lock --directory plugins/specdeck/runtime
--no-config --python 3.12.15` regenerates this definition. Never resolve or upgrade
packages during ordinary viewer use. A changed definition gets a separate runtime;
the existing environment remains available to older plugin versions.

## Node bootstrap

The shared resolver saves its selection in the application-data directory
`SpecDeck2/node/selected-node`, outside plugin caches. The fallback downloads an official archive pinned in
`plugins/specdeck/runtime/node-releases.txt`, verifies its SHA-256 before
execution, retains only Node and its licence, then publishes the version directory
atomically. Failed downloads leave no active selection. Concurrent setup reuses
the first valid selection. A changed private-runtime pin takes effect on the next
launch; already-running processes are not stopped. Previously selected external
Node installations are reused while compatible.

`SPECDECK_NODE_HOME` selects an absolute runtime directory for isolation.
`SPECDECK_NODE_OFFLINE=1` (or `SPECDECK_SCIENCE_OFFLINE=1`) prohibits a Node download;
an existing selection still works. The shell bootstrap needs curl, tar and
sha256sum or shasum. Windows uses built-in PowerShell. Bootstrap messages go to
stderr so MCP stdout remains a clean JSON-RPC stream. The setup workflow prepares
the runtime before opening a new agent session.
