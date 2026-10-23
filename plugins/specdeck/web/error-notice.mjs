// Render only on failure. Keep diagnostic text separate from the normal UI.
export function decodeError(value) {
  if(value?.diagnostic || value?.code && typeof value.code==='string')return value;
  const message=value?.message || String(value);
  const start=message.indexOf('{');
  if(start>=0)try {
    const parsed=JSON.parse(message.slice(start));
    if(typeof parsed.error==='string')return Object.assign(new Error(parsed.error),parsed);
  }catch {}
  return value instanceof Error ? value : new Error(message);
}
export function errorMessage(error, fallback='SpecDeck could not complete this action.') {
  const e=decodeError(error);
  return ({unsupported_report_format:'This report uses an unsupported format.',
    invalid_report:'This report contains invalid data.',invalid_report_json:'This report could not be read.',
    ENOENT:'A required report file is missing.',report_not_found:'This report is no longer available.',
    EACCES:'SpecDeck cannot access this report.',EPERM:'SpecDeck cannot access this report.',
    viewer_state_locked:'This report is busy. Try again shortly.',
    invalid_viewer_lock:'This report could not be locked for access.',
    ECONNREFUSED:'SpecDeck could not connect.',connection_closed:'SpecDeck disconnected.'})[e.code] || fallback;
}
export function showErrorNotice(container, error, {message, retry, back}={}) {
  const e=decodeError(error),document=container.ownerDocument;
  container.replaceChildren();container.hidden=false;
  const heading=document.createElement('div');heading.textContent=errorMessage(e,message);container.append(heading);
  const diagnostic=e.diagnostic || e.error || e.message;
  if(diagnostic) {
    const details=document.createElement('details'),summary=document.createElement('summary'),text=document.createElement('pre');
    summary.textContent='Technical information';text.textContent=String(diagnostic).slice(0,2000);
    details.append(summary,text);container.append(details);
  }
  for(const [label,action] of [['Retry',retry],['Back to library',back]])if(action){
    const button=document.createElement('button');button.type='button';button.className='small-button';button.textContent=label;
    button.onclick=async()=>{button.disabled=true;try{await action();container.hidden=true;}catch(next){showErrorNotice(container,next,{message,retry,back});}finally{button.disabled=false;}};
    container.append(button);
  }
}
