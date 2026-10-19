# Reaction schemes

A scheme is a display composition, not reaction inference, atom mapping, balancing
or mechanistic validation. Use `update_views` with stable view and occurrence IDs.
The same molecule may appear in multiple occurrences; evidence uses molecule and
atom IDs, never occurrence IDs. Mechanistic electron-flow overlays are unsupported.

## Small example

```json
{"views":[{"id":"reaction","kind":"scheme","label":"Oxidation",
 "items":[
  {"id":"a","kind":"molecule","molecule_id":"alcohol","caption":"Alcohol"},
  {"id":"b","kind":"molecule","molecule_id":"aldehyde","caption":"Aldehyde"}],
 "connections":[{"id":"ab","from":{"item":"a"},"to":{"item":"b"},
   "arrow":"forward","above":"Oxidation"}],
 "explanation":"Illustrative transformation; conditions not specified."}]}
```

## Items and groups

- `molecule`: `molecule_id`, optional `representation:"2d"|"3d"` (default 2d).
  Use `"3d"` only when the user explicitly requests interactive 3D; it requires stored
  geometry. Optional `orientation:[yaw,pitch,zoom]`
  sets the initial orientation in radians and zoom (0.3–4). Native drawings retain
  atom selection; 3D drag rotates and wheel zooms within its fixed box.
- `text`: `text`, optionally `molecule_id`. Use for authored formulae/abbreviations.
  The viewer does not derive formula units from disconnected structures.
- `image`: `asset_id`, required descriptive `alt`, optionally `molecule_id`.
  A linked image selects the whole molecule. It does not acquire atom coordinates.
- Every item has `id`, optional `caption`, `size:[width,height]` and `position:[x,y]`.
  A molecule's default caption is its label. Empty caption suppresses it. Other
  items have no caption unless supplied. Units are logical diagram units.
- `groups:[{id,item_ids,separator:"plus"|"none",position?}]` arranges items in order.
  Each item belongs to at most one group. Nested groups are unsupported. Position
  the group rather than its children. Items, groups and connections share one ID namespace.

## Connections and layout

`connections` contain `id`, `from`, `to`, optional `arrow`, `above`, `below`, `via`.
Endpoints are `{item:"id"}` or `{group:"id"}`. An optional `anchor:[u,v]` (0–1)
attaches to a location within the target's drawing box; omission uses its boundary.
Atom/bond endpoints are not implemented.

Arrow presets: `forward` (default), `equilibrium`, `reversible`, `resonance`,
`retrosynthetic`, `blocked`. `equilibrium` uses opposing half-heads; `reversible`
uses two opposing full heads. Use `forward` for a one-way reaction, including a
separately authored return reaction. Route shape is independent of arrow meaning.
`via:[[x,y]]` gives a quadratic control point; multiple points give a polyline.
Omitted or empty `via` uses automatic routing.
Keep conditions short. Labels over 85 characters move intact to numbered notes
in the figure, including legacy step labels. Optional `explanation` retains scheme-level interpretation for agent inspection;
it is not displayed in the viewer or SVG export. Text items, captions and arrow
labels remain visible in the diagram.

Layout defaults to `{"kind":"flow","direction":"right"}`. Use `cycle` with ordered top-level item/group IDs for a ring, or `manual` with positions for every top-level item/group. Explicit positions, anchors and routes override automatic placement. Automatic layouts adapt to panel size; static previews may differ. For crowded schemes, shorten captions, split views or set positions/routes. Diagnostics identify layout problems but do not establish visual quality.

## Retained artwork and previews

Pass `assets:[{id,file}]` alongside `views` in `update_views`. SVG, PNG and WebP are retained in the report, so
later removal of the input file does not break display. Limits: 8 MiB per asset,
32 MiB per import/report, 100 assets. SVG accepts a static subset (basic shapes,
text, groups, gradients and clips); scripts, external references, embedded images,
foreign objects and unsupported CSS/XML fail with an error. Rasterize unsupported
artwork externally if needed. Do not submit image bytes in conversation.

`inspect_report(section:"assets")` returns metadata without image data.
Use diagnostics-only output for programmatic layout checks. Visual inspection is
optional unless requested; an empty warning list does not establish publication
quality. Hosts differ in SVG-resource preview.

Legacy `steps:[{from:[moleculeIds],to:[moleculeIds],label?,arrow?}]` is supported as
row shorthand and uses the same compositor. Supply steps OR items, never both;
do not mix legacy steps with groups, connections or layout.
