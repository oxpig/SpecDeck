import test from 'node:test';
import assert from 'node:assert/strict';
import {appendObservationDetails, observationText} from '../plugins/specdeck-dev/web/observation-display.mjs';
// Minimal DOM surface: text is deliberately never parsed as markup.
const document={createElement(tag){return {tag,ownerDocument:document,children:[],append(...items){this.children.push(...items);}};}};
test('observation details remain complete, initially collapsed and literal',()=>{
 const parent=document.createElement('section');
 const details='<img src=x onerror=alert(1)>\n'+ 'Rich detail. '.repeat(200);
 const node=appendObservationDetails(parent,{details});
 assert.equal(node.tag,'details');assert.equal(node.open,undefined);
 assert.equal(node.children[0].textContent,'Details');
 assert.equal(node.children[1].textContent,details);
 assert.equal(node.children[1].innerHTML,undefined);
 assert.equal(parent.children.length,1);
});
test('simple observations have no empty disclosure; integral measurements can supply its contents',()=>{
 const parent=document.createElement('section');
 assert.equal(appendObservationDetails(parent,{}),null);assert.equal(parent.children.length,0);
 const node=appendObservationDetails(parent,{}, {force:true});assert.equal(node.children.length,1);
});

test('display fields preserve multiline content and do not interpret HTML or Markdown',()=>{
 const text='Measured feature\nSecond summary line';
 const explanation='<img src=x onerror=alert(1)>\n\n'+ '**Literal text**. '.repeat(100);
 const body=observationText(document,{text,explanation},'observation-body');
 assert.equal(body.children[0].tag,'strong');
 assert.equal(body.children[0].textContent,text);
 assert.equal(body.children[1].tag,'span');
 assert.equal(body.children[1].textContent,explanation);
 assert.equal(body.children[1].innerHTML,undefined);
 const simple=observationText(document,{text},'tooltip-note','div');
 assert.equal(simple.tag,'div');
 assert.equal(simple.children.length,1);
 assert.equal(simple.children[0].textContent,text);
});
