import test from 'node:test';
import assert from 'node:assert/strict';
import {createHostPresentation} from '../plugins/specdeck-dev/web/host-presentation.mjs';
function fixture(requestDisplayMode) {
  const buttons=[],properties=new Map(),errors=[];
  const root={dataset:{},style:{setProperty:(k,v)=>properties.set(k,v),removeProperty:k=>properties.delete(k)}};
  const document={documentElement:root,createElement:()=>({setAttribute(){}}),querySelector:()=>({append:b=>buttons.push(b)})};
  const presentation=createHostPresentation({requestDisplayMode},document,e=>errors.push(e));
  return {presentation,buttons,root,properties,errors};
}
test('fullscreen is capability gated, deliberate and follows the returned mode',async()=>{
  const calls=[];const f=fixture(async v=>{calls.push(v);return {mode:'inline'};});
  f.presentation.update({displayMode:'inline'});
  assert.ok(f.buttons.every(b=>b.hidden));assert.equal(calls.length,0);
  f.presentation.update({availableDisplayModes:['inline','fullscreen']});
  assert.ok(f.buttons.every(b=>!b.hidden));
  await f.buttons[0].onclick();assert.deepEqual(calls,[{mode:'fullscreen'}]);
  assert.ok(f.buttons.every(b=>!b.hidden&&!b.disabled));
  f.presentation.update({displayMode:'fullscreen'});assert.ok(f.buttons.every(b=>b.hidden));
});
test('a refused fullscreen request recovers and repeated clicks do not duplicate it',async()=>{
  let reject,count=0;const f=fixture(()=>{count++;return new Promise((_,r)=>reject=r);});
  f.presentation.update({displayMode:'inline',availableDisplayModes:['fullscreen']});
  const first=f.buttons[0].onclick();await f.buttons[1].onclick();assert.equal(count,1);
  reject(new Error('Host declined'));await first;
  assert.equal(f.errors[0].message,'Host declined');assert.ok(f.buttons.every(b=>!b.disabled));
});
test('partial host updates preserve sizing, theme and safe areas; fullscreen releases inline cap',()=>{
  const f=fixture();f.presentation.update({displayMode:'inline',theme:'dark',containerDimensions:{maxHeight:420},safeAreaInsets:{bottom:24}});
  assert.equal(f.properties.get('--native-height'),'420px');assert.equal(f.properties.get('--native-inset-bottom'),'24px');
  f.presentation.update({availableDisplayModes:['inline','fullscreen']});assert.equal(f.root.dataset.theme,'dark');assert.equal(f.properties.get('--native-height'),'420px');
  f.presentation.update({displayMode:'fullscreen'});assert.equal(f.properties.has('--native-height'),false);
  f.presentation.update({containerDimensions:{height:900},safeAreaInsets:{bottom:0}});assert.equal(f.properties.get('--native-height'),'900px');assert.equal(f.properties.get('--native-inset-bottom'),'0px');
});
