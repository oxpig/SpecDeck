// HTML-export presentation only. The shared viewer keeps its own layout and styles.
const escapeHTML = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const paragraphs = text => String(text ?? '').split(/\n\s*\n/).filter(Boolean).map(p => '<p>'+escapeHTML(p)+'</p>').join('');
export const exportHeaderStyle = `<style>
/* The viewer's existing styles and tab strip are untouched. */
.app-shell{grid-template-rows:auto minmax(0,1fr)}
.export-banner{min-width:0;background:var(--panel);font-family:var(--ui-font-family)}
.export-topbar{height:36px;padding:0 22px;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid var(--border);gap:12px}
.offline-brand{flex:none;display:inline-flex;align-items:center;gap:7px;color:var(--text);font:600 15px/20px var(--ui-font-family);white-space:nowrap}
.offline-brand svg{display:block;flex:none;width:12px;height:12px;color:var(--analyte-text)}
.offline-info{flex:none;position:relative;z-index:10;margin-left:8px;font:400 12px/22px var(--ui-font-family)}
.offline-info summary{cursor:pointer;list-style:none;border:1px solid var(--border-strong);border-radius:12px;padding:0 8px;background:transparent;color:var(--color-text-secondary, #666);white-space:nowrap}
.offline-info summary::-webkit-details-marker{display:none}
.offline-info summary:hover{color:var(--text)}
:root[data-theme="dark"] .offline-info summary{color:var(--color-text-secondary, #b4b4b4)}
.offline-info p{position:absolute;right:0;top:100%;margin:8px 0 0;width:min(390px,calc(100vw - 44px));padding:12px;background:var(--panel);color:var(--text);border:1px solid var(--border);border-radius:8px;box-shadow:0 3px 12px #0001;font:12px/1.5 var(--ui-font-family)}
.export-title-separator{color:var(--muted);font-size:14px;flex:none}
.export-report-heading{display:flex;flex:1;align-items:center;gap:7px;min-width:0;padding:0}
.export-report-heading h1{margin:0;min-width:0;font:400 13px/20px var(--ui-font-family);color:var(--muted);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.report-about-trigger{display:inline-flex;flex:none;align-self:center;margin:0;padding:0;border:0;background:none;color:var(--muted);cursor:pointer}
.report-about-trigger svg{width:15px;height:15px}
.export-report-heading .report-about-trigger{transform:none}
.export-report-heading .report-about-trigger:focus-visible{outline-width:1px}
.report-about-trigger:hover{color:var(--text)}
.report-about-trigger:focus-visible,.offline-info summary:focus-visible,.report-about-close:focus-visible{outline:2px solid var(--analyte-text);outline-offset:3px;border-radius:3px}
.report-about-dialog{width:min(720px,calc(100vw - 32px));max-height:calc(100dvh - 48px);padding:0;margin:auto;border:1px solid var(--border-strong);border-radius:12px;background:var(--panel);color:var(--text);box-shadow:0 12px 48px #0003;overflow:auto;font-family:var(--ui-font-family)}
.report-about-dialog::backdrop{background:#0005}
.report-about-top{display:flex;align-items:center;justify-content:space-between;gap:12px;position:sticky;top:0;padding:15px 24px;background:var(--panel);border-bottom:1px solid var(--border);z-index:1}
.report-about-top span{font-size:12px;font-weight:600;color:var(--muted)}
.report-about-close{border:1px solid var(--border-strong);border-radius:6px;padding:4px 10px;color:var(--text);background:var(--panel);font-size:12px;cursor:pointer}
.report-about-content{padding:22px 24px 26px;font-size:14px;line-height:1.55;overflow-wrap:anywhere}
.report-about-content h1{font-size:22px;line-height:1.3;letter-spacing:-.35px;margin:0 0 20px;font-weight:650}
.report-about-content h2{font-size:13px;font-weight:650;color:var(--analyte-text);margin:22px 0 8px}
.report-about-content p{margin:0 0 14px;white-space:pre-line}
.report-about-content p:last-child{margin-bottom:0}

@media(min-width:1000px){.export-topbar{height:42px;gap:16px}.offline-brand{font-size:17px;line-height:22px;gap:8px}.offline-brand svg{width:13px;height:13px}.export-report-heading{gap:9px}.export-report-heading h1{font-size:15px;line-height:22px}}
@media(max-width:600px){.export-topbar{padding-inline:16px;gap:8px}.report-about-content{padding:18px}.report-about-top{padding:12px 18px}.report-about-content h1{font-size:20px}}
</style>`;

export function renderExportHeader(doc, quality) {
  const title = escapeHTML(doc.title);
  const detail = quality === 'compact'
    ? 'Compact viewing copy. Intensity precision is reduced. 2D values below 0.1% of each grid’s maximum magnitude are suppressed. Axes, observations and saved integral results are unchanged. Use the original report for quantitative or weak-signal analysis.'
    : 'Lossless viewing copy. Numerical values are preserved. This is an independent viewing copy of the saved report.';
  const brand = '<span class="offline-brand"><svg viewBox="0 0 16 16" width="12" height="12" aria-hidden="true" focusable="false"><path d="M8 0 16 8 8 16 0 8Z" fill="currentColor"/></svg>SpecDeck</span>';
  const info = '<button type="button" class="report-about-trigger" id="reportAboutOpen" aria-label="About this report" aria-haspopup="dialog" aria-controls="reportAboutDialog"><svg viewBox="0 0 20 20" aria-hidden="true"><circle cx="10" cy="10" r="8" fill="none" stroke="currentColor" stroke-width="1.4"/><path d="M10 9v5" stroke="currentColor" stroke-width="1.5"/><circle cx="10" cy="6" r="1" fill="currentColor"/></svg></button>';
  const banner = '<section class="export-banner" aria-label="Report header"><div class="export-topbar">'+brand+'<span class="export-title-separator" aria-hidden="true">/</span><div class="export-report-heading"><h1 title="'+title+'">'+title+'</h1>'+info+'</div><details class="offline-info"><summary aria-label="Viewing copy information">Viewing copy</summary><p>'+detail+' Zoom, select observations and explore linked structures locally. Changes are not saved and no AI assistant is connected.</p></details></div></section>';
  const dialog = '<dialog id="reportAboutDialog" class="report-about-dialog" aria-labelledby="reportAboutTitle"><div class="report-about-top"><span>About this report</span><button type="button" class="report-about-close" id="reportAboutClose" autofocus>Close</button></div><div class="report-about-content"><h1 id="reportAboutTitle">'+title+'</h1>'+(doc.summary?'<h2>Summary</h2>'+paragraphs(doc.summary):'')+(doc.explanation?'<h2>Explanation</h2>'+paragraphs(doc.explanation):'')+'</div></dialog>';
  return {banner, dialog};
}
