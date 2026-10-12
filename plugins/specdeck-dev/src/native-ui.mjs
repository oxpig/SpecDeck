import fs from 'node:fs/promises';
import { fileFormats, createFileOpener } from './file-opening.mjs';
import { specdeckNavigationIcon } from './branding.mjs';
import crypto from 'node:crypto';
import { ResourceTemplate } from '@modelcontextprotocol/server';
import { z } from 'zod';
import { errorDetails } from './errors.mjs';
import { ReportLibrary } from './report-library.mjs';

export const library = new ReportLibrary();
const uiHTML = await fs.readFile(new URL('../web/native.html', import.meta.url), 'utf8');
export const UI_URI = 'ui://specdeck/viewer-' + crypto.createHash('sha256').update(uiHTML).digest('hex').slice(0,16) + '.html';
const reportId = z.string().regex(/^[a-f0-9]{24}$/);
export const renderMetadata = {ui: {resourceUri: UI_URI}};
const safe = handler => async (args, context) => {
  try { return {structuredContent: {result: await handler(args, context)}, content: []}; }
  catch(e) { return {isError: true, content: [{type: 'text', text: JSON.stringify(errorDetails(e))}]}; }
};
export function registerNativeUI(server) {
  const fileSchema = z.object({name:z.string().min(1),resourceUri:z.string().min(1)});
  const openFile = createFileOpener(library);
  server.registerTool('specdeck_file', {
    title:'Open file in SpecDeck', description:'Display a supported experimental file selected in the host.',
    inputSchema:{file:fileSchema}, outputSchema:z.object({result:z.object({file:fileSchema})}),
    icons:[specdeckNavigationIcon], annotations:{readOnlyHint:true,destructiveHint:false,openWorldHint:false},
    _meta:{ui:{resourceUri:UI_URI,visibility:['app']},'openai/ui':{entrypoints:[{type:'file',extensions:Object.keys(fileFormats)}]}},
  }, safe(({file})=>({file})));
  server.registerTool('viewer_open_file', {
    title:'Load selected experimental file', description:'Prepare the file supplied by the native file host and save its report. Originals are unchanged.',
    inputSchema:{file:fileSchema},
    outputSchema:z.object({result:z.object({report_id:z.string(),id:z.string(),title:z.string(),revision:z.string(),reused:z.boolean(),warnings:z.array(z.string())})}),
    annotations:{readOnlyHint:false,destructiveHint:false,openWorldHint:false},
    _meta:{ui:{visibility:['app']}},
  }, safe(({file},context)=>openFile(file,context.mcpReq._meta)));
  for (const [name, title, type] of [['specdeck_home','SpecDeck','global'],['specdeck_panel','Spectra and molecules','thread']]) {
    server.registerTool(name, {
      title, description: 'Open the SpecDeck report library.', inputSchema: {}, icons: [specdeckNavigationIcon],
      annotations: {readOnlyHint: true, destructiveHint: false, openWorldHint: false},
      _meta: {ui: {resourceUri: UI_URI, visibility: type === 'global' ? ['app','model'] : ['app']}, 'openai/ui': {entrypoints: [{type}]}},
    }, safe(() => library.list()));
  }
  server.registerResource('specdeck-viewer', UI_URI, {title: 'SpecDeck', mimeType: 'text/html;profile=mcp-app'}, async () => ({contents: [{
    uri: UI_URI, mimeType: 'text/html;profile=mcp-app',
    text: uiHTML,
    _meta: {ui: {prefersBorder: false, csp: {connectDomains: [], resourceDomains: []}},
      'openai/ui': {preferredDisplayMode: 'fullscreen', availableDisplayModes: ['inline','fullscreen']}},
  }]}));
  for(const [name,uri] of [['report-state','specdeck://reports/{report_id}/state'],['report-changes','specdeck://reports/{report_id}/state/{known}']]) server.registerResource(name, new ResourceTemplate(uri, {list: undefined}),
    {mimeType: 'application/json'}, async (uri, v) => ({contents: [{uri: uri.href, mimeType: 'application/json', text: JSON.stringify(await library.state(v.report_id, v.known))}]}));
  server.registerResource('report-array', new ResourceTemplate('specdeck://reports/{report_id}/arrays/{dataset_id}/{axis}/{revision}/{offset}/{count}', {list: undefined}),
    {mimeType: 'application/octet-stream'}, async (uri, v) => ({contents: [{uri: uri.href, mimeType: 'application/octet-stream',
      blob: (await library.array(v.report_id, v.dataset_id, v.axis, v.revision, Number(v.offset), Number(v.count))).toString('base64')}]}));
  server.registerResource('report-thumbnail', new ResourceTemplate('specdeck://reports/{report_id}/thumbnail', {list:undefined}),
    {mimeType:'application/json'}, async (uri, v) => ({contents:[{uri:uri.href,mimeType:'application/json',text:JSON.stringify(await library.thumbnail(v.report_id))}]}));
  server.registerTool('viewer_library', {
    title: 'Organize saved reports', description: 'Rename, file or move reports to recoverable Trash. Folder removal keeps its reports. Originals and report contents are retained when trashed.',
    inputSchema: z.discriminatedUnion('action', [
      z.object({action:z.literal('rename_report'),report_id:reportId,expected_revision:z.string(),name:z.string().trim().min(1).max(200)}),
      z.object({action:z.literal('move_report'),report_id:reportId,folder_id:z.string().uuid().nullable()}),
      z.object({action:z.literal('trash_report'),report_id:reportId}),
      z.object({action:z.literal('restore_report'),report_id:reportId}),
      z.object({action:z.literal('create_folder'),name:z.string().trim().min(1).max(200)}),
      z.object({action:z.literal('rename_folder'),folder_id:z.string().uuid(),name:z.string().trim().min(1).max(200)}),
      z.object({action:z.literal('delete_folder'),folder_id:z.string().uuid()}),
    ]),
    _meta:{ui:{visibility:['app']}}, annotations:{readOnlyHint:false,destructiveHint:true,openWorldHint:false},
  }, safe(value => library.organize(value)));
  server.registerTool('viewer_comment', {
    title: 'Save human comment', description: 'Human interface comment operation; separate from agent observations.',
    inputSchema: {report_id: reportId, action: z.enum(['create','update','delete']), comment_id: z.string().optional(), revision: z.string(), anchor: z.record(z.string(),z.unknown()).optional(), text: z.string().max(20000).optional()},
    _meta: {ui: {visibility: ['app']}}, annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: false},
  }, safe(({report_id, ...value}) => library.comment(report_id, value)));
  server.registerTool('viewer_draft', {
    title: 'Save comment draft', description: 'Persist unsent text privately; never publish it as an observation.',
    inputSchema: {report_id: reportId, client: z.string().uuid(), recovery:z.object({id:z.string().uuid(),updated_at:z.string()}).optional(), value: z.object({sequence:z.number().int().positive(),draft:z.object({text:z.string().max(20000),view_id:z.string(),anchor:z.record(z.string(),z.unknown()).nullable(),editing:z.string().nullable()}).nullable()}).optional()},
    _meta: {ui: {visibility: ['app']}}, annotations: {readOnlyHint: false, destructiveHint: true, openWorldHint: false},
  }, safe(({report_id, client, value, recovery}) => library.draft(report_id, client, value, recovery)));
}
