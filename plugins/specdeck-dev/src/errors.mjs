// Small model-facing diagnostics. Preserve the cause; never guess scientific repairs.
export function errorDetails(error) {
  const code = error.code ?? error.cause?.code ?? "operation_failed";
  const recovery = error.recovery ?? {
    ENOENT: "Check that the indicated path and required companion files exist on the MCP server's machine.",
    EACCES: "Check access to the indicated path. For output/state files, select a writable directory; request host permission if sandbox access is blocked.",
    EPERM: "Check access to the indicated path. For output/state files, select a writable directory; request host permission if sandbox access is blocked.",
    EROFS: "The destination is read-only. Select a writable output/state directory, separate from the original data.",
    EADDRINUSE: "The localhost port is occupied. Reopen with the open_report tool, which selects an available port automatically.",
    ECONNREFUSED: "Reopen the saved report with open_report and use its returned URL. Reuse the existing state_dir to retain accepted data and comments.",
    viewer_closing: "Wait for the viewer to finish closing, then reopen with open_report using the same state_dir.",
    viewer_startup_timeout: "Inspect the indicated server log for the startup cause before retrying.",
    viewer_exited: "Inspect the indicated server log for the startup cause before retrying.",
  }[code];
  const deniedListen = ["EACCES", "EPERM"].includes(code) && error.syscall === "listen";
  return {
    error: error.message ?? String(error),
    code,
    ...(error.molecule_id !== undefined ? { molecule_id: error.molecule_id } : {}),
    ...(error.atom_id !== undefined ? { atom_id: error.atom_id } : {}),
    ...(error.path ? { path: error.path } : {}),
    ...(error.log_path ? { log_path: error.log_path } : {}),
    ...(error.setup_command ? { setup_command: error.setup_command } : {}),
    ...(deniedListen
      ? { recovery: "The host denied binding a localhost port. Request local-server permission through the host before retrying." }
      : recovery ? { recovery } : {}),
  };
}
