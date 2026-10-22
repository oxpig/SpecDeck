import {bindObservationReturn} from './observation-display.mjs';

let noteSequence = 0;

// Notes change only panel visibility. Evidence selection and filters stay intact.
export function renderMoleculeNotes({parent, header, evidence, headings, molecules, preview, initiallyOpen = false}) {
  const document = parent.ownerDocument;
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const svgElement = (tag, attributes) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    return node;
  };
  const notes = [];
  function show(active, focus = true) {
    preview?.reset();
    header.hidden = evidence.hidden = Boolean(active);
    for (const note of notes) {
      note.card.hidden = note !== active;
      note.button.setAttribute('aria-expanded', String(note === active));
    }
    if (focus && active) active.card.focus();
  }
  for (const [moleculeId, heading] of headings) {
    const molecule = molecules[moleculeId];
    if (!molecule?.explanation?.trim()) continue;
    const button = element('button', 'molecule-info-button');
    button.type = 'button';
    button.title = 'Molecule note';
    button.setAttribute('aria-label', 'Molecule note: ' + molecule.label);
    button.setAttribute('aria-expanded', 'false');
    const icon = svgElement('svg', {
      viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor',
      'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round',
      'aria-hidden': 'true', focusable: 'false',
    });
    icon.append(svgElement('circle', {cx: 12, cy: 12, r: 10}), svgElement('path', {d: 'M12 16v-4 M12 8h.01'}));
    button.append(icon);
    const card = element('section', 'spectrum-detail-view spectrum-compact-inspector observation-card molecule-note-card');
    card.id = 'molecule-note-' + ++noteSequence;
    card.hidden = true;
    const title = element('header', 'spectrum-compact-header');
    title.append(element('span', 'spectrum-compact-heading agent-observation-title', molecule.label));
    card.append(title, element('p', 'observation-body', molecule.explanation));
    button.setAttribute('aria-controls', card.id);
    const close = () => { show(null); button.focus(); };
    bindObservationReturn(card, 'Return to evidence', close);
    const activate = card.onkeydown;
    card.onkeydown = event => {
      if (event.key === 'Escape') { event.preventDefault(); close(); }
      else activate(event);
    };
    const note = {button, card};
    button.onclick = () => show(note);
    notes.push(note);
    heading.append(button);
    parent.append(card);
  }
  if (initiallyOpen && notes.length) show(notes[0], false);
}
