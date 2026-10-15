# Molecules, groups and 3D

Read the section needed for structures, stable atom IDs, groups, conformers or schemes.

Submit structures as **SMILES or CXSMILES**, using `open_report` for a new report
or `update_molecules` for an existing report. No spectral data is required:

```json
{"format":"specdeck-viewer-v1","id":"structures","title":"Proposed product",
 "molecules":{"product":{"smiles":"CC[C@H](O)[C@H](C)O |o1:2,4|","label":"Relative diol"}}}
```

Ordinary stereochemical SMILES specifies configurations. CXSMILES `OR` stereo
groups express an unresolved single stereoisomer with the relative relationships
preserved; `AND` groups express mixtures, not an unknown single enantiomer. The
indices in the CX block are zero-based **input SMILES indices**, not SpecDeck IDs.
Do not invent absolute configuration. CX coordinates and non-tetrahedral/atropisomer
stereo are not supported in this first version; submit ordinary molecular topology,
supported stereo and separately labelled coordinates. Trailing molecule names are
not accepted. Reaction SMILES must be split into molecule records and scheme steps.

Molecule presentation uses a short `label`, optional `explanation` for a concise
interpretation or essential qualification, and optional `details` for fuller
reasoning or provenance. Select the molecule name to read these; atom selection
shows linked evidence. Empty strings clear explanation/details in a metadata update.

## Stable atom identities

SpecDeck expands hydrogen atoms once and stores an explicit graph. Call
`inspect_molecule({report_id,molecule_id})` to retrieve its atom table, graph,
stereo notes, groups and any geometry. All atom IDs, including hydrogens, are
scoped to the molecule. The table includes `bonded_to` and 2D drawing positions;
those drawing coordinates are not physical 3D coordinates. Hidden 2D hydrogens
remain separately selectable through the atom inspector and 3D view.

Do not submit authored graph/atom/bond tables as molecular input. SMILES/CXSMILES
creates the graph; use returned atom IDs for subsequent groups and coordinates.
Do not rebuild from canonical SMILES and assume that atom numbers still match.
The stored graph preserves tetrahedral configuration relative to its bond order,
double-bond stereo and enhanced stereo groups; it is produced by the runtime.

For computation, use `inspect_molecule` with an absolute `export_path` naming a
**new** JSON file. The result contains the saved path and a compact receipt rather
than the complete graph. Optional `expected_revision` guards the export. Existing
files are not overwritten. Use the supplied Python helper below to read the file.

## Updating a molecule

A new molecule requires `smiles`. For an existing molecule, omit `smiles` to patch
only the supplied fields, preserving the graph and other metadata. Each supplied
`groups` or `geometry` field replaces that field in full; `geometry:null` hides
3D while retaining the established hydrogen correspondence. If `smiles` is supplied,
the authored record is replaced: include metadata you want to retain. Its structure
must remain unchanged under that ID. Use a new ID for a different hypothesis.

```json
{"report_id":"<report_id>","expected_revision":"<revision>",
 "molecules":{"product":{"groups":{
   "methylene":{"label":"CH2 protons","atom_ids":["a10","a11"]}
 }}}}
```

The example IDs are illustrative: inspect the actual molecule first. Groups are
named atom selections, not automatic symmetry/equivalence claims. Resonances can
reference individual atoms or groups; see [evidence](evidence.md).

For large payloads, pass an absolute `data_path` to JSON containing `molecules`
and optionally `views`, rather than reading and resending the JSON through chat.

## One 3D conformer

Geometry contains `unit:"angstrom"`, a descriptive `method`, and `coordinates`
keyed by atom ID with `[x,y,z]` values for every atom, including H. Calculate it
externally using the inspected graph. No conformer calculation runs inside MCP.

```python
import sys
sys.path.insert(0, "<absolute-plugin-root>/scripts")
from molecule_io import load_molecule, write_geometry
from rdkit.Chem import AllChem

record, mol = load_molecule("/work/product.json")
if mol.GetNumConformers() == 0:
    assert AllChem.EmbedMolecule(mol, randomSeed=42) == 0
status = AllChem.MMFFOptimizeMolecule(mol)
# Assess convergence/parameters; choose a different scientific method if needed.
write_geometry(record, mol, "/work/geometry-update.json",
               method=f"ETKDG / MMFF94; optimisation status {status}")
```

Run through `node <plugin-root>/scripts/science.mjs python script.py`, then pass
`geometry-update.json` to `update_molecules`. The helper exports only a geometry
update, preserving labels, groups and assignments. Do not remove/recreate hydrogens
or reorder the graph. The method is an example, not a mandated analysis method.

Coordinates must respect specified absolute/relative and alkene stereochemistry.
The first geometry fixes a reference correspondence for individually labelled CH2
hydrogens. Later geometry updates must preserve it; a swapped mapping is rejected.
A geometry does not resolve an uncertain experimental assignment. Review any earlier
individual-H assignments when first establishing geometry. Unspecified absolute
configuration remains unspecified, even when one representative geometry is shown.
No populations, exchange states or ensemble interface is implemented.

## Views, mixtures and schemes

For new scheme compositions, see [Reaction schemes](schemes.md): native 2D/3D,
text and image items, groups, cycle/branch layout, retained assets and previews.
The `steps` example below remains supported as row shorthand.

Without an authored molecular view, a Molecules tab appears automatically. The
agent chooses labels and order through `update_views`. A collection reuses records:

```json
{"id":"structures","label":"Components","kind":"molecules",
 "molecule_ids":["reactant","product"]}
```

Set `representation:"3d"` to initially show coordinates; every listed molecule
must have geometry. Each molecule with geometry also has a 2D/3D switch. Drag 3D
atoms/background to rotate and use the wheel to zoom. Selection, eye/pencil tools
and source navigation use the same molecular IDs in both displays.

```json
{"id":"reaction","label":"Proposed sequence","kind":"scheme","steps":[
 {"from":["reactant"],"to":["intermediate"],"label":"Step 1"},
 {"from":["intermediate","reagent"],"to":["product"],"label":"Step 2"}
]}
```

Use `arrow:"forward"` (default), `"equilibrium"` or `"reversible"` as appropriate.
Branches can share intermediates. A scheme asserts no presence, mechanism or atom
mapping by itself. The spectrum-side panel offers all molecules by default; a
spectral view's `molecule_ids` restricts them, and `[]` hides the panel. Selected
linked evidence can bring its target molecule into an enabled selector.

Human molecular comments remain separate from agent observations. The viewer
stores them through `viewer_comment`; `read_comments` retrieves them. Molecular
views use the same plot area and toolbar as spectra; long details are paginated.
When host inspection is available, check rendering and selection, especially
stereo labels and 3D hydrogen links. The report contract validates representation, not scientific truth.
