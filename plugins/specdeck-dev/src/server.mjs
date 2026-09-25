import http from "node:http";
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  loadPackage,
  summary,
  validateAnchor,
  requireValue,
} from "./package.mjs";

const web = fileURLToPath(new URL("../web/", import.meta.url));
export async function atomic(filename, value) {
  const tmp = filename + "." + crypto.randomUUID() + ".tmp";
  try {
    await fs.writeFile(tmp, JSON.stringify(value));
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
function checkComments(comments, pkg) {
  for (const c of comments) {
    validateAnchor(c.anchor, pkg.datasets);
    requireValue(
      pkg.datasets.get(c.anchor.dataset_id).fingerprint ===
        c.dataset_fingerprint,
      `Dataset ${c.anchor.dataset_id} changed beneath comment ${c.id}; preserve its data or use a new dataset ID and retain the referenced dataset`,
    );
  }
}
export async function startServer({ packagePath, stateDir, port = 0 }) {
  // A plugin update may remove the running version's cache directory.
  // Keep the small frontend bundle with this server's code for its lifetime.
  const assets = new Map(
    await Promise.all(
      Object.entries({
        "/": "index.html",
        "/app.mjs": "app.mjs",
        "/geometry.mjs": "geometry.mjs",
        "/data-loader.mjs": "data-loader.mjs",
        "/integration.mjs": "integration.mjs",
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
  await fs.mkdir(stateDir, { recursive: true });
  const lock = path.join(stateDir, "server.lock");
  let lockHandle;
  try {
    lockHandle = await fs.open(lock, "wx");
    await lockHandle.writeFile(String(process.pid));
  } catch (e) {
    if (e.code !== "EEXIST") throw e;
    const pid = Number(await fs.readFile(lock, "utf8"));
    let alive = true;
    try {
      process.kill(pid, 0);
    } catch (error) {
      if (error.code === "ESRCH") alive = false;
    }
    requireValue(
      !alive,
      "A viewer already owns this state directory; use its URL or another --state directory",
    );
    await fs.unlink(lock);
    return startServer({ packagePath, stateDir, port });
  }
  let pkg, comments;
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
  } catch (e) {
    await lockHandle.close();
    await fs.unlink(lock);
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
  const server = http.createServer(async (req, res) => {
    const json = (code, v) => {
      res.writeHead(code, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      });
      res.end(JSON.stringify(v));
    };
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
      if (req.method === "GET" && route === "/api/session")
        return json(200, { ...summary(pkg), comments });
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
          validateAnchor(b.anchor, pkg.datasets);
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
            dataset_fingerprint: pkg.datasets.get(b.anchor.dataset_id)
              .fingerprint,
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
      if (req.method === "POST" && route === "/api/publish") {
        const b = await body(req);
        return await serial(async () => {
          requireValue(
            b.base_revision === pkg.revision,
            "Revision conflict; inspect the current report before publishing",
          );
          const temp = path.join(stateDir, crypto.randomUUID() + ".json");
          await fs.writeFile(temp, JSON.stringify(b.package));
          try {
            const next = await loadPackage(temp);
            requireValue(
              next.doc.id === pkg.doc.id,
              "Publish must retain package id",
            );
            checkComments(comments, next);
            await fs.rename(temp, path.join(stateDir, "current.json"));
            pkg = next;
            json(200, summary(pkg));
          } finally {
            await fs.rm(temp, { force: true });
          }
        });
      }
      if (req.method === "POST" && route === "/api/stop") {
        json(200, { ok: true });
        setTimeout(() => server.close(), 20);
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
      if (!res.headersSent) json(400, { error: e.message });
      else res.end();
    }
  });
  try {
    await new Promise((resolve, reject) => {
      server.once("error", reject);
      server.listen(port, "127.0.0.1", resolve);
    });
  } catch (e) {
    await lockHandle.close();
    await fs.unlink(lock);
    throw e;
  }
  origin = `http://127.0.0.1:${server.address().port}`;
  const info = {
    url: origin + prefix + "/",
    pid: process.pid,
    state_dir: stateDir,
    package: packagePath,
    revision: pkg.revision,
  };
  const closed = new Promise((resolve, reject) => {
    server.once("close", () => {
      lockHandle
        .close()
        .then(() => fs.rm(lock, { force: true }))
        .then(resolve, reject);
    });
  });
  // Callers may await closed to know that the session lock has been released.
  void closed.catch(console.error);
  try {
    await atomic(path.join(stateDir, "server.json"), info);
  } catch (error) {
    server.closeAllConnections();
    server.close();
    await closed;
    throw error;
  }
  return { server, info, closed };
}
