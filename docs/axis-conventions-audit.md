# Axis direction audit — 25 September 2026

The reported NOESY diagonal was reversed because the contract explicitly told
agents to use ascending y for 2D NMR, and the development importer imposed that
setting on every dataset. The generic screen transform correctly followed this
incorrect presentation instruction. The original browser smoke checks confirmed
loading but failed to catch this scientific display error.

## Findings and changes

- Conventional 2D chemical-shift NMR uses high ppm at the left and bottom. The
  previous instruction placed high ppm at the top. Corrected for NOESY, COSY,
  HSQC, HMBC and the NMRPipe example, for both contour and heatmap rendering.
- The CD fixture also incorrectly displayed wavelength decreasing to the right.
  It now increases to the right, as do the UV/Vis fixtures.
- 1D NMR and IR wavenumber already used descending x. Their signed intensity
  axes remain ascending. Mass, retention time, FID time, CV and impedance retain
  their existing axis directions and numerical values. J-resolved keeps its
  independent Hz dimension ascending while its chemical-shift dimension descends.
- No evidence was found of a transpose or coordinate/sample mismatch in the
  NOESY display path. For its 18 strongest local column maxima, the largest
  absolute x/y difference was 0.03361 ppm and the median difference -0.00118 ppm.
  The indirect grid spacing is 0.06228 ppm, versus 0.00779 ppm directly. These
  differences are around the grid's sampling resolution; they are not proof of
  absolute referencing or phase-sensitive reconstruction. The magnitude-preview
  qualification remains. No numerical shift or matrix reversal was applied.

## Where the convention belongs

At dataset preparation, the agent identifies each physical axis using optional,
open `axes.<axis>.quantity` metadata. `nmr_chemical_shift` and `ir_wavenumber`
select descending defaults. Other or unspecified quantities select ascending.
This is not inferred from tab text, storage order or units alone: ppm may be a
concentration, and Hz does not distinguish a J dimension from an EIS frequency.
The agent can explicitly set either view direction for other conventions or a
user-requested alternative. Conflicting overlay defaults require an explicit
choice, so changing series order cannot silently change the plot orientation.

The package loader resolves defaults once and exposes them through `inspect`
and HTTP metadata. The browser and its print output consume those same resolved
settings. Drawing and inverse point/region selection share tested coordinate
helpers. No array sorting, sign changes, intensity inversion, re-referencing or
changes to dataset identity occur when a display direction is changed.

The skill contains a short preparation and visual-verification instruction;
its contract holds the convention table and processing caveats. This follows
[OpenAI's skill guidance](https://developers.openai.com/plugins/build/skills):
keep the skill focused, put detailed guidance in references, use code for
reliable repeated computation, and test representative outputs. A new MCP
server is not needed for this presentation fix.

Scientific references:
[nmrglue's 2D example](https://nmrglue.readthedocs.io/en/latest/examples/plot_2d_spectrum.html)
sets both ppm limits descending;
[Oxford's 2D processing guide](https://nmr.chem.ox.ac.uk/files/2dacquisitionandprocessingpdf)
describes F2/F1 layout and NOESY/edited-HSQC phase-sensitive processing.

## Verification

- Twelve Node tests pass, including new checks for ascending/descending storage
  independently on both grid dimensions, physical placement of diagonal contours,
  signed traces, explicit overrides, mixed J-resolved axes, concentration in ppm,
  unknown quantities, and inverse coordinates on zoomed/logarithmic axes.
- The rebuilt 28-dataset real-data gallery has exactly the same numerical arrays
  as before. Only metadata and display conventions changed.
- The existing persistent gallery was corrected using view settings only. All
  28 dataset fingerprints and the existing human comment were preserved.
- An independent Luna Medium agent used only the skill, contract and CLI to
  prepare five synthetic experiment types. It correctly obtained descending
  ppm/ppm axes, descending DEPT and IR x, ascending CD wavelength, and a mixed
  ppm/Hz J-resolved view, with a known diagonal point observation.
- Browser checks confirmed the corrected NOESY diagonal in contour and heatmap
  views, correct HSQC orientation with signed contours, ascending CD wavelength,
  descending IR wavenumber and a negative DEPT peak below zero. Box zoom retained
  NOESY heatmap/comment alignment. A comment placed on the visible diagonal peak
  returned x=7.04442 and y=7.06335 ppm; the CLI readback retained those coordinates.

The runtime cannot validate a scientifically incorrect coordinate array merely
from its shape. Importers still need to establish sample correspondence,
quadrature/FFT conventions and reference calibration. The skill now explicitly
requires checks against metadata or known features without forcing the data to
fit an expected diagonal or molecular hypothesis.
