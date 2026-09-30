import iconURL from '../assets/specdeck-icon.png';
import { App, applyHostStyleVariables } from '@modelcontextprotocol/ext-apps';
import { configureTransport } from './transport.mjs';
import { createNativeTransport } from './native-transport.mjs';
const $ = id => document.getElementById(id);
const app = new App({name:'SpecDeck',version:'0.1.0'}, {});
let viewer, initial, ready = false, selecting = Promise.resolve();
function fail(error) {
  const notice = $('nativeError');
  notice.textContent = error.message || String(error);
  notice.hidden = false;
}
const transport=createNativeTransport(app, {
  icon: {src: iconURL, mimeType: 'image/png', sizes: ['128x128']},
  status:message => {
    $('nativeError').textContent = message;
    $('nativeError').hidden = !message;
  },
  selectionCleared:() => viewer?.clearChatSelection(),
});
configureTransport(transport);
function hostContext(context) {
  if(context?.styles?.variables) applyHostStyleVariables(context.styles.variables);
  transport.hostContext(context);
}
app.onhostcontextchanged=hostContext;
app.ontoolresult=result => {
  if(result.isError) {fail(new Error(result.content?.[0]?.text || 'Could not open SpecDeck')); return;}
  initial=result.structuredContent?.result;
  if(ready) void display(initial).catch(fail);
};
app.onteardown=async () => {await transport.dispose();return {};};
async function showReports(result) {
  const listing=result?.reports ? result : await transport.list();
  const container=$('reportList');container.replaceChildren();
  for(const report of listing.reports) {
    const button=document.createElement('button');button.className='report-card';
    button.textContent=report.title;button.onclick=()=>void activate(report.report_id).catch(fail);
    container.append(button);
  }
  $('emptyLibrary').hidden=listing.reports.length>0;
  $('nativeHome').hidden=false;
  $('nativeStatus').textContent='Choose a saved report.';
  document.querySelector('.app-shell').hidden=true;
  // Paged library, not an unbounded list of report summaries.
  let offset=listing.reports.length;
  if(offset<listing.total) {
    const more=document.createElement('button');more.textContent='More reports';more.className='small-button';
    more.onclick=async()=>{try {const next=await transport.list({offset,limit:50});for(const r of next.reports){const b=document.createElement('button');b.className='report-card';b.textContent=r.title;b.onclick=()=>void activate(r.report_id).catch(fail);container.insertBefore(b,more);}offset+=next.reports.length;more.hidden=offset>=next.total;}catch(e){fail(e);}};
    container.append(more);
  }
}
async function activate(id) {
  selecting=selecting.catch(()=>{}).then(async()=>{
    $('nativeStatus').textContent='Opening report…';
    $('nativeError').hidden=true;
    await transport.activate(id);
    $('nativeHome').hidden=true;
    document.querySelector('.app-shell').hidden=false;
    if(viewer) await viewer.reloadReport();
    else viewer=await import('./app.mjs');
    if (app.getHostCapabilities()?.updateModelContext) {
      $('commentModeButton').title = 'Select a point or region for chat; optionally save a comment';
      $('commentModeButton').setAttribute('aria-label', 'Select data for chat or comment');
    } else {
      fail(new Error('This host does not support selection context. Saved comments remain available to the agent.'));
    }
  });
  return selecting;
}
async function display(value) {
  if(value?.file) {
    $('nativeStatus').textContent='Loading experimental file…';
    const response=await app.callServerTool({name:'viewer_open_file',arguments:{file:value.file}});
    if(response.isError) {
      let problem;
      try { problem=JSON.parse(response.content?.find(c=>c.type==='text')?.text); } catch {}
      throw new Error([problem?.error ?? 'Could not open experimental file.',problem?.recovery].filter(Boolean).join(' '));
    }
    const loaded=response.structuredContent?.result;
    if(!loaded?.report_id) throw new Error('The file loader returned no report.');
    await activate(loaded.report_id);
    if(loaded.warnings?.length) fail(new Error(loaded.warnings.join(' ')));
  }
  else if(value?.report_id) await activate(value.report_id);
  else await showReports(value);
}
$('refreshLibrary').onclick=()=>void showReports().catch(fail);
transport.chooseDraft = drafts => new Promise(resolve=>{
  const dialog=$('draftRecovery'), list=$('draftList');list.replaceChildren();
  for(const draft of drafts) {
    const b=document.createElement('button');b.className='report-card';b.textContent=draft.text.slice(0,180);
    b.onclick=()=>{dialog.close();resolve(draft);};list.append(b);
  }
  $('skipDraft').onclick=()=>{dialog.close();resolve(null);};
  dialog.oncancel=()=>resolve(null);dialog.showModal();
});
try {
  await app.connect();hostContext(app.getHostContext());
  if(!app.getHostCapabilities()?.serverResources || !app.getHostCapabilities()?.serverTools)
    throw new Error('This host does not provide the MCP resources and tools required by the SpecDeck viewer. The report is still accessible through agent tools.');
  ready=true;
  if(initial) await display(initial);
  else $('nativeStatus').textContent='Waiting for the report…';
} catch(e) {fail(e);}
