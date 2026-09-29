import {
  collectionLayout,
  schemeLayout,
  createMoleculeStage,
} from "./molecule-stage.mjs";
const NS = "http://www.w3.org/2000/svg";
const element = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const svgElement = (tag, attrs) => {
  const node = document.createElementNS(NS, tag);
  for (const [key, value] of Object.entries(attrs))
    node.setAttribute(key, value);
  return node;
};
export const isMolecularView = (view) =>
  ["molecules", "scheme"].includes(view?.kind);
export function matchesTargets(annotation, selected) {
  return (annotation.targets || []).some((t) =>
    selected.some(
      (s) =>
        s.molecule_id === t.molecule_id &&
        (!s.atom_ids ||
          !t.atom_ids ||
          s.atom_ids.some((id) => t.atom_ids.includes(id))),
    ),
  );
}

// Drawings and coordinates come from the same RDKit operation. Atom IDs refer to
// the input SMILES, never SVG path order or a browser-generated molecule graph.
export function createMoleculeViewer({
  compact,
  overview,
  onSelect,
  onEvidence,
  commentActions,
}) {
  let session,
    view,
    current,
    targets = [],
    rendered = "",
    stage,
    visible = true,
    commenting = false,
    showLinks = true,
    includeWarnings = true,
    linkedSelection = false;
  function card(id, small = false) {
    const molecule = session.molecules[id];
    const box = element("section", "molecule-card" + (small ? " compact" : ""));
    box.dataset.moleculeId = id;
    const title = element("button", "molecule-name", molecule.label);
    title.onclick = () => pick(id);
    const graphic = new DOMParser().parseFromString(
      molecule.svg,
      "image/svg+xml",
    ).documentElement;
    const svg = document.importNode(graphic, true);
    svg.removeAttribute("width");
    svg.removeAttribute("height");
    svg.classList.add("molecule-drawing");
    svg.setAttribute("role", "group");
    svg.setAttribute("aria-label", molecule.label + ": select an atom");
    const layer = svgElement("g", { class: "atom-targets" });
    for (const atom of molecule.atoms) {
      const hit = svgElement("circle", {
        cx: atom.x,
        cy: atom.y,
        r: 10,
        class: "atom-target",
        tabindex: 0,
        role: "button",
        "data-molecule-id": id,
        "data-atom-id": atom.id,
        "aria-label": `${molecule.label}: ${atom.element} ${atom.id}${atom.map_number ? ` (map ${atom.map_number})` : ""}`,
      });
      const hint = svgElement("title", {});
      hint.textContent = hit.getAttribute("aria-label");
      hit.append(hint);
      hit.onclick = () => pick(id, atom.id);
      hit.onkeydown = (event) => {
        if (["Enter", " "].includes(event.key)) {
          event.preventDefault();
          pick(id, atom.id);
        }
      };
      layer.append(hit);
    }
    svg.append(layer);
    box.append(title, svg);
    return box;
  }
  function arrow(step) {
    const box = element("div", "scheme-arrow");
    box.append(element("div", "scheme-condition", step.label || ""));
    const svg = svgElement("svg", {
      viewBox: "0 0 120 36",
      role: "img",
      "aria-label": step.arrow || "forward",
    });
    const paths =
      step.arrow === "equilibrium"
        ? ["M5 12H111L101 5", "M115 24H9L19 31"]
        : step.arrow === "reversible"
          ? ["M5 11H113M103 4L113 11L103 18", "M115 25H7M17 18L7 25L17 32"]
          : ["M5 18H113M102 10L113 18L102 26"];
    for (const d of paths)
      svg.append(
        svgElement("path", {
          d,
          fill: "none",
          stroke: "currentColor",
          "stroke-width": 1.8,
        }),
      );
    box.append(svg);
    return box;
  }
  function side(ids) {
    const box = element("div", "scheme-side");
    ids.forEach((id, i) => {
      if (i) box.append(element("span", "scheme-plus", "+"));
      box.append(card(id));
    });
    return box;
  }
  function highlight() {
    for (const root of [compact, overview]) {
      for (const atom of root.querySelectorAll(".atom-target")) {
        const selected =
          (visible || commenting) && (!linkedSelection || showLinks || commenting) &&
          targets.some(
            (t) =>
              t.molecule_id === atom.dataset.moleculeId &&
              (!t.atom_ids || t.atom_ids.includes(atom.dataset.atomId)),
          );
        const atomTarget = [
          {
            molecule_id: atom.dataset.moleculeId,
            atom_ids: [atom.dataset.atomId],
          },
        ];
        const commented =
          visible &&
          (session.comments || []).some(
            (c) =>
              c.anchor.kind === "molecule" &&
              matchesTargets({ targets: [c.anchor] }, atomTarget),
          );
        atom.classList.toggle("commented", commented);
        atom.classList.toggle("selected", selected);
        atom.setAttribute("aria-pressed", selected);
      }
    }
  }
  function renderEvidence(details) {
    details.append(
      element("div", "spectrum-compact-heading", "Molecular evidence"),
    );
    if (!visible) {
      details.append(
        element("p", "molecule-selection", "Annotations are hidden."),
      );
      return;
    }
    if (!targets.length) {
      details.append(
        element(
          "p",
          "molecule-selection",
          "Select an atom to inspect its linked annotations.",
        ),
      );
      return;
    }
    details.append(
      element(
        "p",
        "molecule-selection",
        targets
          .map(
            (t) =>
              session.molecules[t.molecule_id].label +
              (t.atom_ids ? " · " + t.atom_ids.join(", ") : ""),
          )
          .join("; "),
      ),
    );
    const links = (session.annotations || []).filter((a) =>
      (includeWarnings || a.marker?.tone !== "warning") && matchesTargets(a, targets),
    );
    if (!links.length)
      details.append(
        element("p", "molecule-selection", "No linked spectral annotations."),
      );
    for (const a of links) {
      const entry = element("section", "molecule-evidence-entry");
      entry.append(element("p", "human-comment-body", a.text));
      const dataset = session.datasets.find(
        (d) => d.id === a.anchor.dataset_id,
      );
      const coordinates = Object.entries(a.anchor.coordinates)
        .map(
          ([axis, values]) =>
            values.join(" – ") +
            (dataset?.axes[axis].unit ? " " + dataset.axes[axis].unit : ""),
        )
        .join(" · ");
      const button = element(
        "button",
        "molecule-evidence-link",
        "Show in spectrum · " + coordinates,
      );
      button.onclick = () => onEvidence(a);
      entry.append(button);
      details.append(entry);
    }
    for (const comment of session.comments || []) {
      if (
        comment.anchor.kind !== "molecule" ||
        !matchesTargets({ targets: [comment.anchor] }, targets)
      )
        continue;
      const entry = element("section", "molecule-evidence-entry");
      entry.append(
        element("div", "human-comment-title", "Human comment"),
        element("p", "human-comment-body", comment.text),
        commentActions(comment),
      );
      details.append(entry);
    }
  }

  function render() {
    const configured =
      view.molecule_ids ?? Object.keys(session.molecules || {});
    const ids = configured.length
      ? [...new Set([...configured, ...targets.map((t) => t.molecule_id)])]
      : [];
    if (!ids.includes(current)) current = ids[0];
    const signature = [
      session.revision,
      view.id,
      isMolecularView(view) ? "" : current,
      ids.join(","),
    ].join("/");
    if (signature === rendered) {
      highlight();
      return;
    }
    rendered = signature;
    compact.replaceChildren();
    stage?.destroy();
    stage = null;
    overview.replaceChildren();
    const molecular = isMolecularView(view);
    compact.hidden = molecular || !ids.length;
    compact.parentElement.classList.toggle("has-molecules", !compact.hidden);
    if (!compact.hidden) {
      const heading = element("div", "molecule-controls");
      if (ids.length > 1) {
        const selector = element("select", "molecule-selector");
        selector.setAttribute("aria-label", "Molecule beneath spectrum");
        for (const id of ids) {
          const option = element("option", "", session.molecules[id].label);
          option.value = id;
          selector.append(option);
        }
        selector.value = current;
        selector.onchange = () => {
          current = selector.value;
          render();
        };
        const change = (delta) => {
          current =
            ids[(ids.indexOf(current) + delta + ids.length) % ids.length];
          render();
        };
        for (const [text, label, delta] of [
          ["‹", "Previous molecule", -1],
          ["›", "Next molecule", 1],
        ]) {
          const button = element("button", "molecule-cycle", text);
          button.setAttribute("aria-label", label);
          button.onclick = () => change(delta);
          if (delta === -1) heading.append(button, selector);
          else heading.append(button);
        }
      }
      const structure = card(current, true);
      if (ids.length > 1)
        structure.querySelector(".molecule-name").hidden = true;
      compact.append(heading, structure);
    }
    if (molecular) {
      const scene = element("div", "");
      if (view.kind === "molecules") {
        scene.classList.add("molecule-collection");
        for (const id of view.molecule_ids) scene.append(card(id));
        stage = createMoleculeStage(overview, scene, (w, h) => {
          const size = collectionLayout(view.molecule_ids.length, w, h);
          scene.style.gridTemplateColumns = `repeat(${size.columns},360px)`;
          return size;
        });
      } else {
        scene.classList.add("molecule-scheme");
        for (const [index, step] of view.steps.entries()) {
          const row = element("section", "scheme-step");
          row.setAttribute("aria-label", `Step ${index + 1}`);
          row.append(side(step.from), arrow(step), side(step.to));
          scene.append(row);
        }
        stage = createMoleculeStage(overview, scene, (w, h) => {
          const size = schemeLayout(view.steps, w, h);
          scene.classList.toggle("stacked-sides", size.stacked);
          [...scene.children].forEach((row, i) => {
            row.style.height = size.rows[i].height + "px";
            row.style.flexBasis = size.rows[i].height + "px";
          });
          return size;
        });
      }
    }
    highlight();
  }
  function pick(id, atom) {
    current = id;
    linkedSelection = false;
    targets = [{ molecule_id: id, ...(atom ? { atom_ids: [atom] } : {}) }];
    // Updating highlights in place preserves keyboard focus on the selected atom.
    highlight();
    onSelect(targets);
  }
  return {
    update(next, nextView) {
      session = next;
      view = nextView;
      const visibleIDs =
        view.kind === "molecules"
          ? view.molecule_ids
          : view.kind === "scheme"
            ? view.steps.flatMap((s) => [...s.from, ...s.to])
            : null;
      targets = targets.filter(
        (t) =>
          session.molecules?.[t.molecule_id] &&
          (!visibleIDs || visibleIDs.includes(t.molecule_id)),
      );
      render();
    },
    selectTargets(next) {
      linkedSelection = true;
      targets = next || [];
      if (targets.length) current = targets[0].molecule_id;
      if (session && view) render();
    },
    setInteraction(options) {
      visible = options.visible;
      commenting = options.comment;
      showLinks = options.showLinks ?? true;
      includeWarnings = options.includeWarnings ?? true;
      for (const root of [compact, overview])
        root.classList.toggle("molecule-comment-mode", commenting);
      if (session) highlight();
    },
    fit: () => stage?.fit(),
    zoom: (factor) => stage?.zoom(factor),
    renderEvidence,
    get targets() {
      return targets;
    },
  };
}
