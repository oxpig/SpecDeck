import fs from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  runtimeHome,
  scienceEnvironment,
} from "./science-runtime.mjs";
import { readyRuntime } from "./ready-runtime.mjs";
import { loadDocument } from "./package.mjs";

function readBruker(runtime, input) {
  return new Promise((resolve, reject) => {
    const child = spawn(
      runtime.python,
      ["-I", fileURLToPath(new URL("./readers/prepare.py", import.meta.url))],
      {
        env: scienceEnvironment(runtimeHome()),
        windowsHide: true,
        stdio: ["pipe", "pipe", "pipe"],
      },
    );
    let stdout = "",
      stderr = "";
    const timer = setTimeout(() => child.kill(), 120000);
    child.stdin.on("error", () => {});
    child.stdout.on("data", (c) => {
      stdout += c;
    });
    child.stderr.on("data", (c) => {
      stderr = (stderr + c).slice(-4000);
    });
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0)
        return reject(new Error(stderr || "Reader stopped or timed out"));
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error("Invalid reader response: " + stderr));
      }
    });
    child.stdin.end(JSON.stringify(input));
  });
}

export async function prepareSpectra(
  { sources, title = "Spectra", output_dir },
  { reader = readBruker, runtime = readyRuntime } = {},
) {
  const parent =
    output_dir ?? path.join(path.dirname(runtimeHome()), "prepared");
  if (!path.isAbsolute(parent)) throw new Error("output_dir must be absolute");
  await fs.mkdir(parent, { recursive: true });
  const directory = await fs.realpath(
    await fs.mkdtemp(path.join(parent, "spectra-")),
  );
  const report = {
    format: "specdeck-viewer-v1",
    id: "prepared-" + randomUUID(),
    title,
    sources: [],
    datasets: [],
    views: [],
  };
  const results = [];
  let runtimePromise;
  try {
    for (const [index, source] of sources.entries()) {
      const outcome = { index, path: source.path, format: source.format };
      const item = path.join(directory, "source-" + (index + 1));
      try {
        if (source.format !== "bruker-pdata") {
          results.push({
            ...outcome,
            status: "unsupported",
            code: "unsupported_format",
            message:
              "Native support: bruker-pdata (processed 1D/2D real). Prepare other formats externally and use open_report or add_datasets.",
          });
          continue;
        }
        if (!path.isAbsolute(source.path))
          throw new Error("Source path must be absolute");
        let scientificRuntime;
        {
          try {
            runtimePromise ??= Promise.resolve().then(runtime);
            scientificRuntime = await runtimePromise;
          } catch (e) {
            results.push({
              ...outcome,
              status: "failed",
              code: "runtime_unavailable",
              message: e.message,
              ...(e.recovery ? { recovery: e.recovery } : {}),
              ...(e.setup_command ? { setup_command: e.setup_command } : {}),
            });
            continue;
          }
        }
        await fs.mkdir(item);
        const result = await reader(scientificRuntime, {
          path: source.path,
          output_dir: item,
        });
        if (!result.ok) {
          results.push({
            ...outcome,
            status: result.code.startsWith("unsupported")
              ? "unsupported"
              : "failed",
            code: result.code,
            message: result.message,
          });
          await fs.rm(item, { recursive: true, force: true });
          continue;
        }
        const d = result.decoded,
          id = report.id + "-" + (index + 1),
          label = source.label ?? d.label;
        const origin = {
          id: id + "-source",
          path: source.path,
          format: source.format,
          files: d.files,
        };
        const dataset = {
          id,
          kind: d.kind,
          source_ids: [origin.id],
          axes: d.axes,
          data: d.data,
          processing: d.processing,
        };
        const view = {
          id: id + "-view",
          label,
          kind: d.kind === "grid" ? "contour" : "line",
          series: [{ dataset_id: id }],
        };
        await loadDocument(
          { ...report, sources: [origin], datasets: [dataset], views: [view] },
          { base: directory },
        );
        report.sources.push(origin);
        report.datasets.push(dataset);
        report.views.push(view);
        results.push({
          ...outcome,
          status: "loaded",
          dataset_id: id,
          view_id: view.id,
          label,
          ...d.summary,
          warnings: d.warnings,
        });
      } catch (e) {
        await fs.rm(item, { recursive: true, force: true });
        results.push({
          ...outcome,
          status: "failed",
          code: "preparation_failed",
          message: e.message,
        });
      }
    }
    if (!report.datasets.length) {
      await fs.rm(directory, { recursive: true, force: true });
      return { status: "failed", package_path: null, results };
    }
    await loadDocument(report, { base: directory });
    const packagePath = path.join(directory, "report.json");
    await fs.writeFile(packagePath, JSON.stringify(report), {
      flag: "wx",
      mode: 0o600,
    });
    return {
      status: report.datasets.length === sources.length ? "ready" : "partial",
      package_path: packagePath,
      results,
    };
  } catch (e) {
    await fs.rm(directory, { recursive: true, force: true });
    throw e;
  }
}
