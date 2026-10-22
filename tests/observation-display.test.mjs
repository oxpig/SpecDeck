import test from 'node:test';
import assert from 'node:assert/strict';
import {observationText} from '../plugins/specdeck/web/observation-display.mjs';
// Minimal DOM surface: text is deliberately never parsed as markup.
const document={createElement(tag){return {tag,ownerDocument:document,children:[],append(...items){this.children.push(...items);}};}};
test('display fields preserve multiline content and do not interpret HTML or Markdown',()=>{
 const text='Measured feature\nSecond summary line';
 const explanation='<img src=x onerror=alert(1)>\n\n'+ '**Literal text**. '.repeat(100);
 const body=observationText(document,{summary:text,explanation},'observation-body');
 assert.equal(body.children[0].tag,'strong');
 assert.equal(body.children[0].textContent,text);
 assert.equal(body.children[1].tag,'span');
 assert.equal(body.children[1].textContent,explanation);
 assert.equal(body.children[1].innerHTML,undefined);
 const simple=observationText(document,{summary:text},'tooltip-note','div');
 assert.equal(simple.tag,'div');
 assert.equal(simple.children.length,1);
 assert.equal(simple.children[0].textContent,text);
});

test('full details remain on the observation without being rendered',()=>{
 const observation={title:'Finding',summary:'Measurement',explanation:'Caveat',details:'Full agent record'};
 const before=structuredClone(observation);
 const body=observationText(document,observation,'observation-body');
 assert.equal(body.children.length,2);
 assert.deepEqual(observation,before);
 assert.ok(!JSON.stringify(body.children).includes('Full agent record'));
});

test('the annotation card returns on click or keyboard, while text selection and drags do not navigate', async()=>{
 const {bindObservationReturn}=await import('../plugins/specdeck/web/observation-display.mjs');
 let returns=0,selection=null;
 const text={},card={attributes:{},setAttribute(k,v){this.attributes[k]=v;},ownerDocument:{getSelection:()=>selection},contains:node=>node===text};
 bindObservationReturn(card,'Return to evidence',()=>returns++);
 assert.equal(card.attributes.role,'button');assert.equal(card.tabIndex,0);assert.equal(card.title,'Return to evidence');
 card.onpointerdown({clientX:0,clientY:0});card.onclick();assert.equal(returns,1);
 card.onpointerdown({clientX:0,clientY:0});card.onpointermove({clientX:8,clientY:0,buttons:1});card.onclick();assert.equal(returns,1);
 selection={isCollapsed:false,anchorNode:text,focusNode:text};
 card.onpointerdown({clientX:0,clientY:0});card.onclick();assert.equal(returns,1);
 for(const key of ['Enter',' ']) card.onkeydown({target:card,key,preventDefault(){}});
 assert.equal(returns,3);
 card.onkeydown({target:card,key:'c',ctrlKey:true});assert.equal(returns,3);
 card.onkeydown({target:card,key:'Enter',repeat:true,preventDefault(){}});assert.equal(returns,3);
});

test('optional takeaway does not create an empty bold element in explanation-only cards',()=>{
 for(const text of [undefined,'',' \n ']){
  const body=observationText(document,{summary:text,explanation:'Interpretation'},'observation-body');
  assert.equal(body.children.length,1);assert.equal(body.children[0].tag,'span');assert.equal(body.children[0].textContent,'Interpretation');
 }
});
