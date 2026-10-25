# Installing and updating SpecDeck

Follow this guide when asked to install SpecDeck from GitHub in Codex or Claude
Code. The user-facing prompt remains:

> Install SpecDeck from https://github.com/oxpig/SpecDeck2

While the repository is private, the user's GitHub account must have access.
Host permissions, authentication or a restart may require the user's action.

## Install

Clone this repository and run the appropriate installer from the checkout.
It installs from the GitHub marketplace, finds the installed plugin, registers
its host connection, prepares scientific Python and checks MCP startup. Do not
stop after adding the marketplace or installing the plugin alone.

| Current host | macOS / Linux command |
| --- | --- |
| Codex (desktop or terminal) | `sh scripts/install-specdeck --host codex` |
| Claude Code in the Desktop app | `sh scripts/install-specdeck --host claude-desktop` |
| Terminal Claude Code | `sh scripts/install-specdeck --host claude-cli` |

On Windows PowerShell use `& ".\scripts\install-specdeck.cmd" --host TARGET`
with the same target. Claude Desktop setup supports macOS, Windows, and Linux.
Choose `claude-desktop` for a local Code session in the Desktop app, including on
Linux; use `claude-cli` for terminal sessions. Do not infer the host from the
operating system alone or the executables found on PATH. Use the current session's
host unless the user names another. In Claude, inspect `CLAUDE_CODE_ENTRYPOINT`:
`claude-desktop` identifies Desktop; `cli` and `sdk-cli` identify terminal/headless
sessions. Ask only if the session context and this marker do not resolve the host.
For SSH or remote sessions, identify which computer should run SpecDeck first.
The host CLI must be available; if it is not on PATH, pass `--cli` with its absolute executable path (Codex can also supply
`CODEX_CLI_PATH`). No global Node or Python installation is required.

Wait for the installer to finish. Only `status: "installed"` confirms that all
installation steps passed; `restart_required: true` means the current
conversation has not yet loaded the new tools. Restart the host or start the
fresh session requested in the result, then use the registered SpecDeck tools.
On failure, resolve the reported cause and rerun the same command. If the host
blocks execution, request approval through its normal permission flow or give
the user the exact command to run themselves; do not disable security settings.

Existing reports and unrelated settings are preserved. The installer refuses
conflicting marketplace or unmanaged MCP registrations instead of replacing
them. When switching from a development installation, disable duplicate plugin
entries. Installation uses the version pushed to GitHub and does not depend on
keeping the initial clone. Do not create additional MCP connections outside the
host-specific installation workflow.

Both MCP and scientific commands use the packaged Node launcher. It reuses a
saved compatible Node selection or discovers Codex’s bundled Node / Node 22+ on
PATH; if none is available, it installs a pinned, checksum-verified private Node
runtime. Installed users do not run npm or install Python themselves.

## Updates and verification

Rerun the same installer command for the intended host to update an existing
GitHub installation or finish interrupted setup. After successful installation,
follow the returned restart instructions. An existing MCP connection retains its
previous plugin build; changing installed files does not update that connection.
In the fresh session, confirm the registered SpecDeck tools are available and
call `list_reports`. In a desktop host, open the library to check the viewer.

For Claude Code in Desktop, restart Claude and start a fresh local Code session.
Do not add a second terminal MCP connection to work around a session that has not
restarted. See [Claude integration](claude-integration.md#installation-and-updates)
for Desktop registration details and the separate terminal workflow.

For runtime failures, see [scientific runtime](science-runtime.md). For the
short installation prompt and example uses, return to the [README](../README.md#install).
