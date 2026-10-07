import test from 'node:test';
import assert from 'node:assert/strict';
import {createChatSelection} from '../plugins/specdeck-dev/web/chat-selection.mjs';
const point={kind:'point',dataset_id:'h',coordinates:{x:[2.3]}};
test('pencil accumulates across views and toggles, ordinary selection replaces',()=>{
 const s=createChatSelection(), a={selected_annotation_id:'a',view_id:'h'}, b={selected_annotation_id:'b',view_id:'c'};
 s.select(a);s.select(b,{collect:true});assert.equal(s.values().length,2);
 s.select(a,{collect:true});assert.deepEqual(s.values(),[b]);
 s.select(a);assert.deepEqual(s.values(),[a]);
 s.replace([]);assert.deepEqual(s.values(),[]);
});
test('saved comment replaces a temporary anchor without dropping other evidence',()=>{
 const s=createChatSelection(),a={selected_annotation_id:'a'},region={selected_anchor:point};
 s.select(a);s.select(region,{collect:true});s.remove(region);
 const note={selected_annotation_id:'comment',selected_anchor:point,selected_comment:{text:'Why?'}};
 s.select(note,{collect:true,toggle:false});s.select({...note,selected_comment:{text:'Revised'}},{collect:true,toggle:false});
 assert.equal(s.values().length,2);assert.equal(s.values()[1].selected_comment.text,'Revised');
 s.removeRecord('comment');assert.deepEqual(s.values(),[a]);
});
test('context snapshots retain original revision and do not mutate with the report',()=>{
 const s=createChatSelection(),value={revision:'one',selected_anchor:structuredClone(point)};
 s.select(value);value.selected_anchor.coordinates.x[0]=5;
 assert.equal(s.values()[0].selected_anchor.coordinates.x[0],2.3);
 assert.equal(s.values()[0].revision,'one');
});
