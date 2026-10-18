# Evidence links and shared entities

Read this when linking observations to molecular targets or shared identities.

Evidence is optional for display and authored by the agent. Sources describe input
provenance; datasets carry numbers; annotations identify source-anchored points/regions.
Annotations can optionally share an entity when they observe the same underlying
thing: an NMR resonance, a tracked ion, or an agent-defined feature. An entity has
an ID, optional label, open-text kind, descriptive properties and optional assignment.
Kinds and properties describe the entity; they do not select processing rules.
Use direct molecular links when no shared identity is needed.
No experiment whitelist, required fitting algorithm, fixed shift tolerance or
one-resonance-per-atom rule is imposed.

## Direct molecular evidence

```json
{"id":"carbonyl-band","title":"Proposed carbonyl stretch","text":"Resolved IR band",
 "anchor":{"dataset_id":"ir","kind":"point","coordinates":{"x":[1718]}},
 "targets":[{"molecule_id":"product","group_id":"carbonyl"}]}
```

Use `atom_ids` or `group_id`, not both. Omit both for a whole-molecule link.
Direct links do not assert NMR equivalence or a resolved stereospecific assignment.

## Shared entities, including NMR resonances

`write_entities` upserts full entity records and may include annotations in
the same atomic transaction. It accepts inline fields or an absolute `data_path`.
Use returned revisions as for every mutation. Inspect `entities` or
`assignment_alternatives` through `inspect_report` when needed.

```json
{"entities":[{"id":"r-methyl","label":"Methyl protons","kind":"nmr_resonance","properties":{"nucleus":"1H"},
 "assignment":{"mode":"collective","targets":[
   {"molecule_id":"product","group_id":"methyl"}
 ]}}],
 "annotations":[{"id":"methyl-1d","title":"Methyl protons","text":"Observed multiplet",
 "anchor":{"dataset_id":"proton","kind":"region","coordinates":{"x":[1.1,1.3]}},
 "entities":[{"entity_id":"r-methyl","axis":"x"}]}]}
```

A 2D observation can bind different resonances to x and y; multiple observations
may bind the same resonance. The measured coordinates remain on observations,
not forced to one shared shift. Store fit/line measurements as authored annotation
metadata. Omit `assignment` while an entity is unassigned. Use `inspect_report` with `section:"annotations"`
and `entity_ids:["id"]` to retrieve linked observations across spectra, with pagination. Omit an observation's
`entities` field or use `entities: []` when it has no entity links.

Assignment modes:
- `exact`: one identified atom (or a one-atom group), or one whole molecule.
- `collective`: every selected atom contributes.
- `ambiguous`: one of the selected atoms; which one is unresolved.

An exact atom ID alone does not prove a pro-R/pro-S assignment. Cite the evidence
and establish its stereo/geometry correspondence before claiming that specificity.
The viewer labels assignment modes and shows candidate atoms for ambiguity.

## Alternative assignments

When entities belong to distinct atoms or atom groups but the pairing is unresolved,
list the complete alternatives. Each target assigns all its atoms together within
that possibility; the alternatives express which target is correct. For two CH2
protons, use one H atom per target. For two methyl resonances, use each methyl's
three-H group as a target. Example with inspected group IDs:

```json
{"entities":[{"id":"r-a","kind":"nmr_resonance","properties":{"nucleus":"1H"}},{"id":"r-b","kind":"nmr_resonance","properties":{"nucleus":"1H"}}],
 "assignment_alternatives":[{"id":"methyl-pair","alternatives":[
  [{"entity_id":"r-a","target":{"molecule_id":"product","group_id":"methyl-a"}},
   {"entity_id":"r-b","target":{"molecule_id":"product","group_id":"methyl-b"}}],
  [{"entity_id":"r-a","target":{"molecule_id":"product","group_id":"methyl-b"}},
   {"entity_id":"r-b","target":{"molecule_id":"product","group_id":"methyl-a"}}]
 ]}]}
```

Use named groups or explicit `atom_ids`. Each possibility addresses the same
entities and maps them to non-overlapping atom sets. Repeated possibilities are
invalid, including the same sets expressed with different group names or atom order.
An entity cannot simultaneously have a direct assignment and belong to an
alternative set. Resolve ambiguity by publishing a coherent report or removing
its alternative set before writing the now-resolved assignments. `remove_records`
rejects dangling references; it never removes linked evidence silently.

Geometry and molecule updates do not rewrite these records. Source-anchored
observations and proposed assignments remain separate from temporary viewer selections. Viewer
projection resolves links for highlighting; it never persists those derived
highlights as independent scientific claims.
