<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/specdeck-wordmark-dark.svg">
    <img src="docs/images/specdeck-wordmark.svg" alt="SpecDeck" width="360" height="80">
  </picture>
</p>

SpecDeck is an interactive chemistry workspace for Codex and Claude Code.
Explore experimental data with your agent, compare spectra, and audit the
evidence behind molecular assignments and proposed explanations.

> [!WARNING]
> **Data privacy:** The AI interpreting your data runs on OpenAI’s or Anthropic’s
> servers. SpecDeck files and reports are stored locally on your computer, but
> information read by the agent is sent to these services for analysis. Follow your institution’s
> policies on AI use and data privacy, particularly when working with confidential
> or unpublished research.

## Install

Paste this into the **ChatGPT desktop app (Codex)** or the **Claude desktop app (Code)**:

```text
Install SpecDeck from https://github.com/oxpig/SpecDeck
```

Your agent will install SpecDeck and its dependencies. Approve any required
permissions and restart the app when prompted.

[Installation instructions for agents](docs/installation.md)

## Quick start

Use SpecDeck as you would ChatGPT or Claude: drag in your data or provide its
folder path, then ask questions.

```text
Determine the structure of this compound and assign its NMR spectra in SpecDeck.
```

```text
Do these data support the expected product, and are there any impurities?
```

```text
Compare these spectra and explain the differences between the samples.
```

Add any useful context: the reaction scheme, intended product, starting materials,
conditions, workup, or purification. Mention any questions you have, such as
unexpected peaks, impurities, or differences between samples.

## Explore a report

### Review the assignments

Your agent brings the data, proposed structures, and assignments into one
interactive report. Click a signal or atom to explore the linked evidence.

<p align="center">
  <a href="docs/images/benzoin-assignment.png">
    <img src="docs/images/benzoin-assignment.png" width="650" alt="An illustrative SpecDeck workflow showing NMR assignments and a proposed product">
  </a>
</p>

### Discuss and refine

Use the **pencil tool** to select a region, then ask your agent about it. If
something looks wrong or needs clarification, tell it what to investigate or
change.

<p align="center">
  <a href="docs/images/benzoin-selection.png">
    <img src="docs/images/benzoin-selection.png" width="650" alt="Selecting an NMR region with the pencil tool and asking the agent about its interpretation">
  </a>
</p>

> [!WARNING]
> **AI agents can make mistakes.** SpecDeck makes their work easier to review, but
> users remain responsible for checking the evidence, assessing interpretations,
> and deciding how to act on them.

## Saving and updating

Reports are saved in a local library shared by Codex and Claude Code on your
computer. You can reopen them later, and your original experimental files are
preserved.

To update SpecDeck, ask your agent, then restart the app when prompted.

## Citation

If you use SpecDeck in your research, please cite the accompanying paper.
Citation details will be added here when available.

---

[Developer guide](docs/code-map.md) · [BSD-3-Clause licence](LICENSE)
