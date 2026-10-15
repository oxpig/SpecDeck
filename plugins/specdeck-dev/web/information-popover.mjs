export function informationPopover(document, label) {
  const button = document.createElement('button');
  button.className = 'molecule-information-button';
  button.type = 'button';
  button.textContent = 'ⓘ';
  button.title = 'Additional information';
  button.setAttribute('aria-label', 'Additional information for ' + label);
  const popup = document.createElement('div');
  popup.className = 'molecule-information-popover';
  popup.setAttribute('popover', 'auto');
  popup.setAttribute('role', 'region');
  popup.setAttribute('aria-label', 'Additional information for ' + label);
  button.popoverTargetElement = popup;
  popup.onbeforetoggle = event => {
    if (event.newState !== 'open') return;
    const rect = button.getBoundingClientRect();
    const width = Math.min(360, window.innerWidth - 16);
    popup.style.width = width + 'px';
    popup.style.left = Math.max(8, Math.min(rect.right - width, window.innerWidth - width - 8)) + 'px';
    const above = rect.top > window.innerHeight - rect.bottom;
    popup.style.top = above ? 'auto' : (rect.bottom + 6) + 'px';
    popup.style.bottom = above ? (window.innerHeight - rect.top + 6) + 'px' : 'auto';
    popup.style.maxHeight = Math.max(40, (above ? rect.top : window.innerHeight - rect.bottom) - 14) + 'px';
  };
  return {button, popup};
}
