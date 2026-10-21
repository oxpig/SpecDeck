# SpecDeck skill audit — 25 September 2026

This audit used OpenAI's [skill guidance](https://developers.openai.com/plugins/build/skills)
and the current local skill-creator instructions: precise discovery, concise
instructions, progressive disclosure and changes justified by observed behaviour.
The obsolete local skill-cleaner was removed at the user's request. None of its
recommendations were applied.

## Method

Nine execution trials used independent GPT-6 Luna Medium or GPT-6 Sol Medium
agents. Six initial trials exercised the installed plugin, two fresh agents
repeated affected cases after the permission fix, and one Sol agent tested
annotation publication. Agents received realistic requests, the relevant skill
and source paths, with isolated outputs under `/tmp/specdeck-skill-audit/`. They
could not read gallery builders or previous audit outcomes and did not edit the
product. The parent handled the shared browser, verified rendered output and
checked source correspondence. No scientific identification was requested during
these intake tests.

Separate discovery probes used catalog descriptions rather than the skill body.
For updated descriptors, fresh agents read only the replacement frontmatter to
simulate a refreshed catalog. These probes test routing decisions, not automatic
host invocation or a complete scientific analysis.

## Execution results

| Model | Task | Result and friction |
| --- | --- | --- |
| Luna Medium | IR CSV | 1,798 unchanged pairs; correct descending wavenumber; one socket-permission retry |
| Luna Medium | EPR DSC/DTA | 1,500 signed binary values; correct field coordinates; one socket-permission retry |
| Luna Medium | Edited HSQC | 2,048 × 4,096 signed grid; F2/F1 mapping correct in contours and heatmap; one socket-permission retry |
| Sol Medium | Proton plus DEPTQ | Two 65,536-point traces; negative signals preserved; one socket-permission retry |
| Sol Medium | LC–MS NPZ | Sample TIC and unchanged centroid scan; launch and live inspection each required a permission retry |
| Sol Medium | Same IR CSV | Same unchanged pairs and directions as Luna; one socket-permission retry |
| Fresh Luna Medium | IR after permission guidance | Preparation/launch about 30 seconds; no CLI failure. Agent's handoff URL omitted its final character; parent recovered the exact URL from state/server.json and verified the view |
| Fresh Sol Medium | LC–MS after permission guidance | Both channels kept separate, four views; about 90 seconds from its first recorded clock through live/coordinate checks; no failures |
| Sol Medium | Add point and region annotations | About 59 seconds; published successfully on first attempt; existing human comment and dataset fingerprint unchanged |

Timings are agent-reported and not a controlled model-speed benchmark. Clock
placement differed, some intervals include approval latency, and parent browser
work is excluded. For example, the first Luna IR final time included waiting for
the parent, so it cannot establish a speed-up ratio against the rerun. Scientific
Python was already installed; cold installation was tested separately by the
runtime integration test. No tokens-per-task claim is made from estimated call
counts.

The parent independently compared all IR/EPR signal values, both NMR traces and
the complete HSQC grid with the sources. NMR axes agreed with processed-metadata
formulas within 0.02 of one sample interval; the small difference comes from
metadata rounding (the proton OFFSET discrepancy was about 0.0000021 ppm).
LC–MS agents checked centroid values and explicitly documented their TIC sums
and selected scans. Parent browser checks covered every emitted tab, signed
signals, axis directions, annotation selection, comment creation, publication,
restart preservation and focus zoom.

## Changes supported by the trials

1. **Socket permission before execution.** Every initial launch hit the same
   sandbox restriction. The skill now specifies the local-socket permission
   mechanism on the first launch/serve or live-URL command. File-only commands
   remain separate. Both fresh execution reruns avoided these retries.
2. **Product scope and display-first discovery.** Before reading the skill, Luna
   confused this plugin with the original NMR-only canonical workflow. Explicitly
   distinguishing the plugin fixed the EPR ambiguity, but a first revision still lost the
   NMR identification route to the old analysis skill. The final description
   names raw and processed data and places display before analysis skills or
   identification. Final Luna routing selected this skill for IR, NMR
   identification and EPR, and correctly kept canonical checker, code-refactor
   and sales-CSV tasks separate. Sol also passed all six cases on the preceding
   description revision. The body states the distinction between the two
   products without disabling the original plugin.
3. **Reliable handoff information.** A correct session was launched but one
   reported URL was mistyped. Handoffs now include the state directory; the
   contract documents server.json as the authoritative URL record. The existing
   visible-browser verification requirement caught the error. This does not
   guarantee error-free model transcription.
4. **Overlapping records remain accessible.** The publication test put a human
   comment directly on an agent point. The browser previously kept selecting the
   comment. Repeated clicks now cycle overlapping point markers or overlapping
   regions; points still take priority over containing regions. A regression
   test and real browser verification cover comment → observation selection and
   region focus. No new buttons or plot styling were introduced.

No schema restriction, vendor whitelist, mandatory annotation, prescribed
integration method or chemistry checker was added. Small custom decoding scripts
were straightforward in these trials and remain an intentional part of the
agent-facing numerical-array design.

## Verification and limits

The regular suite passes 48 tests; plugin and skill validation, JavaScript syntax
checks and whitespace checks pass. The updated plugin is installed locally.
Temporary source-derived packages and audit notes remain outside Git. The audit's
servers and browser tab are closed after verification; the pre-existing user
viewer is left alone.

This is a small development audit, not proof of universal formats, guaranteed
skill selection, calibrated scientific interpretation, Windows/Linux behaviour,
or performance on large collections. Execution trials explicitly selected the
skill and shared the parent's browser. Discovery probes are complementary and
must not be presented as fully automatic end-to-end invocation tests.
