---
name: comprehensive-nmr-analysis
description: Comprehensively elucidate and assign an NMR sample in SpecDeck2, covering all resonances and components, including analytes, solvents and impurities. Use for full sample analysis, complete structure elucidation or full assignment; not for preliminary identification, focused checks or display-only requests.
---

# Comprehensive NMR analysis

Analyse the supplied experimental data to establish sample components and their resonance assignments as fully as the evidence permits. Explicit user scope and constraints take precedence.

Use the bundled [viewer skill](../view-spectral-data/SKILL.md) for display-first loading, scientific runtime and incremental publication.

## Required outcome

- Account for every discernible signal across every supplied spectrum, including analytes, solvents, impurities and unresolved features. Publish an observation in each spectrum where a signal occurs, even when its identity is already known from another spectrum. Multiplets and coherent artifact regions may be grouped; do not count noise fluctuations as separate resonances.
- Record measured chemical shifts and, for 1D signals, resolved line positions, line shape/multiplicity, widths, supported coupling measurements and useful integrals. Fit line shapes where the data support reliable estimation; NMR-ESPy is available, but the method must suit the data. Distinguish measured line spacings, fitted parameters and inferred proton counts; record overlap or resolution limits rather than inventing measurements.
- Link NMR observations through shared resonances (stored as entities) and assign them to supported component atoms or groups. Preserve unassigned resonances and explicit ambiguity, including unresolved stereospecific assignments. Document reference offsets or condition-dependent shifts rather than forcing coordinates to agree. See [evidence representation](../view-spectral-data/references/evidence.md) when encoding links.
- Investigate the structures of minor components as well as the main analyte. Show supported solvent and impurity structures and assignments in the viewer; label tentative identities and leave insufficiently constrained components unidentified.
- Before describing the analysis as complete, reconcile the observed signals with the published evidence in every spectrum. Report unaccounted regions, unresolved structures/assignments and unavailable measurements explicitly. Annotation counts alone do not establish completeness. Deliver a concise account of identified components, evidence, uncertainty and remaining gaps.

Choose methods and investigation order appropriate to the data. Complete signal accounting does not guarantee unique structures: pursue unresolved evidence, then state what prevents resolution and what additional evidence would help.
