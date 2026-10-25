<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/images/specdeck-wordmark-dark.svg">
    <img src="docs/images/specdeck-wordmark.svg" alt="SpecDeck" width="360" height="80">
  </picture>
</p>

<p align="center"><strong>Interpret experimental data with your AI assistant.</strong></p>

SpecDeck is an interactive chemistry workspace for Codex and Claude Code.
Explore experimental data with your agent, compare spectra, and audit the
evidence behind molecular assignments and proposed explanations.

![An illustrative SpecDeck workflow showing NMR assignments and a proposed product](docs/images/benzoin-assignment.png)

*An illustrative workflow: review spectral assignments and the proposed product with your agent.*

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

Explore the report with your agent. Click a signal or atom, or select a region
with the **pencil tool**, then ask about it in chat. Your agent can explain an
assignment, investigate alternatives, or update the report.
If you spot an error or need clarification, select the relevant part and tell
your agent what to check or change.

![Selecting an NMR region with the pencil tool and asking the agent about its interpretation](docs/images/benzoin-selection.png)

*Select a region with the pencil tool and ask your agent what it tells you.*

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
