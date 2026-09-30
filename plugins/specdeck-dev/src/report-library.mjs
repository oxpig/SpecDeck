// Durable report access does not require a browser or detached server. Each
// transaction holds a short cross-process lock; caches are checked against disk.
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import { applicationDataRoot } from "./paths.mjs";
import { acquireSessionLock } from "./session-lock.mjs";
import { readReportInput } from "./viewer-client.mjs";
import {
  loadPackage,
  materializedDocument,
  summary,
  hash,
  requireValue,
} from "./package.mjs";
import {
  atomic,
  readJSON,
  commentIdentity,
  checkComments,
  acceptReport,
} from "./report-state.mjs";
import { inspectPage } from "./report-operations.mjs";

export const MAX_ARRAY_CHUNK = 65536;
export class ReportLibrary {
  constructor(
    root = process.env.SPECDECK_LIBRARY_HOME ||
      path.join(applicationDataRoot(), "library"),
  ) {
    this.root = root;
    this.cache = new Map();
  }
  directory(id) {
    requireValue(/^[a-f0-9]{24}$/.test(id), "Invalid report_id");
    return path.join(this.root, id);
  }
  async locked(id, action) {
    const dir = this.directory(id),
      deadline = Date.now() + 15000;
    let release;
    while (!release) {
      try {
        release = await acquireSessionLock(dir);
      } catch (error) {
        if (error.code !== "viewer_state_locked" || Date.now() >= deadline)
          throw error;
        await new Promise((r) => setTimeout(r, 25));
      }
    }
    try {
      return await action(dir);
    } finally {
      await release();
    }
  }
  async open(input) {
    const requested = await readReportInput(input);
    const id = hash(requested.filename || requested.doc.id).slice(0, 24),
      dir = this.directory(id);
    await fs.mkdir(dir, { recursive: true, mode: 0o700 });
    return this.locked(id, async () => {
      const current = path.join(dir, "current.json");
      const saved = await readJSON(current, null);
      requireValue(
        !saved || saved.id === requested.doc.id,
        "Report identity conflict",
      );
      if (!saved) await atomic(current, materializedDocument(requested));
      const state = await this.load(id);
      const result = this.reference(id, state);
      await atomic(path.join(dir, "info.json"), result);
      return { ...result, reused: Boolean(saved) };
    });
  }
  reference(id, { pkg }) {
    return {
      report_id: id,
      id: pkg.doc.id,
      title: pkg.doc.title,
      revision: pkg.revision,
    };
  }
  async list({ offset = 0, limit = 50 } = {}) {
    requireValue(
      Number.isInteger(offset) &&
        offset >= 0 &&
        Number.isInteger(limit) &&
        limit > 0 &&
        limit <= 100,
      "Invalid pagination",
    );
    let names;
    try {
      names = await fs.readdir(this.root);
    } catch (e) {
      if (e.code === "ENOENT") return { reports: [], total: 0 };
      throw e;
    }
    const rows = [];
    for (const name of names.filter((n) => /^[a-f0-9]{24}$/.test(n)).sort()) {
      const info = await readJSON(
        path.join(this.directory(name), "info.json"),
        null,
      );
      if (info) rows.push({ ...info, report_id: name });
    }
    return { reports: rows.slice(offset, offset + limit), total: rows.length };
  }
  async load(id) {
    const dir = this.directory(id),
      filename = path.join(dir, "current.json");
    const stat = await fs.stat(filename);
    const stamp = `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
    let cached = this.cache.get(id);
    if (!cached || cached.stamp !== stamp) {
      cached = { stamp, pkg: await loadPackage(filename) };
      this.cache.delete(id);
      this.cache.set(id, cached);
      while (this.cache.size > 3)
        this.cache.delete(this.cache.keys().next().value);
    }
    const comments = await readJSON(path.join(dir, "comments.json"), []);
    checkComments(comments, cached.pkg);
    return { ...cached, comments };
  }
  async access(id, action) {
    return this.locked(id, async (dir) => action(await this.load(id), dir));
  }
  async inspect(id, query) {
    return this.access(id, (s) => inspectPage(s.pkg, query, s.comments.length));
  }
  async state(id, known) {
    return this.access(id, (s) => {
      const version = hash(JSON.stringify([s.pkg.revision, s.comments]));
      return version === known
        ? { unchanged: true, version }
        : { ...summary(s.pkg), comments: s.comments, report_id: id, version };
    });
  }
  async molecule(id, moleculeId, options = {}) {
    return this.access(id, async (s) => {
      requireValue(
        options.expected_revision === undefined ||
          options.expected_revision === s.pkg.revision,
        "Revision conflict; inspect the current molecule",
      );
      const molecule = s.pkg.molecules.get(moleculeId);
      if (!molecule)
        throw Object.assign(new Error(`Unknown molecule: ${moleculeId}`), {
          code: "unknown_molecule",
          molecule_id: moleculeId,
          recovery:
            "Use an existing molecule ID from inspect_report with section molecules.",
        });
      const { svg, width, height, ...record } = molecule;
      const result = { revision: s.pkg.revision, molecule: record };
      if (options.export_path !== undefined) {
        requireValue(
          path.isAbsolute(options.export_path),
          "export_path must be absolute",
        );
        await fs.writeFile(options.export_path, JSON.stringify(result), {
          flag: "wx",
          mode: 0o600,
        });
        return {
          revision: s.pkg.revision,
          export_path: options.export_path,
          molecule_id: moleculeId,
          atom_count: record.atoms.length,
          fingerprint: record.fingerprint,
        };
      }
      return result;
    });
  }
  async comments(id) {
    return this.access(id, (s) => s.comments);
  }
  async mutate(id, body, edit = true) {
    return this.access(id, async (s, dir) => {
      const { document, accepted, receipt } = await acceptReport(
        s.pkg,
        s.comments,
        body,
        dir,
        edit,
      );
      await atomic(path.join(dir, "current.json"), document);
      this.cache.delete(id);
      await atomic(
        path.join(dir, "info.json"),
        this.reference(id, { pkg: accepted }),
      );
      return receipt;
    });
  }
  async comment(id, { action, comment_id, revision, anchor, text }) {
    return this.access(id, async (s, dir) => {
      requireValue(
        revision === s.pkg.revision,
        "Report changed; refresh before saving comment",
      );
      const old = s.comments.find((c) => c.id === comment_id);
      requireValue(action === "create" || old, "Unknown comment");
      requireValue(
        ["create", "update", "delete"].includes(action),
        "Invalid comment action",
      );
      if (action !== "delete")
        requireValue(
          typeof text === "string" && text.trim() && text.length <= 20000,
          "Comment text must contain 1–20000 characters",
        );
      const value =
        action === "delete"
          ? null
          : action === "create"
            ? {
                id: crypto.randomUUID(),
                source: "human",
                anchor,
                text: text.trim(),
                created_at: new Date().toISOString(),
                ...commentIdentity(anchor, s.pkg),
              }
            : {
                ...old,
                text: text.trim(),
                updated_at: new Date().toISOString(),
              };
      const next =
        action === "create"
          ? [...s.comments, value]
          : action === "delete"
            ? s.comments.filter((c) => c.id !== comment_id)
            : s.comments.map((c) => (c.id === comment_id ? value : c));
      await atomic(path.join(dir, "comments.json"), next);
      return { ok: true, comment: value };
    });
  }
  async array(id, datasetId, axis, revision, offset, count) {
    requireValue(
      Number.isSafeInteger(offset) &&
        offset >= 0 &&
        Number.isSafeInteger(count) &&
        count > 0 &&
        count <= MAX_ARRAY_CHUNK,
      "Invalid array chunk",
    );
    return this.access(id, (s) => {
      requireValue(
        revision === s.pkg.revision,
        "Report changed while loading data; refresh the view",
      );
      requireValue(["x", "y", "z"].includes(axis), "Unknown array axis");
      const values = s.pkg.datasets.get(datasetId)?.data[axis];
      requireValue(values && offset < values.length, "Unknown array or offset");
      const length = Math.min(count, values.length - offset),
        bytes = Buffer.allocUnsafe(length * 8);
      for (let i = 0; i < length; i++)
        bytes.writeDoubleLE(
          values[offset + i] === null ? NaN : values[offset + i],
          i * 8,
        );
      return bytes;
    });
  }
  // Drafts belong to one panel and never enter model context. Explicit recovery
  // lists abandoned drafts rather than silently claiming another open panel's text.
  async draft(id, client, value, recovery) {
    requireValue(/^[a-f0-9-]{36}$/.test(client), "Invalid draft ID");
    return this.access(id, async (s, dir) => {
      const filename = path.join(dir, "drafts.json"),
        drafts = await readJSON(filename, {});
      if (recovery) {
        const old = drafts[recovery.id];
        requireValue(
          old && !old.recovered_to && old.updated_at === recovery.updated_at,
          "Draft changed or was recovered elsewhere; refresh the draft list",
        );
        requireValue(old.id !== client, "Draft already belongs to this panel");
        let anchor = old.anchor;
        try {
          if (
            anchor &&
            JSON.stringify(commentIdentity(anchor, s.pkg)) !==
              JSON.stringify(old.identity)
          )
            anchor = null;
        } catch {
          anchor = null;
        }
        const restored = {
          text: old.text,
          view_id: old.view_id,
          anchor,
          editing:
            anchor && s.comments.some((c) => c.id === old.editing)
              ? old.editing
              : null,
        };
        const next = {
          ...drafts,
          [old.id]: { id: old.id, recovered_to: client },
          [client]: {
            ...restored,
            id: client,
            sequence: 0,
            identity: anchor ? commentIdentity(anchor, s.pkg) : null,
            updated_at: new Date().toISOString(),
          },
        };
        await atomic(filename, next);
        return restored;
      }
      if (value === undefined)
        return Object.values(drafts)
          .filter((d) => !d.recovered_to)
          .map((d) => {
            let anchor = d.anchor;
            try {
              if (
                anchor &&
                JSON.stringify(commentIdentity(anchor, s.pkg)) !==
                  JSON.stringify(d.identity)
              )
                anchor = null;
            } catch {
              anchor = null;
            }
            return {
              id: d.id,
              text: d.text,
              view_id: d.view_id,
              updated_at: d.updated_at,
              anchor,
              editing:
                anchor && s.comments.some((c) => c.id === d.editing)
                  ? d.editing
                  : null,
            };
          });
      requireValue(
        !drafts[client]?.recovered_to,
        "This draft was recovered in another panel; start a new comment",
      );
      requireValue(
        Number.isSafeInteger(value.sequence) && value.sequence > 0,
        "Invalid draft sequence",
      );
      if ((drafts[client]?.sequence || 0) >= value.sequence)
        return { ok: true };
      if (value.draft === null) delete drafts[client];
      else {
        const d = value.draft;
        requireValue(
          typeof d.text === "string" &&
            d.text.length <= 20000 &&
            typeof d.view_id === "string",
          "Invalid draft",
        );
        let anchor = d.anchor,
          identity = null;
        try {
          identity = anchor ? commentIdentity(anchor, s.pkg) : null;
        } catch {
          anchor = null;
        }
        drafts[client] = {
          ...d,
          anchor,
          id: client,
          sequence: value.sequence,
          identity,
          updated_at: new Date().toISOString(),
        };
      }
      await atomic(filename, drafts);
      return { ok: true };
    });
  }
}
