import {configureTransport} from './transport.mjs';
import {createOfflineTransport} from './offline-transport.mjs';
// Header controls are independent of report decoding and the shared viewer.
const dialog=document.getElementById('reportAboutDialog');
document.getElementById('reportAboutOpen').addEventListener('click',()=>dialog.showModal());
document.getElementById('reportAboutClose').addEventListener('click',()=>dialog.close());
dialog.addEventListener('click',event=>{
  if(event.target!==dialog)return;
  const rect=dialog.getBoundingClientRect();
  if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
});
try {
  const payload=JSON.parse(document.getElementById('specdeck-snapshot').textContent);
  const transport=await createOfflineTransport(payload);
  configureTransport(transport);
  const viewer=await import('./app.mjs');
  await viewer.initialLoad;
  if(payload.view_id)await viewer.focusDestination({report_id:transport.state.report_id??transport.state.revision.slice(0,24),view_id:payload.view_id});
} catch(error) {
  const notice=document.getElementById('errorBanner');
  notice.hidden=false;notice.textContent='Could not open this report: '+error.message;
}
