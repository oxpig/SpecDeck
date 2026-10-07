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
  selectionChanged:values => viewer?.setChatSelection(values),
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
  const value = initial;
  if(ready) void navigate(() => display(value)).catch(fail);
};
app.onteardown=async () => {await transport.dispose();return {};};
function navigate(action) {
  selecting = selecting.catch(() => {}).then(action);
  return selecting;
}
function reportButton(report) {
  const button = document.createElement('button');
  button.className = 'report-card';
  button.textContent = report.title;
  button.onclick = () => void navigate(() => activate(report.report_id)).catch(fail);
  return button;
}
async function showReports(result) {
  const listing=result?.reports ? result : await transport.list();
  if (viewer) await transport.pause();
  const container=$('reportList');container.replaceChildren();
  for (const report of listing.reports) container.append(reportButton(report));
  $('emptyLibrary').hidden=listing.reports.length>0;
  $('nativeError').hidden=true;
  $('nativeHome').hidden=false;
  $('nativeStatus').textContent='Choose a saved report.';
  document.querySelector('.app-shell').hidden=true;
  // Paged library, not an unbounded list of report summaries.
  let offset=listing.reports.length;
  if(offset<listing.total) {
    const more=document.createElement('button');more.textContent='More reports';more.className='small-button';
    more.onclick = async () => {
      more.disabled = true;
      try {
        const next = await transport.list({offset, limit: 50});
        for (const report of next.reports) container.insertBefore(reportButton(report), more);
        offset += next.reports.length;
        more.hidden = offset >= next.total;
      } catch (error) { fail(error); }
      finally { more.disabled = false; }
    };
    container.append(more);
  }
}
async function activate(id) {
  $('nativeStatus').textContent='Opening report…';
  $('nativeError').hidden=true;
  await transport.activate(id);
  $('nativeHome').hidden=true;
  $('reportLibraryButton').hidden=false;
  document.querySelector('.app-shell').hidden=false;
  if(viewer) await viewer.reloadReport();
  else viewer=await import('./app.mjs');
  if (app.getHostCapabilities()?.updateModelContext) {
    $('commentModeButton').title = 'Collect diamonds, points or regions for chat; optionally save a comment';
    $('commentModeButton').setAttribute('aria-label', 'Select data for chat or comment');
  } else {
    fail(new Error('This host does not support selection context. Saved comments remain available to the agent.'));
  }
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
async function openLibrary() {
  const buttons=[$('reportLibraryButton'), $('refreshLibrary')];
  for (const button of buttons) button.disabled=true;
  try {
    await navigate(async () => {
      await showReports();
      for (const button of buttons) button.disabled=false;
      document.querySelector('#reportList button, #refreshLibrary').focus();
    });
  } catch(error) {fail(error);}
  finally {for (const button of buttons) button.disabled=false;}
}
$('reportLibraryButton').onclick=openLibrary;
$('refreshLibrary').onclick=openLibrary;
transport.chooseDraft = drafts => new Promise(resolve=>{
  transport.cancelDraftChoice?.();
  const dialog=$('draftRecovery'), list=$('draftList');list.replaceChildren();
  const finish = value => {
    transport.cancelDraftChoice = undefined;
    dialog.close();
    resolve(value);
  };
  transport.cancelDraftChoice = () => finish(null);
  for(const draft of drafts) {
    const b=document.createElement('button');b.className='report-card';b.textContent=draft.text.slice(0,180);
    b.onclick=()=>finish(draft);list.append(b);
  }
  $('skipDraft').onclick=()=>finish(null);
  dialog.oncancel=()=>finish(null);dialog.showModal();
});
try {
  await app.connect();hostContext(app.getHostContext());
  if(!app.getHostCapabilities()?.serverResources || !app.getHostCapabilities()?.serverTools)
    throw new Error('This host does not provide the MCP resources and tools required by the SpecDeck viewer. The report is still accessible through agent tools.');
  ready=true;
  if(initial) await navigate(() => display(initial));
  else $('nativeStatus').textContent='Waiting for the report…';
} catch(e) {fail(e);}
