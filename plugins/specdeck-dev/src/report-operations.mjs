import { requireValue, summary, materializedDocument } from "./package.mjs";

// Upserts replace complete records; omitted collections remain unchanged.
export function applyEdits(pkg, edit) {
  const doc = materializedDocument(pkg);
  const allowed = [
    "title",
    "sources",
    "datasets",
    "molecules",
    "views",
    "annotations",
    "remove",
  ];
  requireValue(
    edit && typeof edit === "object" && !Array.isArray(edit),
    "Edit must be an object",
  );
  requireValue(
    Object.keys(edit).every((k) => allowed.includes(k)),
    "Unknown edit field",
  );
  const remove = edit.remove ?? {};
  requireValue(
    Object.keys(remove).every((k) =>
      ["sources", "datasets", "molecules", "views", "annotations"].includes(k),
    ),
    "Unknown removal collection",
  );
  if (edit.title !== undefined) doc.title = edit.title;
  for (const field of ["sources", "datasets", "views", "annotations"]) {
    const additions = edit[field] ?? [];
    const removals = remove[field] ?? [];
    requireValue(
      Array.isArray(additions) && Array.isArray(removals),
      field + " edits must be arrays",
    );
    requireValue(
      new Set(additions.map((v) => v?.id)).size === additions.length,
      field + ": duplicate update IDs",
    );
    const records = new Map((doc[field] ?? []).map((v) => [v.id, v]));
    for (const id of removals) {
      requireValue(
        typeof id === "string" && records.has(id),
        field + ": unknown removal ID",
      );
      records.delete(id);
    }
    for (const value of additions) {
      requireValue(
        value && typeof value.id === "string",
        field + ": record ID required",
      );
      requireValue(
        !removals.includes(value.id),
        "Cannot update and remove the same ID",
      );
      records.set(value.id, value);
    }
    doc[field] = [...records.values()];
  }
  doc.molecules = { ...(doc.molecules ?? {}) };
  requireValue(
    Array.isArray(remove.molecules ?? []),
    "Molecule removals must be an array",
  );
  for (const id of remove.molecules ?? []) {
    requireValue(
      Object.hasOwn(doc.molecules, id),
      "Unknown molecule removal ID",
    );
    delete doc.molecules[id];
  }
  if (edit.molecules !== undefined) {
    requireValue(
      edit.molecules &&
        typeof edit.molecules === "object" &&
        !Array.isArray(edit.molecules),
      "molecules must be keyed by ID",
    );
    for (const [id, molecule] of Object.entries(edit.molecules)) {
      requireValue(
        !(remove.molecules ?? []).includes(id),
        "Cannot update and remove the same molecule",
      );
      Object.defineProperty(doc.molecules, id, {
        value: molecule,
        enumerable: true,
        configurable: true,
        writable: true,
      });
    }
  }
  return doc;
}

// Model-facing metadata excludes drawing payloads and numerical samples.
export function inspectReport(pkg) {
  return compactSummary(summary(pkg));
}
export function compactSummary(session) {
  const { comments, ...rest } = session;
  return {
    ...rest,
    molecules: Object.fromEntries(
      Object.entries(session.molecules ?? {}).map(([id, m]) => {
        const { svg, atoms, bonds, width, height, ...record } = m;
        return [id, { ...record, atom_count: atoms.length }];
      }),
    ),
    ...(comments ? { comment_count: comments.length } : {}),
  };
}


export const inspectionSections = [
  "overview", "sources", "datasets", "views", "molecules", "annotations", "integrals",
];
const collections = ["sources", "datasets", "views", "molecules", "annotations"];
const receiptIdLimit = 100;

function idsFor(pkg, field) {
  if (field === "molecules") return [...pkg.molecules.keys()];
  if (field === "datasets") return [...pkg.datasets.keys()];
  if (field === "views") return pkg.views.map((v) => v.id);
  return (pkg.doc[field] ?? []).map((v) => v.id);
}
function countsFor(pkg) {
  return Object.fromEntries(collections.map((field) => [field, idsFor(pkg, field).length]));
}

// Acknowledges submitted records, not a scientific or semantic diff. ID lists are bounded.
export function mutationReceipt(before, after, edit) {
  const changes = {};
  for (const field of collections) {
    const previous = new Set(idsFor(before, field));
    const current = idsFor(after, field);
    const submitted = edit === undefined ? current : field === "molecules"
      ? Object.keys(edit.molecules ?? {}) : (edit[field] ?? []).map((v) => v.id);
    // Include generated views as well as explicit upserts.
    const upserted = [...new Set([...submitted, ...current.filter((id) => !previous.has(id))])];
    const present = new Set(current);
    const removed = [...previous].filter((id) => !present.has(id));
    if (upserted.length || removed.length) changes[field] = {
      upserted_ids: upserted.slice(0, receiptIdLimit),
      removed_ids: removed.slice(0, receiptIdLimit),
      upserted_count: upserted.length,
      removed_count: removed.length,
      ids_truncated: upserted.length > receiptIdLimit || removed.length > receiptIdLimit,
    };
  }
  return { id: after.doc.id, revision: after.revision, counts: countsFor(after), changes, warnings: [] };
}

// Filter before returning metadata; browser /session continues to receive its full rendering payload.
export function inspectPage(pkg, options = {}, commentCount = 0) {
  const { section = "overview", ids, offset = 0, limit = 20, expected_revision } = options;
  requireValue(inspectionSections.includes(section), "Unknown inspection section");
  requireValue(Number.isInteger(offset) && offset >= 0, "offset must be a nonnegative integer");
  requireValue(Number.isInteger(limit) && limit >= 1 && limit <= 100, "limit must be between 1 and 100");
  requireValue(expected_revision === undefined || expected_revision === pkg.revision,
    "Revision conflict; inspect the current report before continuing");
  requireValue(ids === undefined || (Array.isArray(ids) && ids.length > 0 && ids.length <= 100 &&
    ids.every((id) => typeof id === "string" && /^(?!\.{1,2}$)[\w.-]+$/.test(id))),
    "ids must contain between 1 and 100 record IDs");
  let records;
  switch (section) {
    case "overview": records = pkg.views.map(({ id, label, kind }) => ({ id, label, kind })); break;
    case "views": records = pkg.views; break;
    case "datasets": records = [...pkg.datasets.values()]; break;
    case "molecules": records = [...pkg.molecules.entries()].map(([id, m]) => ({ ...m, id })); break;
    case "integrals": records = [...pkg.integrals.values()]; break;
    default: records = pkg.doc[section] ?? [];
  }
  const recordId = (record) => record.id;
  if (ids !== undefined) {
    const known = new Set(records.map(recordId));
    requireValue(ids.every((id) => known.has(id)), "Unknown ID in selected inspection section");
    const selected = new Set(ids);
    records = records.filter((record) => selected.has(recordId(record)));
  }
  const total = records.length;
  records = records.slice(offset, offset + limit).map((record) => {
    if (section === "datasets") {
      const { data, ...metadata } = record;
      return { ...metadata, lengths: Object.fromEntries(Object.entries(data).map(([key, values]) => [key, values.length])) };
    }
    if (section === "molecules") {
      const { svg, atoms, bonds, width, height, ...metadata } = record;
      return { ...metadata, atom_count: atoms.length };
    }
    if (section === "integrals") {
      const { x, cumulative, absoluteArea, ...metadata } = record;
      return metadata;
    }
    return record;
  });
  return {
    id: pkg.doc.id, title: pkg.doc.title, revision: pkg.revision,
    counts: { ...countsFor(pkg), integrals: pkg.integrals.size, comments: commentCount },
    section, records, total, offset, limit,
    next_offset: offset + records.length < total ? offset + records.length : null,
  };
}
