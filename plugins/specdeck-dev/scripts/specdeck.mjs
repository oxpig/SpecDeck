#!/usr/bin/env node
import fs from "node:fs/promises";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { loadPackage, summary, hash, requireValue } from "../src/package.mjs";
import { startServer } from "../src/server.mjs";

import { scienceCommand } from "../src/science-runtime.mjs";

const HELP = `SpecDeck development viewer (Node 20+, no npm installation)
Usage: node /path/to/plugin/scripts/specdeck.mjs COMMAND [options]

  python [--] PYTHON_ARGUMENTS            Run the pinned scientific Python (auto-setup)
  runtime setup | doctor | repair        Prepare, check or rebuild the science runtime

  validate --package report.json          Check numerical/structural integrity
  inspect --package report.json          Print metadata without numerical arrays
  inspect --url URL                      Inspect the current live revision
  launch --package report.json [--state DIR] [--port 0]
                                         Start background local viewer; print URL
  serve --package report.json [--state DIR] [--port 0]
                                         Serve in foreground
  comments --url URL                     Read persisted human comments
  publish --url URL --package report.json [--revision HASH]
                                         Atomically replace report, preserve comments
  stop --url URL                         Stop that viewer
  example --out report.json              Write small, self-contained example

Viewer and runtime commands return JSON. python preserves Python output/exit status. --url is the complete session URL from launch.
The viewer accepts agent-prepared arrays, not arbitrary vendor binaries directly.
Read skills/view-spectral-data/references/contract.md for the array contract.
`;
const [command, ...args] = process.argv.slice(2),
  opts = {};
const output = (v) => console.log(JSON.stringify(v, null, 2));
const need = (k) => {
  requireValue(opts[k], `--${k} is required`);
  return opts[k];
};
async function request(route, body) {
  const url = new URL(need("url"));
  requireValue(
    url.protocol === "http:" &&
      ["127.0.0.1", "localhost"].includes(url.hostname),
    "Viewer URL must be local HTTP",
  );
  url.pathname = url.pathname.replace(/\/?$/, "/") + "api/" + route;
  const r = await fetch(url, {
    ...(body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : {}),
    signal: AbortSignal.timeout(60000),
  });
  const result = await r.json();
  requireValue(r.ok, result.error || r.statusText);
  return result;
}
async function main() {
  if (["python", "runtime"].includes(command)) return scienceCommand(command, args);
  for (let i = 0; i < args.length; i++) {
    requireValue(
      [
        "--package",
        "--state",
        "--port",
        "--url",
        "--out",
        "--revision",
      ].includes(args[i]) &&
        args[i + 1] &&
        !args[i + 1].startsWith("--"),
      `Expected a known --option and value; got ${args[i]}`,
    );
    opts[args[i].slice(2)] = args[++i];
  }
  if (!command || ["help", "--help", "-h"].includes(command)) {
    console.log(HELP);
  } else if (command === "example") {
    const doc = {
      format: "specdeck-viewer-v1",
      id: "example",
      title: "SpecDeck example",
      sources: [],
      datasets: [
        {
          id: "signal",
          kind: "trace",
          source_ids: [],
          axes: {
            x: { label: "Position", unit: null },
            y: { label: "Signal", unit: null },
          },
          data: { x: [0, 1, 2, 3, 4, 5], y: [0, 1, -0.8, 2, 0.3, 0] },
          processing: {
            description: "Synthetic example, not an experimental measurement",
          },
        },
      ],
      views: [
        {
          id: "spectrum",
          label: "My signed trace",
          kind: "line",
          series: [{ dataset_id: "signal" }],
        },
      ],
      annotations: [
        {
          id: "negative",
          text: "Synthetic negative signal",
          anchor: {
            dataset_id: "signal",
            kind: "point",
            coordinates: { x: [2] },
          },
        },
      ],
    };
    const out = path.resolve(need("out"));
    await fs.mkdir(path.dirname(out), { recursive: true });
    await fs.writeFile(out, JSON.stringify(doc, null, 2), { flag: "wx" });
    output({ package: out });
  } else if (command === "inspect" && opts.url) {
    output(await request("session"));
  } else if (["validate", "inspect"].includes(command)) {
    const pkg = await loadPackage(need("package"));
    output(
      command === "inspect"
        ? summary(pkg)
        : {
            valid: true,
            id: pkg.doc.id,
            views: pkg.doc.views.length,
            datasets: pkg.datasets.size,
            revision: pkg.revision,
          },
    );
  } else if (["launch", "serve"].includes(command)) {
    const filename = await fs.realpath(need("package"));
    const requested = await loadPackage(filename);
    const stateDir = path.resolve(
      opts.state ||
        path.join(os.tmpdir(), "specdeck2", hash(filename).slice(0, 16)),
    );
    if (command === "serve") {
      const { server, info } = await startServer({
        packagePath: filename,
        stateDir,
        port: Number(opts.port || 0),
      });
      output(info);
      if (process.send) process.send(info);
      for (const sig of ["SIGINT", "SIGTERM"])
        process.on(sig, () => server.close());
    } else {
      await fs.mkdir(stateDir, { recursive: true });
      let live;
      try {
        const info = JSON.parse(
          await fs.readFile(path.join(stateDir, "server.json"), "utf8"),
        );
        const r = await fetch(info.url + "api/session", {
          signal: AbortSignal.timeout(1000),
        });
        if (r.ok) live = { info, session: await r.json() };
      } catch {}
      if (live) {
        requireValue(
          live.session.id === requested.doc.id,
          "State directory belongs to a different report; choose another --state directory",
        );
        output({ ...live.info, revision: live.session.revision, reused: true });
        process.exit(0);
      }
      const log = await fs.open(path.join(stateDir, "server.log"), "a");
      const child = spawn(
        process.execPath,
        [
          fileURLToPath(import.meta.url),
          "serve",
          "--package",
          filename,
          "--state",
          stateDir,
          "--port",
          opts.port || "0",
        ],
        { detached: true, stdio: ["ignore", log.fd, log.fd, "ipc"] },
      );
      try {
        const info = await new Promise((resolve, reject) => {
          const timer = setTimeout(
            () =>
              reject(
                new Error(`Launch timed out; inspect ${stateDir}/server.log`),
              ),
            60000,
          );
          child.once("message", (v) => {
            clearTimeout(timer);
            resolve(v);
          });
          child.once("error", (e) => {
            clearTimeout(timer);
            reject(e);
          });
          child.once("exit", (code) => {
            clearTimeout(timer);
            reject(
              new Error(
                `Viewer exited ${code}; inspect ${stateDir}/server.log`,
              ),
            );
          });
        });
        child.disconnect();
        child.unref();
        output(info);
      } catch (error) {
        if (child.connected) child.disconnect();
        if (child.exitCode === null) child.kill();
        child.unref();
        throw error;
      } finally {
        await log.close();
      }
    }
  } else if (command === "comments") output(await request("comments"));
  else if (command === "stop") output(await request("stop", {}));
  else if (command === "publish") {
    const pkg = await loadPackage(need("package"));
    const current = await request("session");
    const doc = {
      ...pkg.doc,
      datasets: [...pkg.datasets.values()].map(
        ({ bounds, fingerprint, ...d }) => d,
      ),
    };
    output(
      await request("publish", {
        base_revision: opts.revision || current.revision,
        package: doc,
      }),
    );
  } else throw new Error(`Unknown command ${command}; use help`);
}

await main().catch((e) => {
  console.error(JSON.stringify({ error: e.message }));
  process.exitCode = 1;
});
