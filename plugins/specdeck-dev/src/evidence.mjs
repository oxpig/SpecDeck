// Authored evidence relationships. Validation establishes references, not chemistry.
import { validateTargets, resolvedTarget } from "./molecules.mjs";
const need = (ok, message) => {
  if (!ok)
    throw Object.assign(new Error(message), {
      code: "invalid_evidence",
      recovery:
        "Inspect the referenced atoms, groups, observations and resonances; correct the submitted links. No changes were saved.",
    });
};
const idOK = (id) => typeof id === "string" && /^(?!\.{1,2}$)[\w.-]+$/.test(id);
const index = (rows, name) => {
  need(Array.isArray(rows), name + " must be an array");
  need(
    rows.every((r) => r && idOK(r.id)) &&
      new Set(rows.map((r) => r.id)).size === rows.length,
    name + ": distinct IDs required",
  );
  return new Map(rows.map((r) => [r.id, r]));
};
function selectedAtoms(target, molecules) {
  const t = resolvedTarget(target, molecules);
  need(
    t.atom_ids?.length,
    "Resonance assignments require atoms or a named atom group",
  );
  return t.atom_ids;
}
export function validateEvidence(doc, molecules, datasets) {
  const resonances = index(doc.resonances ?? [], "resonances");
  const alternatives = index(
    doc.assignment_alternatives ?? [],
    "assignment_alternatives",
  );
  for (const r of resonances.values()) {
    need(
      r.label === undefined || typeof r.label === "string",
      "Resonance label must be text",
    );
    need(
      r.nucleus === undefined || typeof r.nucleus === "string",
      "Resonance nucleus must be text",
    );
    if (!r.assignment) continue;
    const { mode, targets } = r.assignment;
    need(
      ["exact", "collective", "ambiguous"].includes(mode),
      "Assignment mode must be exact, collective or ambiguous",
    );
    validateTargets(targets, molecules);
    need(targets?.length, "Assignment targets required");
    const count = targets.reduce(
      (n, t) => n + selectedAtoms(t, molecules).length,
      0,
    );
    need(
      mode !== "exact" || count === 1,
      "Exact assignment must identify one atom; use collective for a group",
    );
    need(
      mode !== "ambiguous" || count >= 2,
      "Ambiguous assignment requires multiple candidate atoms",
    );
    const keys = targets.flatMap((t) =>
      selectedAtoms(t, molecules).map((id) => t.molecule_id + "/" + id),
    );
    need(new Set(keys).size === keys.length, "Assignment repeats an atom");
  }
  const grouped = new Set();
  for (const group of alternatives.values()) {
    need(
      Array.isArray(group.alternatives) && group.alternatives.length >= 2,
      "Assignment alternatives require at least two explicit possibilities",
    );
    let expected;
    const signatures = new Set();
    for (const possibility of group.alternatives) {
      need(
        Array.isArray(possibility) && possibility.length > 0,
        "Each assignment possibility requires resonance/target pairs",
      );
      const ids = possibility.map((pair) => pair.resonance_id);
      need(
        ids.every((id) => resonances.has(id)) &&
          new Set(ids).size === ids.length,
        "Alternative references unknown or repeated resonance",
      );
      const key = [...ids].sort().join("/");
      need(
        expected === undefined || expected === key,
        "Each possibility must address the same resonances",
      );
      expected = key;
      const atoms = [];
      for (const pair of possibility) {
        validateTargets([pair.target], molecules);
        const members = selectedAtoms(pair.target, molecules);
        need(
          members.length === 1,
          "Paired alternatives must target individual atoms",
        );
        atoms.push(pair.target.molecule_id + "/" + members[0]);
      }
      need(
        new Set(atoms).size === atoms.length,
        "A one-to-one possibility cannot assign two resonances to one atom",
      );
      const signature = possibility
        .map((p, i) => p.resonance_id + "=" + atoms[i])
        .sort()
        .join(";");
      need(!signatures.has(signature), "Repeated assignment possibility");
      signatures.add(signature);
    }
    for (const { resonance_id: id } of group.alternatives[0]) {
      need(
        !grouped.has(id) && !resonances.get(id).assignment,
        "A resonance cannot have both a direct assignment and a paired alternative",
      );
      grouped.add(id);
    }
  }
  for (const a of doc.annotations ?? []) {
    if (a.resonances === undefined) continue;
    need(
      Array.isArray(a.resonances) && a.resonances.length > 0,
      "Observation resonances must be a nonempty array",
    );
    for (const link of a.resonances) {
      need(
        resonances.has(link.resonance_id),
        "Observation " +
          a.id +
          " references unknown resonance " +
          link.resonance_id,
      );
      need(
        link.axis === undefined ||
          Object.hasOwn(datasets.get(a.anchor.dataset_id).axes, link.axis),
        "Unknown resonance axis",
      );
    }
  }
}
export function projectedAnnotations(pkg) {
  const resonances = new Map((pkg.doc.resonances ?? []).map((r) => [r.id, r]));
  const alternatives = new Map();
  for (const g of pkg.doc.assignment_alternatives ?? [])
    for (const option of g.alternatives)
      for (const pair of option) {
        if (!alternatives.has(pair.resonance_id))
          alternatives.set(pair.resonance_id, []);
        alternatives
          .get(pair.resonance_id)
          .push({ ...pair.target, mode: "ambiguous", alternative_id: g.id });
      }
  return (pkg.doc.annotations ?? []).map((a) => {
    const targets = (a.targets ?? []).map((t) =>
      resolvedTarget(t, pkg.molecules),
    );
    const evidence = [];
    for (const link of a.resonances ?? []) {
      const r = resonances.get(link.resonance_id);
      const assigned =
        r.assignment?.targets.map((t) => ({ ...t, mode: r.assignment.mode })) ??
        alternatives.get(r.id) ??
        [];
      for (const t of assigned)
        targets.push({
          ...resolvedTarget(t, pkg.molecules),
          resonance_id: r.id,
        });
      evidence.push({
        resonance_id: r.id,
        label: r.label ?? r.id,
        nucleus: r.nucleus,
        axis: link.axis,
        mode:
          r.assignment?.mode ??
          (alternatives.has(r.id) ? "paired ambiguity" : "unassigned"),
      });
    }
    const unique = [
      ...new Map(targets.map((t) => [JSON.stringify(t), t])).values(),
    ];
    return {
      ...a,
      ...(unique.length ? { targets: unique } : {}),
      ...(evidence.length ? { evidence } : {}),
    };
  });
}
