// Render semantic fields directly; line breaks never change their role.
export function observationText(document, observation, className, tag = 'p') {
  const body = document.createElement(tag);
  body.className = className;
  const summary = document.createElement('strong');
  summary.textContent = observation.text;
  body.append(summary);
  if (observation.explanation) {
    const explanation = document.createElement('span');
    explanation.className = 'observation-explanation';
    explanation.textContent = observation.explanation;
    body.append(explanation);
  }
  return body;
}

// A broad return target, while retaining normal text selection and copying.
export function bindObservationReturn(card, label, onReturn) {
  card.tabIndex = 0;
  card.setAttribute('role', 'button');
  card.title = label;
  let start, dragged = false;
  card.onpointerdown = event => {start = {x: event.clientX, y: event.clientY}; dragged = false;};
  card.onpointermove = event => {
    if (start && event.buttons && Math.hypot(event.clientX - start.x, event.clientY - start.y) > 4) dragged = true;
  };
  card.onpointercancel = () => {start = null; dragged = true;};
  card.onclick = () => {
    const selection = card.ownerDocument.getSelection();
    const selectingText = selection && !selection.isCollapsed &&
      (card.contains(selection.anchorNode) || card.contains(selection.focusNode));
    if (!dragged && !selectingText) onReturn();
    start = null;
  };
  card.onkeydown = event => {
    if (event.target === card && (event.key === 'Enter' || event.key === ' ')) {
      event.preventDefault();
      if (!event.repeat) onReturn();
    }
  };
}

// Keep visible and hidden evidence summaries aligned across every view type.
export function evidenceSummary(document, {title, prompt, summary, summaryTitle, visible, onShow}) {
  const element = (tag, className, text) => {
    const node = document.createElement(tag);
    node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const empty = element('section', 'spectrum-inspector-empty');
  const note = element('div', 'spectrum-inspector-empty-note spectrum-inspector-empty-status');
  const instruction = element('span', '', prompt);
  note.append(instruction);
  if (!visible) {
    // Retain the normal prompt's wrapped height while showing the hidden status.
    instruction.style.visibility = 'hidden';
    instruction.setAttribute('aria-hidden', 'true');
    note.append(element('span', '', 'Annotations are currently hidden from view.'));
  }
  const footer = element('div', 'spectrum-inspector-empty-footer');
  if (visible) {
    if (summary) {
      const count = element('div', 'spectrum-inspector-empty-count', summary);
      if (summaryTitle) count.title = summaryTitle;
      footer.append(count);
    }
  } else {
    const show = element('button', 'evidence-action', 'Show annotations');
    show.type = 'button';
    show.onclick = onShow;
    footer.append(show);
  }
  empty.append(element('div', 'spectrum-inspector-empty-title', title), note, footer);
  return empty;
}
