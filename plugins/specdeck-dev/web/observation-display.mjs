// Shared by spectral and molecular inspectors. Never interpret authored text as HTML.
export function appendObservationDetails(parent, observation, {force = false} = {}) {
  if (!observation.details && !force) return null;
  const document = parent.ownerDocument;
  const disclosure = document.createElement('details');
  disclosure.className = 'observation-details';
  const heading = document.createElement('summary');
  heading.textContent = 'Details';
  disclosure.append(heading);
  if (observation.details) {
    const body = document.createElement('p');
    body.className = 'observation-body';
    body.textContent = observation.details;
    disclosure.append(body);
  }
  parent.append(disclosure);
  return disclosure;
}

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
