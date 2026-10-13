// Durable report access does not require a browser or detached server. Each
// transaction holds a short cross-process lock; caches are checked against disk.
import fs from "node:fs/promises";
import path from "node:path";
import crypto from "node:crypto";
import {fork} from "node:child_process";
import {thumbnailSpec} from "./report-thumbnail.mjs";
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
// Bump the catalogue stamp when its derived metadata contract changes.
const fileStamp = stat => `2:${stat.ino}:${stat.mtimeMs}:${stat.size}`;
const searchText = text => text.normalize("NFKC").toLocaleLowerCase();
export class ReportLibrary {
  constructor(
    root = process.env.SPECDECK_LIBRARY_HOME ||
      path.join(applicationDataRoot(), "library"),
  ) {
    this.root = root;
    this.cache = new Map();
    this.catalogue = new Map();
    this.thumbnailJobs = new Map();
    this.thumbnailQueue = Promise.resolve();
  }
  directory(id) {
    requireValue(/^[a-f0-9]{24}$/.test(id), "Invalid report_id");
    return path.join(this.root, id);
  }
  async locked(id, action) {
    const dir = this.directory(id);
    try {
      return await this.lockDirectory(dir, action);
    } catch (error) {
      if (error.code === "ENOENT") {
        // Missing files inside an existing report retain their original errors.
        try { await fs.stat(dir); }
        catch (directoryError) {
          if (directoryError.code === "ENOENT")
            throw Object.assign(new Error(`Report not found: ${id}`, {cause: error}), {
              code: "report_not_found",
              recovery: "Use list_reports to find an existing report.",
            });
        }
      }
      throw error;
    }
  }
  async lockDirectory(dir, action) {
    const deadline = Date.now() + 15000;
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
  async list({ offset = 0, limit = 50, query = "", sort = "updated", folder = "all" } = {}) {
    requireValue(
      Number.isInteger(offset) &&
        offset >= 0 &&
        Number.isInteger(limit) &&
        limit > 0 &&
        limit <= 100,
      "Invalid pagination",
    );
    requireValue(typeof query === "string" && query.length <= 256, "Invalid search query");
    requireValue(["updated", "oldest", "title"].includes(sort), "Invalid sort order");
    const organization = await this.organization();
    requireValue(["all", "unfiled", "trash"].includes(folder) || Object.hasOwn(organization.folders, folder), "Unknown folder");
    let names;
    try {
      names = await fs.readdir(this.root);
    } catch (e) {
      if (e.code !== "ENOENT") throw e;
      names = [];
    }
    const rows = [];
    const ids = names.filter(n => /^[a-f0-9]{24}$/.test(n));
    for (const id of this.catalogue.keys()) if (!ids.includes(id)) this.catalogue.delete(id);
    for (const id of ids) {
      const row = await this.locked(id, async dir => {
        const info = await readJSON(path.join(dir, "info.json"), null);
        if (!info) return null;
        const filename = path.join(dir, "current.json");
        const stat = await fs.stat(filename);
        const stamp = fileStamp(stat);
        const cached = this.catalogue.get(id) ?? await readJSON(path.join(dir, "catalogue.json"), null);
        if (cached?.stamp === stamp) {
          this.rememberSummary(id, cached);
          return cached.row;
        }
        // Index older or externally changed reports once. Subsequent browsing
        // uses the small saved summary, without parsing spectral arrays.
        return this.saveSummary(id, info, await readJSON(filename), stat);
      });
      if (row) rows.push({...row, folder_id: organization.reports[id]?.folder_id ?? null, deleted_at: organization.reports[id]?.deleted_at ?? null});
    }
    rows.sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title, undefined, {numeric:true, sensitivity:"base"})
      : sort === "oldest" ? a.updated_at.localeCompare(b.updated_at) : b.updated_at.localeCompare(a.updated_at)) || a.report_id.localeCompare(b.report_id));
    const active = rows.filter(row => !row.deleted_at);
    const statistics = active.reduce((sum, row) => {
      for (const key of ["datasets", "observations", "molecules"]) sum[key] += row.counts[key];
      return sum;
    }, {reports: active.length, datasets: 0, observations: 0, molecules: 0});
    const search = searchText(query.trim());
    const matches = rows.filter(row => (folder === "trash" ? Boolean(row.deleted_at) : !row.deleted_at &&
      (folder === "all" || (folder === "unfiled" ? !row.folder_id : row.folder_id === folder))) &&
      (!search || row.search_text.includes(search)));
    const folders = Object.entries(organization.folders).map(([id, name]) => ({id, name,
      count: active.filter(row => row.folder_id === id).length})).sort((a,b) => a.name.localeCompare(b.name));
    return {reports: matches.slice(offset, offset + limit).map(({search_text, ...row}) => row), total: matches.length, statistics, folders, trash_count: rows.length - active.length};
  }
  rememberSummary(id, value) {
    this.catalogue.set(id, value);
    if (this.catalogue.size > 256) this.catalogue.delete(this.catalogue.keys().next().value);
  }
  async saveSummary(id, info, doc, stat) {
    const dir = this.directory(id);
    stat ??= await fs.stat(path.join(dir, "current.json"));
    const views = doc.views ?? [];
    const molecules = Object.values(doc.molecules ?? {});
    const contents = views.map(v => v.group_path?.[0] ?? v.label);
    // The viewer supplies a default molecule tab when none was authored.
    if (molecules.length && !views.some(v => v.kind === "molecules" || v.kind === "scheme")) contents.push("Molecules");
    const terms = [doc.title, ...views.flatMap(v => [v.label, ...(v.group_path ?? [])]),
      ...molecules.map(m => m.label).filter(Boolean), ...contents];
    const row = {
      ...info, report_id:id, title:doc.title, updated_at:stat.mtime.toISOString(),
      counts: {
        datasets:(doc.datasets ?? []).length,
        observations:(doc.annotations ?? []).filter(a => !a.integral).length,
        molecules:Object.keys(doc.molecules ?? {}).length,
      },
      has_thumbnail: await fs.access(path.join(dir, "thumbnail.json")).then(() => true, () => false),
      contents: [...new Set(contents)],
      search_text: [...new Set(terms.map(searchText))].join("\n"),
    };
    const value = {stamp:fileStamp(stat), row};
    this.rememberSummary(id, value);
    try {await atomic(path.join(dir, "catalogue.json"), value);}
    catch (error) {console.error("SpecDeck catalogue cache unavailable:", error.code ?? "write_failed");}
    return row;
  }
  async saveThumbnail(id, pkg) {
    // Reuse already rendered molecules and unchanged previews; annotation and
    // report-title edits do not regenerate or rewrite the thumbnail.
    try {
      const filename=path.join(this.directory(id), "thumbnail.json");
      const spec=thumbnailSpec(pkg),saved=await readJSON(filename,null);
      if(saved?.key!==spec.key)await atomic(filename,{key:spec.key,preview:spec.create()});
      await this.saveSummary(id, this.reference(id, {pkg}), pkg.doc);
    } catch (error) {
      console.error("SpecDeck preview cache unavailable:", error.code ?? "write_failed");
    }
  }
  async thumbnail(id) {
    const dir=this.directory(id),filename=path.join(dir,"thumbnail.json");
    const saved=await readJSON(filename,null);
    if(saved?.preview)return saved.preview;
    if(this.thumbnailJobs.has(id))return this.thumbnailJobs.get(id);
    // One background renderer per server. Visible rows request first; repeat
    // requests share the job. Large old JSON files never block the MCP loop.
    const job=this.thumbnailQueue.then(async()=>{
      const existing=await readJSON(filename,null);
      if(existing?.preview)return existing.preview;
      const current=path.join(dir,"current.json"),stamp=fileStamp(await fs.stat(current));
      const result=await new Promise((resolve,reject)=>{
        const worker=fork(new URL('./report-thumbnail-worker.mjs',import.meta.url),[current],{stdio:['ignore','ignore','pipe','ipc'],execArgv:[]});
        worker.stderr.resume();
        const timeout=setTimeout(()=>finish(new Error('Thumbnail preparation timed out')),90000);
        let settled=false;
        function finish(error,value){if(settled)return;settled=true;clearTimeout(timeout);worker.kill();error?reject(error):resolve(value);}
        worker.once('message',value=>finish(value.error?new Error(value.error):null,value));
        worker.once('error',error=>finish(error));
        worker.once('exit',()=>finish(new Error('Thumbnail worker exited without a preview')));
      });
      return this.locked(id,async()=>{
        if(fileStamp(await fs.stat(current))!==stamp)return null; // A newer edit won.
        await atomic(filename,result);
        const summary=await readJSON(path.join(dir,"catalogue.json"),null);
        if(summary?.stamp===stamp){summary.row.has_thumbnail=Boolean(result.preview);await atomic(path.join(dir,"catalogue.json"),summary);}
        this.catalogue.delete(id);
        return result.preview;
      });
    });
    this.thumbnailJobs.set(id,job);
    this.thumbnailQueue=job.catch(()=>{});
    try {return await job;} finally {this.thumbnailJobs.delete(id);}
  }
  async organization() {
    return readJSON(path.join(this.root, "organization.json"), {folders:{}, reports:{}});
  }
  async organize({action, report_id, folder_id, name, expected_revision}) {
    if (["rename_report", "create_folder", "rename_folder"].includes(action)) {
      requireValue(typeof name === "string" && name.trim().length > 0 && name.trim().length <= 200, "Name must contain 1–200 characters");
      name = name.trim();
    }
    if (action === "rename_report") {
      requireValue(typeof expected_revision === "string", "Report revision required");
      await this.mutate(report_id, {base_revision:expected_revision, edit:{title:name}});
      return {ok:true};
    }
    requireValue(["create_folder", "rename_folder", "delete_folder", "move_report", "trash_report", "restore_report"].includes(action), "Unknown library action");
    await fs.mkdir(this.root, {recursive:true, mode:0o700});
    return this.lockDirectory(this.root, async () => {
      const data = await this.organization();
      if (action.endsWith("_report")) {
        requireValue(await readJSON(path.join(this.directory(report_id), "info.json"), null), "Unknown report");
        const record = data.reports[report_id] ?? {};
        if (action === "move_report") {
          requireValue(!record.deleted_at, "Restore the report before moving it");
          requireValue(folder_id === null || Object.hasOwn(data.folders, folder_id), "Unknown folder");
          record.folder_id = folder_id;
        } else if (action === "trash_report") record.deleted_at = new Date().toISOString();
        else delete record.deleted_at;
        data.reports[report_id] = record;
      } else if (action === "create_folder") {
        requireValue(!Object.values(data.folders).some(value => value.toLocaleLowerCase() === name.toLocaleLowerCase()), "A folder with this name already exists");
        folder_id = crypto.randomUUID();
        data.folders[folder_id] = name;
      } else {
        requireValue(Object.hasOwn(data.folders, folder_id), "Unknown folder");
        if (action === "rename_folder") {
          requireValue(!Object.entries(data.folders).some(([id,value]) => id !== folder_id && value.toLocaleLowerCase() === name.toLocaleLowerCase()), "A folder with this name already exists");
          data.folders[folder_id] = name;
        } else {
          delete data.folders[folder_id];
          for (const record of Object.values(data.reports)) if (record.folder_id === folder_id) record.folder_id = null;
        }
      }
      await atomic(path.join(this.root, "organization.json"), data);
      return {ok:true, ...(folder_id ? {folder_id} : {})};
    });
  }
  async load(id) {
    const dir = this.directory(id),
      filename = path.join(dir, "current.json");
    const stat = await fs.stat(filename);
    const stamp = `${stat.ino}:${stat.mtimeMs}:${stat.size}`;
    let cached = this.cache.get(id);
    if (!cached || cached.stamp !== stamp) {
      cached = { stamp, pkg: await loadPackage(filename) };
      await this.saveThumbnail(id, cached.pkg);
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
      await this.saveThumbnail(id, accepted);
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
