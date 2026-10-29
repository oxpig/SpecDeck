# Characterisation report

A characterisation report presents the full assignment of one molecule, the primary analyte of a sample of moderate
or better purity. It suits structure elucidations and assignments where one compound dominates. A mixture, a reaction
monitoring study or a sample with several comparable components needs a narrative report instead.

## Before writing

1. **Export** the saved report with `export_report` into `<workspace>/export`.
2. **Confirm referencing.** Check NMR referencing against a reliable reference signal. If correction is needed, follow the analysis guidance, update SpecDeck, and re-export; do not correct shifts only in the text.
3. **Choose the numbering.** Use the conventional numbering of the parent ring system (e.g. indole 1–7a). Number
   side chains by convention (α, β) and substituent groups with primes (1′, 2′ for the ester; 1″, 2″ for the
   acetyl). Equivalent positions share a number (2/6, 3/5; one number for the three methyls of a CMe₃ or SiMe₃).
   Use the same numbers in the structure, the table, the paragraph, the figure labels and the text.

## Page 1

The first page carries the result: the compound card, the summary, Table 1 and the two 1D spectra.

- **Title.** `Characterisation of <short name> (<sample ID>)`, on one line. A longer title wraps and shifts the
  whole page.
- **Compound card** (the template's `lead`). The numbered structure on the left; on the right the characterisation
  paragraph. Its caption states the numbering scheme and, for a stereocentre, whether configuration was determined.
- **Summary** (section 1, in the left column). Three or four sentences of prose: identity and the evidence that
  establishes it, purity in one phrase, anything resolved but unidentified, and any conclusion the data cannot
  reach (e.g. configuration). No table.
- **Table 1** at the top of the right column; **¹H** (full range) at the foot of the left column; **¹³C** at the foot
  of the right column.

### Characterisation paragraph

Standard Supporting Information form, in this order. Include only data that exist; never write "not measured" or
leave placeholders.

```
**<Compound name> (<sample ID>).** ¹H NMR (<frequency> MHz, <solvent>) δ <shift> (<multiplicity>, J = <coupling> Hz, <nH>, <position>), … ¹³C NMR (<frequency> MHz, <solvent>) δ <shift> (<position>), … HRMS (<ionisation>) m/z: <ion> calcd for <formula> <mass>; found <mass>.
```

¹H: δ to two decimals, multiplicity, J to one decimal, nH, position. Ranges for unresolved multiplets
(2.00 – 1.93). ¹³C: δ to two decimals with the position. Rotation, mp, IR and Rf follow HRMS when measured.

### Table 1: natural-product format

| position | δC, type | δH, mult. (J in Hz) | HMBC<sup>a</sup> |
| --- | --- | --- | --- |
| 2 | 123.6, CH | 7.16, d (2.2) | 3a, 7a |
| β | 27.1, CH₂ | 3.15, dd (14.5, 5.8) \ 3.03, dd (14.5, 8.4) | 2, 3, 3a \ 3, 1′ |

- One row per position, in numbering order; exchangeable protons (NH, OH) get their own rows.
- δC to one decimal with the carbon type from DEPT or edited HSQC; δH to two decimals, multiplicity, J in brackets;
  no nH. Leave cells empty where there is no value.
- One column per 2D experiment acquired (COSY, HMBC, NOESY/ROESY). Omit columns for experiments not run.
- Caption: `NMR spectroscopic data for <name> (numbering in Fig. 1).` Note: solvent, temperature, fields,
  referencing, the source of carbon types, what the HMBC column lists, and a lettered footnote for every assignment
  that rests on thin evidence (close shifts, interchangeable positions, connectivity inferred from couplings).

## How the structure was established

Section 2 argues the assignment in the order a chemist checks it, in short subsections that each cite their figure:

1. **Counting the parts.** ¹H: all protons, integrals against a well-resolved reference, exchangeable protons, the
   diagnostic singlets. ¹³C: all carbons and their types; how similar groups (two carbonyls) are distinguished.
2. **Fragments.** One subsection per ring or chain: multiplicities, couplings and HSQC pairing, with ¹H expansions
   of dense regions.
3. **Connectivity.** The HMBC correlations that join the fragments, and how the close assignments are resolved.
4. **Mass spectrometry.** The main LC peak, the ions with ppm errors (Table 2), the isotope pattern in one sentence,
   and any resolved minor component.

Write enough to fill the columns; real content (how a pair of signals is told apart) is better than white space.

**Sample composition.** Residual solvent and traces need one phrase in the summary or MS paragraph. A prominent
additional species that has been characterised gets its own subsection, with its assignment and a small table.

**Experimental** (last section). One paragraph: what was done. Solvent, temperature, fields, pulse programmes,
scans, relaxation delay, HMBC delay; MS ionisation and calibration. Do not list what was not done. Put a
limitation that affects a conclusion where that conclusion is drawn (summary, caption, MS text), not here.

## Figures

All figures come from saved views (`scripts/pdf figures`), at the column width (90.5 mm), with the shared 1D and 2D
heights. Then add labels and check the previews.

| Figure | Rules |
| --- | --- |
| Structure | SpecDeck’s saved depiction with assignment labels, using the packaged molecule command; bond length 17 pt |
| ¹H, full range | Integrals hidden by default. SpecDeck diamonds kept; atom-number labels above them; one label for a dense cluster ("2, 4–7"); solvent and water in grey |
| ¹³C | Same height as ¹H. Optionally split the axis when a region is crowded (carbonyl/aromatic and aliphatic panels); solvent in grey |
| ¹H expansions | Lettered panels for each dense region, each scaled to its signals |
| HSQC, HMBC | Split windows by region where useful. Diamonds hidden by default for assignment figures; show them when they help communicate other observations. Labels on leader lines: the position number for HSQC, `H-x/C-y` pairs for the diagnostic HMBC correlations only; the table lists the rest |
| LC (EIC/TIC) | Legend inside the plot by default; place it outside if it obscures data; series labelled as `[M+H]⁺, m/z …`; keep the saved scaling (copy the saved series and change only the labels) |
| Mass spectrum | Ion labels directly above their diamonds, staggered where they would collide |

Captions start with what the figure is (`¹H NMR spectrum (400 MHz, DMSO-d₆), full range.`) and state any display
treatment: windows, scaling, contour levels.

### Labels

```sh
sh <plugin>/scripts/pdf molecules export <molecule-id> --numbering numbering.json --bond 17 --out figs
sh <plugin>/scripts/pdf figures figures.json
sh <plugin>/scripts/pdf build report.typ
```

Set `numbering.json` to `{"molecule":"<molecule-id>","labels":{"a2":"2","a3":"3"}}`, using the saved atom IDs and chosen assignment labels. Add `offsets_mm` only where labels need repositioning; see [molecule figures](molecules.md). The command writes `figs/<molecule-id>.svg`.

Define spectrum labels, leader lines, and legend placement in `figures.json`; see [spectrum figures](figures.md) for the configuration. Re-render after changing labels or figure settings. The exporter places labels without changing the underlying data. Check the previews and adjust positions or panel windows where labels clash or clip.

## Layout and checking

- Build, then look at every page. Typst places floating figures, so check:
  - figures are numbered in reading order (left column before right);
  - no column ends in a short sliver of text between a float and the page foot (Typst keeps at least two lines);
  - no blank column bottoms, especially bottom-left of page 1.
- Levers, in order: which figures float (`placement: auto`) and which stay inline; equal small changes to the 1D
  heights so a float fills its column exactly; a sentence of real content; moving a one-off value (isotope pattern)
  from a table into the text.
- Two pages suit a compound with ¹H, ¹³C, HSQC, HMBC and LC–MS. Use more pages when the evidence needs them; never
  cut evidence to save a page.

## Known limitations

- Diamonds are drawn at the heights saved with each observation and can sit below a peak top.
- The label and legend tools are post-processing scripts; they depend on the exporter's SVG structure.
- Axis offsets are not supported by the exporter, so off-reference data must be fixed in SpecDeck.
