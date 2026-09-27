# SMILES molecules and schemes

Add structures when useful to the requested task. Spectral display never requires
a molecular hypothesis. This is a presentation API: it does not infer assignments,
identify mixture components, balance reactions, or establish an equilibrium.

## Smallest molecular report

```json
{
  "format": "specdeck-viewer-v1",
  "id": "structures",
  "title": "Proposed structure",
  "molecules": {
    "ethanol": {"smiles": "CCO", "label": "Ethanol"}
  }
}
```

Use `open_report` for a new report and `update_molecules` for an existing viewer. With molecules and no molecular view, the viewer appends a **Molecules**
tab. No arrays or artificial spectra are needed for a molecular-only report.
Drawings are generated locally with RDKit in the plugin's scientific runtime;
first use can provision that runtime. Do not supply SVG or drawing coordinates.

The `molecules` object is keyed by stable IDs. Each record needs `smiles`; `label`
defaults to its ID. Use separate records for separately selectable components.
A disconnected SMILES is supported as one record (e.g. a salt). Preserve input
charges, isotopes, atom maps and stereochemistry; do not invent unspecified
stereochemistry. Only ordinary molecular SMILES is accepted, without trailing
names or CXSMILES extensions. Represent reaction SMILES as molecular records and
explicit steps below. MolJSON and 3D coordinates are not implemented yet.

## Views and the compact panel

Add any of these to the existing `views` array. IDs are unique, and `label` is the
agent-chosen tab title. Array order controls tab order; normally place molecular
views after spectral views.

```json
{"id":"structures", "label":"Components", "kind":"molecules",
 "molecule_ids":["reactant", "intermediate", "product"]}
```

One ID draws one structure; multiple IDs draw a collection. Molecules can appear
in several views without copying their records. The panel below each spectrum
shows one molecule, with a selector and previous/next buttons when needed. By
default, it offers all records. Set a spectral view's optional `molecule_ids` to
restrict that list, or `[]` to hide the panel. Selecting an annotation may also
bring its explicitly linked molecules into the selector. A structure in a scheme
is context; its presence does not assert that it is present in the measured sample.

## Reactions, multistep schemes, tautomerism and equilibrium

```json
{"id":"pathway", "label":"Proposed sequence", "kind":"scheme", "steps":[
  {"from":["reactant"], "to":["intermediate"], "label":"Step 1 · conditions"},
  {"from":["intermediate", "reagent"], "to":["product"], "label":"Step 2"}
]}
```

Each step has nonempty `from` and `to` arrays referencing molecular records, an
optional free-text `label` above the arrow, and optional `arrow`:

- `forward` (default): one directional arrow.
- `equilibrium`: opposing half-headed arrows.
- `reversible`: opposing full-headed arrows.

Use `equilibrium` for tautomer or equilibrium diagrams when scientifically
appropriate. Steps are displayed as ordered rows. Reuse an intermediate ID across
steps; branches can be separate rows sharing that intermediate. Multiple entries
on either side are separated by plus signs. Reagents/conditions can instead be
free text in the label when no separate molecular drawing is useful. This first
version does not infer atom correspondence across different structures.

## Optional links from spectra to atoms

After preparing structures, `inspect_molecule` with `viewer_url` and `molecule_id` returns derived
`molecules[ID].atoms` (ID, element, charge, isotope, atom map, attached hydrogen
count, drawing coordinates), bonds, formula and canonical SMILES without SVG. Use this
atom table to author links. Atom IDs are `a1`, `a2`, ... in the **supplied SMILES
parse order**, including explicitly written hydrogen atoms. They are scoped to a
molecule ID, and are not atom-map numbers or canonical-SMILES indices.

Add optional `targets` to an ordinary coordinate-anchored annotation:

```json
{
  "id":"ethyl-methyl", "text":"Assignment to the ethanol methyl group",
  "anchor":{"dataset_id":"proton", "kind":"region",
            "coordinates":{"x":[1.1,1.3]}},
  "targets":[{"molecule_id":"ethanol", "atom_ids":["a1"]}]
}
```

Omit `atom_ids` to link a whole molecule. Several targets may describe several
atoms, components or candidates; explain the interpretation and uncertainty in
annotation text. Selecting a peak highlights the supplied targets. Selecting an
atom lists matching annotations, and selecting a listed annotation opens/focuses
its source spectrum. An empty evidence list means no authored links, not absence
of scientific evidence. These links are optional references, not the old NMR
resonance/environment assignment system. Implicit hydrogens have no independent
atom IDs: target the attached atom/group and describe the assignment in text.

Keep the exact SMILES string unchanged under an existing molecule ID during live
publication. Reordering an equivalent SMILES can renumber atoms. To revise a
structure, use a new ID and update references explicitly. Labels and view layout
can change freely. Validation checks references and drawing integrity, not
chemical claims.

Before delivery, open the viewer, check stereochemical bonds/charges, all scheme
steps and labels, and any authored peak↔atom links. Print/save the active view
from its print control when requested.

Molecular views occupy the same fixed plot area as spectra. Collections and
schemes fit automatically; use the plus/minus controls to zoom, drag to pan and
reset to fit the whole diagram. Long evidence/details are paged with previous/next
controls so the viewer does not scroll or discard content.

The shared eye control shows/hides annotations and human comment markers. With the pencil selected, click an atom or molecule name and write a human comment. These remain separate from agent annotations and are returned by `read_comments`. Their anchors are `{ "kind": "molecule", "molecule_id": "ethanol", "atom_ids": ["a1"] }`; omit `atom_ids` for the whole molecule. The server stores a molecule fingerprint and rejects updates that would invalidate a saved target.
