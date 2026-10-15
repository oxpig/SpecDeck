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
