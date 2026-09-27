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
