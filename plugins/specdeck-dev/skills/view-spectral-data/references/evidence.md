# Evidence links and resonances

Read this when linking observations to molecular targets or shared NMR resonances.

Evidence is optional for display and authored by the agent. Sources describe input
provenance; datasets carry numbers; annotations identify source-anchored points/regions.
NMR annotations can bind to graph-independent resonances. Resonances can target
molecular atoms or named groups. Other experiments can link directly to atoms/groups.
No experiment whitelist, required fitting algorithm, fixed shift tolerance or
one-resonance-per-atom rule is imposed.

## Direct molecular evidence

```json
{"id":"carbonyl-band","text":"Proposed carbonyl stretch",
 "anchor":{"dataset_id":"ir","kind":"point","coordinates":{"x":[1718]}},
 "targets":[{"molecule_id":"product","group_id":"carbonyl"}]}
```

Use `atom_ids` or `group_id`, not both. Omit both for a whole-molecule link.
Direct links do not assert NMR equivalence or a resolved stereospecific assignment.

## NMR observations and resonances

`write_resonances` upserts full resonance records and may include annotations in
the same atomic transaction. It accepts inline fields or an absolute `data_path`.
Use returned revisions as for every mutation. Inspect `resonances` or
`assignment_alternatives` through `inspect_report` when needed.

```json
{"resonances":[{"id":"r-methyl","label":"Methyl protons","nucleus":"1H",
 "assignment":{"mode":"collective","targets":[
   {"molecule_id":"product","group_id":"methyl"}
 ]}}],
 "annotations":[{"id":"methyl-1d","text":"Observed methyl multiplet",
 "anchor":{"dataset_id":"proton","kind":"region","coordinates":{"x":[1.1,1.3]}},
 "resonances":[{"resonance_id":"r-methyl","axis":"x"}]}]}
```

A 2D observation can bind different resonances to x and y; multiple observations
may bind the same resonance. The measured coordinates remain on observations,
not forced to one shared shift. Store fit/line measurements as authored annotation
metadata. A resonance may remain unassigned while analysis proceeds. Omit an observation's
`resonances` field or use `resonances: []` when it has no resonance links yet.

Assignment modes:
- `exact`: one identified atom (or a one-atom group).
- `collective`: every selected atom contributes to the resonance.
- `ambiguous`: one of the selected atoms; which one is unresolved.

An exact atom ID alone does not prove a pro-R/pro-S assignment. Cite the evidence
and establish its stereo/geometry correspondence before claiming that specificity.
The viewer labels assignment modes and shows candidate atoms for ambiguity.

## Paired CH2 ambiguity

When two resonances belong one-to-one to two H atoms but the pairing is unresolved,
use explicit alternatives. Do not encode two independent exact assignments or a
collective two-H resonance. Example with inspected IDs:

```json
{"resonances":[{"id":"r-a","nucleus":"1H"},{"id":"r-b","nucleus":"1H"}],
 "assignment_alternatives":[{"id":"ch2-pair","alternatives":[
  [{"resonance_id":"r-a","target":{"molecule_id":"product","atom_ids":["a10"]}},
   {"resonance_id":"r-b","target":{"molecule_id":"product","atom_ids":["a11"]}}],
  [{"resonance_id":"r-a","target":{"molecule_id":"product","atom_ids":["a11"]}},
   {"resonance_id":"r-b","target":{"molecule_id":"product","atom_ids":["a10"]}}]
 ]}]}
```

Each possibility addresses the same resonances and maps them to distinct atoms.
A resonance cannot simultaneously have a direct assignment and belong to an
alternative set. Resolve ambiguity by publishing a coherent report or removing
its alternative set before writing the now-resolved assignments. `remove_records`
rejects dangling references; it never removes linked evidence silently.

Geometry and molecule updates do not rewrite these records. Source-anchored
observations, proposed assignments and human comments remain separate. Viewer
projection resolves links for highlighting; it never persists those derived
highlights as independent scientific claims.
