import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { fileURLToPath } from "node:url";
import {
  scienceEnvironment,
  runtimeHome,
} from "./science-runtime.mjs";

import { readyRuntime } from "./ready-runtime.mjs";

const cache = new Map();
const script = fileURLToPath(new URL("./draw_molecules.py", import.meta.url));
const check = (ok, message) => {
  if (!ok) throw new Error(message);
};
export const isMolecularView = (v) => ["molecules", "scheme"].includes(v?.kind);

async function depict(smiles) {
  const home = runtimeHome(),
    runtime = await readyRuntime();
  return new Promise((resolve, reject) => {
    const child = spawn(runtime.python, ["-I", script], {
      env: scienceEnvironment(home),
      windowsHide: true,
      stdio: ["pipe", "pipe", "pipe"],
    });
    let stdout = "",
      stderr = "";
    const timer = setTimeout(() => child.kill(), 60000);
    child.stdin.on("error", () => {}); // Process failure is reported on close/error.
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr = (stderr + chunk).slice(-4000);
    });
    child.once("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.once("close", (code) => {
      clearTimeout(timer);
      if (code !== 0)
        return reject(
          new Error(
            `Molecule depiction failed: ${stderr || "worker stopped or timed out"}`,
          ),
        );
      try {
        resolve(JSON.parse(stdout));
      } catch {
        reject(new Error("Invalid molecule renderer response"));
      }
    });
    child.stdin.end(JSON.stringify(smiles));
  });
}

export async function loadMolecules(records = {}) {
  check(
    records && typeof records === "object" && !Array.isArray(records),
    "molecules must be an object keyed by molecule ID",
  );
  const entries = Object.entries(records);
  for (const [id, r] of entries) {
    check(/^(?!\.{1,2}$)[\w.-]+$/.test(id), "Invalid molecule ID");
    check(
      r && typeof r.smiles === "string" && r.smiles.trim(),
      `${id}: nonempty smiles required`,
    );
    check(
      r.label === undefined || (typeof r.label === "string" && r.label.trim()),
      `${id}: label must be nonempty text`,
    );
  }
  const missing = [...new Set(entries.map(([, r]) => r.smiles))].filter(
    (s) => !cache.has(s),
  );
  const results = missing.length ? await depict(missing) : [];
  // Hold this batch locally too: large collections may exceed the bounded cache.
  const batch = new Map(
    entries
      .filter(([, r]) => cache.has(r.smiles))
      .map(([, r]) => [r.smiles, cache.get(r.smiles)]),
  );
  missing.forEach((s, i) => {
    batch.set(s, results[i]);
    if (!results[i].error) cache.set(s, results[i]);
  });
  while (cache.size > 128) cache.delete(cache.keys().next().value);
  return new Map(
    entries.map(([id, r]) => {
      const drawing = batch.get(r.smiles);
      check(!drawing.error, `${id}: ${drawing.error}`);
      // Atom identity follows the supplied SMILES traversal, never a later canonicalisation.
      const fingerprint = createHash("sha256").update(r.smiles).digest("hex");
      return [id, { ...r, id, label: r.label ?? id, fingerprint, ...drawing }];
    }),
  );
}

export function moleculeIDs(ids, molecules, context, allowEmpty = false) {
  check(
    Array.isArray(ids) &&
      (allowEmpty || ids.length > 0) &&
      ids.every((id) => typeof id === "string" && molecules.has(id)),
    `${context}: molecule_ids must reference existing molecules`,
  );
}

export function validateMolecularView(v, molecules) {
  if (v.kind === "molecules") moleculeIDs(v.molecule_ids, molecules, v.id);
  else {
    check(
      Array.isArray(v.steps) && v.steps.length > 0,
      `${v.id}: scheme steps required`,
    );
    for (const [i, step] of v.steps.entries()) {
      check(step && typeof step === "object", `${v.id}: invalid step ${i + 1}`);
      moleculeIDs(step.from, molecules, `${v.id} step ${i + 1} from`);
      moleculeIDs(step.to, molecules, `${v.id} step ${i + 1} to`);
      check(
        step.arrow === undefined ||
          ["forward", "equilibrium", "reversible"].includes(step.arrow),
        `${v.id}: unsupported arrow`,
      );
      check(
        step.label === undefined || typeof step.label === "string",
        `${v.id}: step label must be text`,
      );
    }
  }
}

export function validateTargets(targets, molecules) {
  if (targets === undefined) return;
  check(
    Array.isArray(targets) && targets.length > 0,
    "Annotation targets must be a nonempty array",
  );
  for (const t of targets) {
    const m = molecules.get(t?.molecule_id);
    check(m, "Annotation target references an unknown molecule");
    check(
      t.atom_ids === undefined ||
        (Array.isArray(t.atom_ids) &&
          t.atom_ids.length > 0 &&
          new Set(t.atom_ids).size === t.atom_ids.length &&
          t.atom_ids.every((id) => m.atoms.some((a) => a.id === id))),
      `${t.molecule_id}: target atom_ids must reference distinct existing atoms`,
    );
  }
}

export function checkMoleculeIdentity(previous, next) {
  // A changed SMILES may renumber atoms even when canonical connectivity is equal.
  for (const [id, m] of previous.molecules) {
    const updated = next.molecules.get(id);
    check(
      !updated || updated.fingerprint === m.fingerprint,
      `Molecule ${id} changed: use a new molecule ID so atom references cannot silently move`,
    );
  }
}
