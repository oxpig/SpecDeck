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
