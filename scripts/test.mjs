import fs from "node:fs/promises";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../", import.meta.url));
const files = (await fs.readdir(new URL("../tests/", import.meta.url)))
  .filter((name) => name.endsWith(".test.mjs") || name === "molecules.integration.mjs")
  .sort().map((name) => "tests/" + name);
// Explicit filenames work on Node 20 and shells that do not expand globs.
const child = spawn(process.execPath, ["--test", ...files], { cwd: root, stdio: "inherit" });
child.once("error", (error) => { console.error(error); process.exitCode = 1; });
child.once("exit", (code) => { process.exitCode = code ?? 1; });
