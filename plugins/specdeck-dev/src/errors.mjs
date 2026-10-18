import { ZodError } from "zod";

function compactLeaves(issues) {
  const fields = new Map();
  for (const {path, ...issue} of issues) {
    const key = JSON.stringify(path);
    if (!fields.has(key)) fields.set(key, {path, issues: []});
    fields.get(key).issues.push(issue);
  }
  const groups = new Map();
  for (const {path, issues} of fields.values()) {
    // Compare complete constraints, not just message text.
    let key;
    try { key = JSON.stringify(issues); } catch { return; }
    if (!groups.has(key)) groups.set(key, {paths: [], issues});
    const location = validationPath(path);
    groups.get(key).paths.push(location);
  }
  return [...groups.values()].map(({paths, issues}) =>
    paths.join(", ") + ": " + [...new Set(issues.map(issue => issue.message))].join("; ")
  ).join("\n");
}


function validationPath(path) {
  return path.map((part, index) =>
    typeof part === "string" && /^[A-Za-z_$][\w$]*$/.test(part)
      ? (index ? "." : "") + part : "[" + JSON.stringify(part) + "]"
  ).join("") || "(root)";
}

function formatIssues(issues, prefix = []) {
  const parts = [], leaves = [];
  const flush = () => {
    if (leaves.length) parts.push(compactLeaves(leaves) ?? new ZodError(leaves).message);
    leaves.length = 0;
  };
  for (const issue of issues) {
    const path = [...prefix, ...issue.path];
    const simplePath = path.every(part => typeof part === "string" || typeof part === "number");
    if (simplePath && ["too_small", "too_big", "invalid_type", "invalid_value", "custom"].includes(issue.code) && !issue.params) {
      leaves.push({...issue, path});
      continue;
    }
    flush();
    // Expand ordinary union failures only. Preserve discriminator, XOR and
    // unfamiliar diagnostics rather than inventing or dropping their meaning.
    const union = issue.code === "invalid_union" && simplePath &&
      issue.inclusive !== false && Array.isArray(issue.errors) && issue.errors.length > 0 &&
      issue.errors.every(branch => Array.isArray(branch) && branch.length > 0) &&
      Object.keys(issue).every(key => ["code", "path", "message", "errors", "inclusive"].includes(key));
    if (union) {
      const branches = issue.errors.map((branch, index) =>
        "  Alternative " + (index + 1) + ":\n" +
        formatIssues(branch, path).split("\n").map(line => "    " + line).join("\n")
      );
      parts.push(validationPath(path) + ": " + issue.message + "\n" + branches.join("\n"));
    } else parts.push(new ZodError([{...issue, path}]).message);
  }
  flush();
  return parts.join("\n");
}

function validationMessage(error) {
  if (error instanceof ZodError && error.issues.length) return formatIssues(error.issues);
}

// Small model-facing diagnostics. Preserve the cause; never guess scientific repairs.
export function errorDetails(error) {
  const code = error.code ?? error.cause?.code ?? "operation_failed";
  const recovery = error.recovery ?? {
    ENOENT: "Check that the indicated path and required companion files exist on the MCP server's machine.",
    EACCES: "Check access to the indicated path. For output/state files, select a writable directory; request host permission if sandbox access is blocked.",
    EPERM: "Check access to the indicated path. For output/state files, select a writable directory; request host permission if sandbox access is blocked.",
    EROFS: "The destination is read-only. Select a writable output/state directory, separate from the original data.",
    EADDRINUSE: "The localhost port is occupied. Reopen with the open_report tool, which selects an available port automatically.",
    ECONNREFUSED: "Reopen the saved report with open_report and use its returned URL. Reuse the existing state_dir to retain accepted data.",
    viewer_closing: "Wait for the viewer to finish closing, then reopen with open_report using the same state_dir.",
    viewer_startup_timeout: "Inspect the indicated server log for the startup cause before retrying.",
    viewer_exited: "Inspect the indicated server log for the startup cause before retrying.",
  }[code];
  const deniedListen = ["EACCES", "EPERM"].includes(code) && error.syscall === "listen";
  return {
    error: validationMessage(error) ?? error.message ?? String(error),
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
