import test from 'node:test';
import assert from 'node:assert/strict';
import {groupViews,groupChoices,groupBreadcrumbs,groupDestination,submenuPosition,groupKey,viewTitle,validGroupPath,evidenceView} from '../plugins/specdeck-dev/web/view-group-model.mjs';
import {createViewGroups} from '../plugins/specdeck-dev/web/view-groups.mjs';
const v=(id,group_path,kind='line')=>({id,label:'¹H',group_path,kind,series:[{dataset_id:id}]});
function navigationHarness(t, select=async()=>{}) {
  const oldDocument=globalThis.document,oldWindow=globalThis.window;
  t.after(()=>{globalThis.document=oldDocument;globalThis.window=oldWindow;});
  class Node {
    constructor(tag='div'){this.tag=tag;this.tagName=tag.toUpperCase();this.children=[];this.attrs={};this.events={};this.style={};this.offsetWidth=240;this.clientHeight=320;this.offsetTop=0;this.offsetHeight=30;}
    append(...nodes){for(const n of nodes){n.parentElement=this;this.children.push(n);}}
    replaceChildren(...nodes){this.children=[];this.append(...nodes);}
    remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
    contains(node){return node===this || this.children.some(child=>child.contains(node));}
    setAttribute(k,v){this.attrs[k]=String(v);}
    addEventListener(k,fn){this.events[k]=fn;}
    querySelectorAll(){return this.children.flatMap(n=>[...(n.tag==='button'?[n]:[]),...n.querySelectorAll()]);}
    querySelector(s){return this.querySelectorAll().find(n=>s==='button'||n.attrs['aria-current']);}
    matches(){return !!this.open;}
    showPopover(){this.open=true;}
    hidePopover(){this.open=false;}
    focus(){document.activeElement=this;}
    getBoundingClientRect(){return {left:10,right:250,top:10,bottom:35,width:240};}
  }
  globalThis.document={createElement:tag=>new Node(tag),activeElement:'spectrum'};
  globalThis.window={innerWidth:600,innerHeight:800,addEventListener(){}};
  const container=new Node(),menu=new Node(),parent=new Node();parent.append(container);
  const controller=createViewGroups({container,menu,select,onError:e=>{throw e;}});
  return {controller,container,menu,Node};
}
test('hover closes immediately outside, stays open between adjacent panels, and preserves keyboard access',t=>{
  const {controller,container,menu,Node}=navigationHarness(t);
  const views=[v('a',['Samples','A']),v('b',['Samples','B'])];controller.update(views,views[0]);
  assert.equal(container.children.length,2); // Only dropdown buttons; no slash elements.
  const [category,sample]=container.children,mouse={pointerType:'mouse'};
  sample.onpointerenter({pointerType:'touch'});assert.equal(menu.open,undefined);
  sample.onpointerenter(mouse);assert.equal(menu.open,true);assert.equal(document.activeElement,'spectrum');
  sample.onpointerleave({...mouse,relatedTarget:menu.querySelector('button')});assert.equal(menu.open,true);
  menu.events.pointerleave({...mouse,relatedTarget:sample});assert.equal(menu.open,true);
  menu.events.pointerleave({...mouse,relatedTarget:null});assert.equal(menu.open,false);
  sample.onpointerenter(mouse);sample.onpointerleave(mouse);category.onpointerenter(mouse);
  assert.equal(menu.open,true);assert.equal(category.attrs['aria-expanded'],'true');
  const branch=menu.querySelector('button');branch.onpointerenter(mouse);
  const child=menu.children.find(n=>n.tag==='nav');
  assert.equal(child.open,true);assert.equal(branch.attrs['aria-expanded'],'true');
  assert.equal(document.activeElement,'spectrum'); // Hovering does not navigate or steal focus.
  menu.events.pointerleave({...mouse,relatedTarget:child.querySelector('button')});assert.equal(child.open,true);
  child.events.pointerleave({...mouse,relatedTarget:branch});assert.equal(child.open,true);
  child.events.keydown({key:'ArrowLeft',preventDefault(){},stopPropagation(){}});
  assert.equal(child.open,false);assert.equal(branch.attrs['aria-expanded'],'false');
  branch.onkeydown({key:'ArrowRight',preventDefault(){},stopPropagation(){}});
  assert.equal(menu.children.find(n=>n.tag==='nav').open,true);
  menu.events.scroll();assert.equal(menu.children.some(n=>n.tag==='nav'),false);
  category.onclick();assert.equal(menu.open,true);assert.equal(document.activeElement,menu.querySelector('button'));
  menu.events.keydown({key:'Escape',preventDefault(){},stopPropagation(){}});assert.equal(menu.open,false);assert.equal(document.activeElement,category);
  sample.onclick();assert.equal(menu.open,true);sample.onclick();assert.equal(menu.open,false);
  sample.onkeydown({key:'ArrowDown',preventDefault(){}});
  assert.equal(menu.open,true);assert.equal(document.activeElement,menu.querySelector('button'));
  const outside=new Node('button');outside.focus();
  menu.events.focusout({relatedTarget:outside});
  assert.equal(menu.open,false);assert.equal(document.activeElement,outside);
  sample.onkeydown({key:'ArrowDown',preventDefault(){}});
  menu.events.focusout({relatedTarget:sample});assert.equal(menu.open,true);
  menu.events.pointerleave({...mouse,relatedTarget:outside});
  assert.equal(menu.open,false);assert.equal(document.activeElement,sample);
  sample.onpointerenter(mouse);sample.onpointerleave(mouse);controller.reset();assert.equal(menu.open,false);
});
test('Overview and groups show only their own tabs and remain reachable through the menu',async t=>{
  let selected;
  const views=[v('molecule',undefined,'molecules'),v('h',['NMR']),v('summary',[]),v('c',['NMR']),v('ms',['MS']),v('ir',['Other','IR'])];
  const {controller,container,menu}=navigationHarness(t,id=>{
    selected=id;controller.update(views,views.find(view=>view.id===id));
  });
  const show=view=>controller.update(views,view).map(v=>v.id);
  assert.deepEqual(show(views[0]),['molecule','summary']);
  assert.equal(container.children[0].title,'Overview');
  assert.deepEqual(show(views[3]),['h','c']);
  container.children[0].onclick();
  assert.deepEqual(menu.children.map(row=>row.children[0].textContent),['Overview','NMR','MS','Other']);
  await menu.children[0].onclick();
  assert.equal(selected,'molecule');assert.equal(container.children[0].title,'Overview');
  container.children[0].onclick();
  assert.equal(menu.children[0].attrs['aria-current'],'true');
  await menu.children[1].onclick();assert.equal(selected,'c');
  assert.deepEqual(show(views[4]),['ms']);
  assert.deepEqual(show(views[2]),['molecule','summary']);
  const reordered=[views[4],views[2],views[0],views[1],views[3],views[5]];
  assert.deepEqual(controller.update(reordered,views[0]).map(v=>v.id),['summary','molecule']);
  assert.equal(container.children[0].title,'Overview');
  show(views[5]);assert.deepEqual(container.children.map(button=>button.title),['Other','Other / IR']);
  assert.deepEqual(show(views[0]),['molecule','summary']);
  assert.equal(container.children.length,1);
  controller.reset();assert.deepEqual(show(views[0]),['molecule','summary']);
  const flat=[v('first'),v('second',[])];
  assert.deepEqual(controller.update(flat,flat[0]),flat);assert.equal(container.hidden,true);
});
test('evidence navigation selects the destination group including Overview',t=>{
  const {controller,container}=navigationHarness(t);
  const views=[v('a',['Sample A']),v('b',['Sample B']),v('root',[])];
  controller.update(views,views[0]);
  const target=evidenceView(views,'a',{anchor:{dataset_id:'b'}});
  assert.deepEqual(controller.update(views,target).map(v=>v.id),['b']);
  assert.equal(container.children[0].title,'Sample B');
  const root=evidenceView(views,'b',{anchor:{dataset_id:'root'}});
  assert.deepEqual(controller.update(views,root).map(v=>v.id),['root']);
  assert.equal(container.children[0].title,'Overview');
});
test('nested Overview returns to parent views and fully grouped reports have no root Overview',async t=>{
  const views=[v('parent',['Reaction']),v('child',['Reaction','5 min']),v('other',['Other'])];
  const {controller,container,menu}=navigationHarness(t,id=>controller.update(views,views.find(view=>view.id===id)));
  assert.deepEqual(controller.update(views,views[1]).map(v=>v.id),['child']);
  container.children[1].onclick();
  assert.deepEqual(menu.children.map(row=>row.children[0].textContent),['Overview','5 min']);
  await menu.children[0].onclick();
  assert.deepEqual(controller.update(views,views[0]).map(v=>v.id),['parent']);
  assert.deepEqual(container.children.map(button=>button.title),['Reaction','Reaction / Overview']);
  container.children[0].onclick();
  assert.deepEqual(menu.children.map(row=>row.children[0].textContent),['Reaction','Other']);
});
test('submenus open to the right, flip left at an edge, and stay vertically within the viewport',()=>{
  assert.deepEqual(submenuPosition({left:20,right:260},{top:70},240,320,{width:1000,height:800}),{left:260,top:70});
  assert.deepEqual(submenuPosition({left:450,right:690},{top:700},240,320,{width:750,height:800}),{left:210,top:473});
});
test('breadcrumbs show location and siblings without extra rows or inaccessible parent views',()=>{
  const tree=groupViews([v('a',['Reaction','5 min']),v('b',['Reaction','10 min']),v('c',['Reaction']),v('d',[]),v('e',['Other'])]);
  const crumbs=groupBreadcrumbs(tree,['Reaction','10 min']);
  assert.deepEqual(crumbs.map(c=>c.label),['Reaction','10 min']);
  assert.deepEqual(crumbs.map(c=>groupChoices(c.node).map(v=>v.label)),[['Overview','Reaction','Other'],['Overview','5 min','10 min']]);
  assert.deepEqual(groupBreadcrumbs(tree,['Reaction']).map(c=>c.label),['Reaction','Overview']);
  assert.deepEqual(groupBreadcrumbs(tree,[]).map(c=>c.label),['Overview']);
  assert.deepEqual(groupBreadcrumbs(tree,['Other']).map(c=>c.label),['Other']);
  assert.deepEqual(groupBreadcrumbs(groupViews([v('a')])),[]);
});
test('switching a breadcrumb restores a valid descendant and rejects stale remembered membership',()=>{
  const views=[v('a',['Reaction','5 min']),v('b',['Reaction','10 min']),v('overview',['Reaction']),v('other',['Other'])];
  const node=groupViews(views).groups.get(groupKey(['Reaction']));
  assert.equal(groupDestination(node,'b',views).id,'b');
  assert.equal(groupDestination(node,'other',views).id,'a');
  assert.equal(groupDestination(node,'b',views,true).id,'overview');
});
test('menu pages expose only immediate children and direct views',()=>{
  const tree=groupViews([v('a',['Reaction','5 min']),v('b',['Reaction','10 min']),v('c',['Reaction']),v('d',[]),v('e',['Other'])]);
  assert.deepEqual(groupChoices(tree.root).map(c=>c.label),['Overview','Reaction','Other']);
  const choices=groupChoices(tree.groups.get(groupKey(['Reaction'])));
  assert.deepEqual(choices.map(c=>c.label),['Overview','5 min','10 min']);
  assert.equal(choices[0].direct,true);
  assert.equal(choices[1].node.views[0].id,'a');
});
test('groups preserve order, distinguish path segments, and allow mixed parent/child membership',()=>{
  const views=[v('a',['Sample','5 min']),v('b',[]),v('c',['Sample']),v('d',['Sample','5 min']),v('e',['Sample / 5 min']),v('f',['Other'],'molecules')];
  const {root,groups}=groupViews(views);
  assert.deepEqual([...root.children.keys()],['Sample','Sample / 5 min','Other']);
  assert.equal(root.count,6);assert.deepEqual(root.views.map(v=>v.id),['b']);
  assert.deepEqual(groups.get(groupKey(['Sample'])).views.map(v=>v.id),['c']);
  assert.deepEqual(groups.get(groupKey(['Sample','5 min'])).views.map(v=>v.id),['a','d']);
  assert.equal(groups.get(groupKey(['Sample'])).count,3);
  assert.equal(groupViews([v('a'),v('b')]).root.children.size,0);
});
test('group path validation and labels handle arbitrary scientific categories safely',()=>{
  for(const p of [undefined,[],['Reaction monitoring','5 min'],['__proto__','<b>literally</b>']]) assert.equal(validGroupPath(p),true);
  for(const p of [null,'a',[''],['  '],[' padded'],[3],Array(9).fill('a'),['x'.repeat(121)]]) assert.equal(validGroupPath(p),false);
  assert.equal(viewTitle(v('a',['Reaction monitoring','5 min'])),'Reaction monitoring · 5 min · ¹H');
});
test('evidence navigation crosses groups by dataset identity, retaining the current overlay when possible',()=>{
  const views=[v('a',['Sample A']),v('b',['Sample B']),{...v('overlay',['Comparisons']),series:[{dataset_id:'a'},{dataset_id:'b'}]}];
  const observation={id:'one-peak',anchor:{dataset_id:'b'}};
  assert.equal(evidenceView(views,'a',observation).id,'b');
  assert.equal(evidenceView(views,'overlay',observation).id,'overlay');
  assert.equal(evidenceView(views,'a',{anchor:{dataset_id:'missing'}}),undefined);
  const grouped=groupViews(views).groups.get(groupKey(evidenceView(views,'a',observation).group_path));
  assert.deepEqual(grouped.views.map(v=>v.id),['b']);
  assert.equal(observation.id,'one-peak');
});

test('observation selection filters display only, including explicit temporary evidence targets', async () => {
  const {annotationsForView, displayedAnnotationsForView, observationSelectionError} = await import('../plugins/specdeck-dev/web/view-group-model.mjs');
  const rows = [
    {id:'peak',anchor:{dataset_id:'a'}},
    {id:'integral',anchor:{dataset_id:'b'},integral:{mode:'provided'}},
    {id:'other',anchor:{dataset_id:'c'}},
    {id:'image',anchor:{asset_id:'figure'}},
  ];
  const session = {annotations:rows};
  const view = {id:'overlay',kind:'line',series:[{dataset_id:'a'},{dataset_id:'b'}]};
  const ids = values => values.map(row => row.id);
  assert.deepEqual(ids(displayedAnnotationsForView(session,view)),['peak','integral']);
  const selected = {...view,observation_ids:['integral']};
  assert.deepEqual(ids(displayedAnnotationsForView(session,selected)),['integral']);
  assert.deepEqual(ids(annotationsForView(session,selected)),['peak','integral']);
  assert.deepEqual(ids(displayedAnnotationsForView(session,selected,'peak')),['peak','integral']);
  assert.deepEqual(ids(displayedAnnotationsForView(session,selected,'other')),['integral']);
  assert.equal(evidenceView([selected],'overlay',rows[0]),selected);
  assert.deepEqual(displayedAnnotationsForView(session,{...view,observation_ids:[]}),[]);
  assert.equal(observationSelectionError(selected,rows),null);
  assert.match(observationSelectionError({...view,observation_ids:['other']},rows),/does not belong/);
  assert.match(observationSelectionError({...view,observation_ids:['missing']},rows),/unknown observation/);
  assert.match(observationSelectionError({...view,observation_ids:['peak','peak']},rows),/distinct/);
  assert.match(observationSelectionError({...view,observation_ids:null},rows),/array/);
  assert.match(observationSelectionError({kind:'molecules',observation_ids:[]},rows),/only supported/);
  const image = {id:'figure',kind:'image',asset_id:'figure',observation_ids:[]};
  assert.deepEqual(displayedAnnotationsForView(session,image),[]);
  assert.deepEqual(ids(displayedAnnotationsForView(session,image,'image')),['image']);
  assert.equal(observationSelectionError({...image,observation_ids:['image']},rows),null);
});
