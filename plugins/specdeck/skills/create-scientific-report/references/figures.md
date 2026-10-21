# Figure preparation

The page is A4 with 32 pt side margins. Default spectrum width is 355 pt in single column and 256.64 pt in double column. Ask the renderer for these values with `--describe-style`; export plots at that physical width (inches = pt / 72). The same nominal export font size then has the same printed size. A figure may have a different height to suit its information; square subplots are not required.

Use vector SVG for spectra and schemes where possible, or sufficiently resolved PNG/JPEG for molecular renders. Keep axis-label, tick, legend and annotation sizes consistent across figures (defaults: 6.5, 6, 6 and 7 pt respectively); use larger text when the evidence needs it. Box spectrum axes on all four sides. Keep normal thin traces (0.65 pt default), unless a scientific or readability reason justifies a change. Do not enlarge a small export to a different print width without accounting for its text size.

Preserve source coordinates, units, sign and processing provenance. State any offsets, normalisation, clipping or display scaling. For NMR assignment reports, use the saved assignment IDs consistently on structures, spectra and tables, with teal/blue analyte and red impurity diamonds where supported. Integral direction and scaling must follow the source convention and intended display; for our descending-ppm examples the positive cumulative overlays rise left to right. Do not invent peak markers or assignments to decorate a plot.

Use black chemical bonds and labels for schemes unless colour has an explanatory role. Preserve readable, comparable bond lengths. Distinguish hypotheses from established reactions. Render 3D illustrations only when useful; reuse approved images rather than rerunning Blender for text edits.

Both layout modes use centred inline figures with captions beneath. In double column the figure container and caption occupy the column width, including molecular heroes. Molecule images may contain natural whitespace; do not distort their aspect ratio to fill the frame. Figure captions remain attached to the figure. Table titles appear above, with notes below.

The supplied example SVGs are frozen exports of the existing analysis, not a general plotting API. A future native SpecDeck export integration should accept final physical width and these style settings; this draft does not add such an MCP endpoint.
