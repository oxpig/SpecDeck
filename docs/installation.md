# Installing and updating SpecDeck

Follow this guide for the user's prompt:

> Install SpecDeck from https://github.com/oxpig/SpecDeck

Use the deterministic installer below through the host's normal execution and
permission flow. The numbered steps remain available for diagnosis and recovery;
they use the same helpers. No global Node or Python installation, `npm install`,
or agent-authored configuration edits are required.

While the repository is private, authenticated Git access is required. A web
request returning 404 does not establish that authenticated Git cannot clone it.
A clone may be used to read these instructions and run the installer entry point.
The installer prepares the plugin installed by the host, not the source clone.

## Recommended installation

Identify the current host as described in step 1. Clone this repository if needed,
read the installer, and run from the repository root (replace HOST with `codex`,
`claude-desktop`, or `claude-cli`):

```sh
sh scripts/install-specdeck --host HOST
```

On Windows PowerShell, run `& .\scripts\install-specdeck.cmd --host HOST`.
If the host CLI is not on PATH, add `--cli` with its absolute executable path.
Do not install another copy of the host CLI.

The installer uses the native plugin manager, prepares and verifies the managed
runtime, checks MCP startup, and registers the Claude connection where needed.
Require `status: "installed"`, then follow the restart and native verification
steps in section 5. A failure names the failed step and completed steps; diagnose
that failure before retrying. Repeating setup preserves reports and reuses healthy
runtimes. For an update, run the installer from a current checkout.

If setup cannot finish, use the corresponding numbered step below. A permission
denial requires the host's normal approval process; the staged route must not be
used to bypass it.

## Staged installation and recovery

## 1. Identify the host and existing installation

Use the current session's host unless the user names another. Do not infer it
from the operating system or other executables on PATH. In Claude,
`CLAUDE_CODE_ENTRYPOINT=claude-desktop` identifies Desktop; `cli` and `sdk-cli`
identify terminal/headless sessions. Ask only if session context and this marker
do not resolve the host. For remote sessions, identify which computer should run
SpecDeck before installing. Local Desktop setup supports macOS, Windows, and Linux.

Find the host's existing CLI (`codex` or `claude`); use its absolute path if it
is not on PATH. Codex may supply `CODEX_CLI_PATH`. Do not install another host CLI.
Run its `plugin marketplace list --json` and `plugin list --json` commands.
If a marketplace named `specdeck` points anywhere other than `oxpig/SpecDeck`
or its previous address `oxpig/SpecDeck2` (including a local development checkout),
stop and resolve the conflict with the user. Do not remove unrelated registrations or enable duplicate SpecDeck copies.

## 2. Install through the host's plugin manager

For a new marketplace, run the matching command:

| Host | Add marketplace | Install plugin |
| --- | --- | --- |
| Codex | `codex plugin marketplace add oxpig/SpecDeck` | `codex plugin add specdeck@specdeck --json` |
| Claude (Desktop or terminal) | `claude plugin marketplace add oxpig/SpecDeck` | `claude plugin install specdeck@specdeck --scope user` |

If the correct marketplace already exists, skip adding it. For an existing
installation or an update, use the commands in **Updates** below instead.

Confirm `specdeck@specdeck` is enabled with `plugin list --json`. Obtain its
absolute installed path from Codex's `plugin add --json` result (`installedPath`)
or Claude's user-scoped list entry (`readFromFolder`, otherwise `installPath`).
Do not guess a cache path or version directory. The installed `plugin.json` must
identify `specdeck`. If disabled, ask the user before overriding that choice.

## 3. Prepare the runtimes

First select a compatible Node executable. This command reuses an existing
selection, Codex's bundled Node, or Node 22+ on PATH. If none is available, it
installs the pinned, checksum-verified private Node runtime. It prints the
absolute executable path to use for the remaining steps.

macOS/Linux:

```sh
sh "<installed-plugin>/scripts/launch-node" -p "process.execPath"
```

Windows PowerShell:

```powershell
& "<installed-plugin>\scripts\launch-node.cmd" -p "process.execPath"
```

Replace placeholders with the returned absolute paths. Then prepare scientific
Python as a separate command:

```sh
"<node>" "<installed-plugin>/scripts/science.mjs" runtime setup
```

In PowerShell, prefix commands that start with a quoted executable with `&`.
Setup uses SpecDeck's locked uv environment, downloads verified dependencies when
needed, and reuses a healthy environment. Require `status: "ready"` and
`checks: "scientific"`. Do not substitute system Python or unpinned packages.
On minimal Debian/Ubuntu systems, if setup reports missing `libXrender.so.1` or
`libXext.so.6`, give the user `sudo apt-get install libxrender1 libxext6` to run in
their terminal, then retry. Do not attempt unattended `sudo` or change packages
unrelated to the reported failure.

## 4. Register the Claude connection

Codex receives its MCP configuration from the plugin; skip this step there.
For Claude, run exactly one of the following using the selected Node:

| Claude host | Registration command |
| --- | --- |
| Local Code session in Desktop | `"<node>" "<installed-plugin>/hosts/claude/install.mjs"` |
| Terminal | `"<node>" "<installed-plugin>/hosts/claude/register-terminal.mjs"` |

Terminal registration accepts `--cli /absolute/path/to/claude` if needed.
These helpers register a stable launcher that resolves the currently installed
user plugin, so Claude's cache path can change on update. They preserve unrelated
settings, refuse unmanaged conflicts, and safely reuse/update their own entries.
They do not install plugins or runtimes. Do not add a second connection to work
around a session that has not restarted. See [Claude integration](claude-integration.md).

## 5. Verify and reconnect

Check the installed MCP server separately, substituting `codex`,
`claude-desktop`, or `claude-cli` for HOST:

```sh
"<node>" "<installed-plugin>/scripts/check-installation.mjs" HOST
```

Require `status: "ready"`. This checks startup and tools using a temporary
library; it does not prove that the current host session loaded the connection.
After all steps pass, report setup complete and explain the required restart:
restart Codex or start a fresh session; for Claude Desktop, restart Claude and
start a fresh local Code session; for terminal Claude, start a fresh session.
Then call the registered `list_reports` tool. In Desktop, open the library to
check the viewer. Do not claim native UI verification from a CLI check alone.

## Updates and interrupted setup

Refresh only the existing SpecDeck marketplace and plugin:

| Host | Refresh marketplace | Update plugin |
| --- | --- | --- |
| Codex | `codex plugin marketplace upgrade specdeck` | `codex plugin add specdeck@specdeck --json` |
| Claude | `claude plugin marketplace update specdeck` | `claude plugin update specdeck@specdeck --scope user` |

Resolve the installed path again, then repeat steps 3–5. Reports are preserved;
unchanged runtimes are reused. Existing MCP connections keep their previous code
until restarted. For an interrupted installation, inspect what completed and
resume the failed step; do not uninstall a working plugin or recreate settings.

If a host blocks an action, stop that action and use its normal permission flow,
or give the user the exact command to run. Do not change permission rules,
disable review, or split a denied action into commands to evade its decision.
For runtime diagnosis, use `science.mjs runtime doctor` and the
[scientific runtime guide](science-runtime.md). Repair only a diagnosed failure.
