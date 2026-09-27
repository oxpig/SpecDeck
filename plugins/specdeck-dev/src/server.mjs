import { createViewerLifecycle } from "./viewer-lifecycle.mjs";
import { createCommentDrafts } from "./comment-drafts.mjs";
import { errorDetails } from "./errors.mjs";
import { acquireSessionLock } from "./session-lock.mjs";
import { checkMoleculeIdentity, validateTargets } from "./molecules.mjs";
import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  loadPackage,
  loadDocument,
  materializedDocument,
  summary,
  validateAnchor,
  requireValue,
} from "./package.mjs";

import { applyEdits, inspectPage, mutationReceipt } from "./report-operations.mjs";

const web = fileURLToPath(new URL("../web/", import.meta.url));
export async function atomic(filename, value) {
  const tmp = filename + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(tmp, JSON.stringify(value), { flag: "wx", mode: 0o600 });
    await fs.rename(tmp, filename);
  } finally {
    await fs.rm(tmp, { force: true });
  }
}
export async function readJSON(filename, fallback) {
  try {
    return JSON.parse(await fs.readFile(filename, "utf8"));
  } catch (e) {
    if (e.code === "ENOENT") return fallback;
    throw e;
  }
}
function commentIdentity(anchor, pkg) {
  if (anchor?.kind === "molecule") {
    requireValue(
      anchor.dataset_id === undefined && anchor.coordinates === undefined,
      "Molecule comments use molecule_id and optional atom_ids",
    );
    validateTargets([anchor], pkg.molecules);
    return {
      molecule_fingerprint: pkg.molecules.get(anchor.molecule_id).fingerprint,
    };
  }
  validateAnchor(anchor, pkg.datasets);
  return {
    dataset_fingerprint: pkg.datasets.get(anchor.dataset_id).fingerprint,
  };
}
function checkComments(comments, pkg) {
  for (const c of comments) {
    const identity = commentIdentity(c.anchor, pkg);
    for (const [key, value] of Object.entries(identity)) {
      requireValue(
        c[key] === value,
        "Referenced structure or dataset changed beneath comment " +
          c.id +
          "; preserve the referenced content and ID",
      );
    }
  }
}
export async function startServer({ packagePath, stateDir, port = 0, lifecycleOptions = {} }) {
  // A plugin update may remove the running version's cache directory.
  // Keep the small frontend bundle with this server's code for its lifetime.
  const assets = new Map(
    await Promise.all(
      Object.entries({
        "/": "index.html",
        "/app.mjs": "app.mjs",
        "/viewer-session.mjs": "viewer-session.mjs",
        "/geometry.mjs": "geometry.mjs",
        "/data-loader.mjs": "data-loader.mjs",
        "/integration.mjs": "integration.mjs",
        "/molecules.mjs": "molecules.mjs",
        "/molecule-stage.mjs": "molecule-stage.mjs",
        "/paged-panel.mjs": "paged-panel.mjs",
        "/molecules.css": "molecules.css",
        "/styles.css": "styles.css",
        "/viewer.css": "viewer.css",
      }).map(async ([route, filename]) => [
        route,
        {
          content: await fs.readFile(path.join(web, filename)),
          type: filename.endsWith(".html")
            ? "text/html; charset=utf-8"
            : filename.endsWith(".css")
              ? "text/css; charset=utf-8"
              : "text/javascript; charset=utf-8",
        },
      ]),
    ),
  );
  await fs.mkdir(stateDir, { recursive: true, mode: 0o700 });
  const releaseLock = await acquireSessionLock(stateDir);
  let pkg, comments, draftRecords;
  try {
    const saved = await readJSON(path.join(stateDir, "current.json"), null);
    if (saved) {
      const requested = JSON.parse(await fs.readFile(packagePath, "utf8"));
      requireValue(
        requested.id === saved.id,
        "State directory belongs to a different report; choose another --state directory",
      );
    }
    pkg = await loadPackage(
      saved ? path.join(stateDir, "current.json") : packagePath,
    );
    comments = await readJSON(path.join(stateDir, "comments.json"), []);
    checkComments(comments, pkg);
    draftRecords = await readJSON(path.join(stateDir, "drafts.json"), {});
  } catch (e) {
    await releaseLock();
    throw e;
  }
  const token = crypto.randomBytes(24).toString("hex"),
    prefix = `/${token}`;
  let queue = Promise.resolve();
  const serial = (fn) => {
    const next = queue.then(fn);
    queue = next.catch(() => {});
    return next;
  };
  let origin;
  async function body(req) {
    let bytes = 0,
      parts = [];
    for await (const part of req) {
      bytes += part.length;
      requireValue(bytes < 256 * 1024 * 1024, "Request exceeds 256 MB");
      parts.push(part);
    }
    return JSON.parse(Buffer.concat(parts).toString() || "{}");
  }
  const lifecycle = createViewerLifecycle({ ...lifecycleOptions, stop: () => server.close() });
  const drafts = createCommentDrafts({
    records: draftRecords,
    persist: (value) => atomic(path.join(stateDir, "drafts.json"), value),
    connected: (id) => lifecycle.hasClient(id),
    identity: (anchor) => commentIdentity(anchor, pkg),
    validEdit: (id) => comments.some(c => c.id === id),
  });
  const server = http.createServer(async (req, res) => {
    res.setHeader("Referrer-Policy", "no-referrer");
    res.once("finish", () => {
      // A presence stream can finish just after server.close() scans idle sockets.
      if (lifecycle.stopping) setImmediate(() => server.closeIdleConnections());
    });
    const json = (code, v) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(v));
    };
    let finish;
    try {
      requireValue(req.headers.host === new URL(origin).host, "Invalid host");
      requireValue(
        !req.headers.origin || req.headers.origin === origin,
        "Cross-origin requests are not allowed",
      );
      const url = new URL(req.url, origin);
      if (!url.pathname.startsWith(prefix + "/"))
        return json(404, { error: "Unknown session" });
      const route = url.pathname.slice(prefix.length);
      if (lifecycle.stopping) return json(503, { error: "Viewer is closing; reopen the saved report", code: "viewer_closing" });
      finish = lifecycle.begin();
      if (req.method === "GET" && route === "/api/presence") {
        const client = url.searchParams.get("client");
        requireValue(/^[a-f0-9-]{36}$/.test(client ?? ""), "Invalid viewer client ID");
        lifecycle.attach(client, res);
        return;
      }
      if (["GET", "POST"].includes(req.method) && route === "/api/draft") {
        const client = url.searchParams.get("client");
        requireValue(lifecycle.knowsClient(client), "Draft access requires an attached viewer");
        if (req.method === "GET") return await serial(() => json(200, drafts.read(client)));
        const value = await body(req);
        return await serial(async () => json(200, await drafts.write(client, value)));
      }
      if (req.method === "GET" && route === "/api/session")
        return json(200, { ...summary(pkg), comments });
      if (req.method === "GET" && route === "/api/inspect") {
        const query = url.searchParams;
        requireValue([...query.keys()].every((key) =>
          ["section", "ids", "offset", "limit", "expected_revision"].includes(key)), "Unknown inspection option");
        return json(200, inspectPage(pkg, {
          section: query.get("section") ?? undefined,
          ids: query.has("ids") ? query.getAll("ids") : undefined,
          offset: query.has("offset") ? Number(query.get("offset")) : undefined,
          limit: query.has("limit") ? Number(query.get("limit")) : undefined,
          expected_revision: query.get("expected_revision") ?? undefined,
        }, comments.length));
      }
      if (req.method === "GET" && route.startsWith("/api/molecules/")) {
        const molecule = pkg.molecules.get(decodeURIComponent(route.slice(15)));
        requireValue(molecule, "Unknown molecule");
        const { svg, width, height, ...record } = molecule;
        return json(200, { revision: pkg.revision, molecule: record });
      }
      if (req.method === "GET" && route === "/api/comments")
        return json(200, comments);
      if (req.method === "GET" && route.startsWith("/api/arrays/")) {
        const requestedRevision = url.searchParams.get("revision");
        requireValue(
          !requestedRevision || requestedRevision === pkg.revision,
          "Report changed while loading data; refresh the view",
        );
        const [id, key] = route.slice(12).split("/").map(decodeURIComponent);
        const values = pkg.datasets.get(id)?.data[key];
        requireValue(values, "Unknown dataset array");
        const bytes = Buffer.allocUnsafe(values.length * 8);
        for (let i = 0; i < values.length; i++)
          bytes.writeDoubleLE(values[i] === null ? NaN : values[i], i * 8);
        res.writeHead(200, {
          "Content-Type": "application/octet-stream",
          "Content-Length": bytes.length,
          "Cache-Control": "no-store",
        });
        res.end(bytes);
        return;
      }
      if (req.method === "GET" && route.startsWith("/api/datasets/")) {
        const d = pkg.datasets.get(decodeURIComponent(route.slice(14)));
        if (!d) return json(404, { error: "Unknown dataset" });
        return json(200, d);
      }
      if (req.method === "POST" && route === "/api/comments") {
        const b = await body(req);
        return await serial(async () => {
          requireValue(
            b.revision === pkg.revision,
            "Report changed; refresh before saving comment",
          );
          const identity = commentIdentity(b.anchor, pkg);
          requireValue(
            typeof b.text === "string" &&
              b.text.trim() &&
              b.text.length <= 20000,
            "Comment text must contain 1–20000 characters",
          );
          const c = {
            id: crypto.randomUUID(),
            source: "human",
            anchor: b.anchor,
            text: b.text.trim(),
            created_at: new Date().toISOString(),
            ...identity,
          };
          await atomic(path.join(stateDir, "comments.json"), [...comments, c]);
          comments = [...comments, c];
          json(201, c);
        });
      }
      if (
        ["PATCH", "DELETE"].includes(req.method) &&
        route.startsWith("/api/comments/")
      ) {
        const b = await body(req);
        return await serial(async () => {
          const id = route.slice(14),
            old = comments.find((c) => c.id === id);
          requireValue(old, "Unknown comment");
          if (req.method === "PATCH")
            requireValue(
              typeof b.text === "string" &&
                b.text.trim() &&
                b.text.length <= 20000,
              "Comment text must contain 1–20000 characters",
            );
          const next =
            req.method === "DELETE"
              ? comments.filter((c) => c.id !== id)
              : comments.map((c) =>
                  c.id === id
                    ? {
                        ...c,
                        text: b.text.trim(),
                        updated_at: new Date().toISOString(),
                      }
                    : c,
                );
          await atomic(path.join(stateDir, "comments.json"), next);
          comments = next;
          json(200, { ok: true });
        });
      }
      if (
        req.method === "POST" &&
        ["/api/publish", "/api/edit"].includes(route)
      ) {
        const b = await body(req);
        return await serial(async () => {
          requireValue(
            b.base_revision === pkg.revision,
            "Revision conflict; inspect the current report before publishing",
          );
          const doc =
            route === "/api/edit" ? applyEdits(pkg, b.edit) : b.package;
          const next = await loadDocument(doc, { base: stateDir });
          requireValue(
            next.doc.id === pkg.doc.id,
            "Publish must retain package id",
          );
          checkComments(comments, next);
          checkMoleculeIdentity(pkg, next);
          // Freeze all arrays on acceptance, including the first report. Source files can move later.
          const materialized = materializedDocument(next);
          const accepted = await loadDocument(materialized, { base: stateDir });
          const receipt = mutationReceipt(pkg, accepted, route === "/api/edit" ? b.edit : undefined);
          await atomic(path.join(stateDir, "current.json"), materialized);
          pkg = accepted;
          json(200, receipt);
        });
      }
      if (req.method === "POST" && route === "/api/stop") {
        json(200, { ok: true });
        lifecycle.shutdown();
        return;
      }
      if (req.method === "GET") {
        const asset = assets.get(route);
        if (asset) {
          res.writeHead(200, {
            "Content-Type": asset.type,
            "Cache-Control": "no-cache",
            "X-Content-Type-Options": "nosniff",
            "Content-Security-Policy":
              "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; script-src 'self'; connect-src 'self'; frame-ancestors 'none'",
          });
          res.end(asset.content);
          return;
        }
      }
      json(404, { error: "Unknown route" });
    } catch (e) {
      if (!res.headersSent) json(400, errorDetails(e));
      else res.end();
    } finally {
      finish?.();
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  } catch (e) {
    await releaseLock();
    throw e;
  }
  origin = `http://127.0.0.1:${server.address().port}`;
  const info = {
    url: origin + prefix + "/",
    pid: process.pid,
    state_dir: stateDir,
    package: path.join(stateDir, "current.json"),
    revision: pkg.revision,
  };
  const closed = new Promise((resolve, reject) => {
    server.once("close", () => {
      lifecycle.dispose();
      releaseLock().then(resolve, reject);
    });
  });
  // Callers may await closed to know that the session lock has been released.
  void closed.catch(console.error);
  let createdSnapshot = false;
  try {
    if (!(await readJSON(path.join(stateDir, "current.json"), null))) {
      const snapshot = materializedDocument(pkg);
      pkg = await loadDocument(snapshot, { base: stateDir });
      info.revision = pkg.revision;
      await atomic(path.join(stateDir, "current.json"), snapshot);
      createdSnapshot = true;
    }
    await atomic(path.join(stateDir, "server.json"), info);
  } catch (error) {
    if (createdSnapshot)
      await fs.rm(path.join(stateDir, "current.json"), { force: true });
    server.closeAllConnections();
    server.close();
    await closed;
    throw error;
  }
  lifecycle.start();
  return { server, info, closed, shutdown: () => lifecycle.shutdown() };
}
