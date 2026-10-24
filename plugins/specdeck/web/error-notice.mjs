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
  return ({report_upgrade_required:'This report needs upgrading before it can be opened.',
    library_upgrade_required:'The library folder index needs upgrading before changes can be saved.',
    library_upgrade_incomplete:'A library upgrade is in progress or needs recovery.',
    unsupported_report_format:'This report requires a format migration before it can be opened.',
    unsupported_report_schema:'This report uses an unsupported schema. Update SpecDeck or migrate the report.',
    unsupported_organization_format:'This library requires an update or migration before it can be used.',
    invalid_organization:'Library organisation could not be read safely. No changes were made.',
    invalid_report:'This report contains invalid data.',invalid_report_json:'This report could not be read.',
    ENOENT:'A required report file is missing.',report_not_found:'This report is no longer available.',
    EACCES:'SpecDeck cannot access this report.',EPERM:'SpecDeck cannot access this report.',
    viewer_state_locked:'This report is busy. Try again shortly.',
    invalid_viewer_lock:'This report could not be locked for access.',
    ECONNREFUSED:'SpecDeck could not connect.',connection_closed:'SpecDeck disconnected.'})[e.code] || fallback;
}
// Resource reads reject old revisions to avoid mixing data from two report versions.
// Match the specific read failure, not generic revision conflicts from edits.
export function isReportUpdate(error) {
  const e=decodeError(error);
  return (e.error || e.message)==='Report changed while loading data; refresh the view';
}
export function clearUpdateNotice(container) {
  if(container.dataset.noticeKind==='update')container.hidden=true;
}
export function showErrorNotice(container, error, {message, retry, back}={}) {
  const e=decodeError(error),document=container.ownerDocument;
  container.replaceChildren();container.hidden=false;
  const updated=isReportUpdate(e);
  container.dataset.noticeKind=updated?'update':'error';
  container.setAttribute('role',updated?'status':'alert');
  if(updated) {
    const prompt=document.createElement(retry?'button':'div');
    prompt.textContent=retry?'Report updated — click to refresh.':'Report updated.';
    if(retry){
      prompt.type='button';prompt.className='report-update-refresh';
      prompt.onclick=async()=>{prompt.disabled=true;try{await retry();container.hidden=true;}catch(next){showErrorNotice(container,next,{message,retry,back});}finally{prompt.disabled=false;}};
    }
    container.append(prompt);return;
  }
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
