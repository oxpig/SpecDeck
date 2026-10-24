import test from 'node:test';
import assert from 'node:assert/strict';
import {createThemeController, LIGHT_THEME, themeDrawing, thumbnailImage} from '../plugins/specdeck/web/theme.mjs';
import {traceStyle, contourStyle, heatmapScale} from '../plugins/specdeck/web/plot-style.mjs';
import {annotationAppearance} from '../plugins/specdeck/web/geometry.mjs';
const dark = {...LIGHT_THEME,mode:'dark',background:'#212121',ink:'#ececec',negative:'#ef819b',analyteText:'#79c7bb',nonAnalyteText:'#ff9ba2',unclassifiedText:'#c0c0c0'};
function fixture(systemDark = false) {
  const root={dataset:{}}, values=new Map(), events=[], listeners=new Set();
  const media={matches:systemDark,addEventListener:(name,fn)=>listeners.add(fn),removeEventListener:(name,fn)=>listeners.delete(fn)};
  const window={matchMedia:()=>media,getComputedStyle:()=>({getPropertyValue:k=>values.get(k)||''})};
  const controller=createThemeController({documentElement:root},window,value=>events.push(value));
  return {root,values,events,controller,listeners,system(value){media.matches=value;for(const fn of listeners)fn();}};
}
test('system fallback, explicit host authority, partial updates and teardown',()=>{
 const f=fixture(true);assert.equal(f.root.dataset.theme,'dark');
 f.system(false);assert.equal(f.root.dataset.theme,'light');
 f.controller.update({theme:'dark'});f.system(true);f.system(false);assert.equal(f.root.dataset.theme,'dark');
 f.controller.update({displayMode:'fullscreen'});assert.equal(f.root.dataset.theme,'dark');
 const count=f.events.length;f.controller.update({});assert.equal(f.events.length,count);
 f.values.set('--plot-bg','#181818');f.controller.update({styles:{variables:{}}});
 assert.equal(f.events.at(-1).background,'#181818');assert(Object.isFrozen(f.events.at(-1)));
 f.controller.update({theme:'light'});assert.equal(f.root.dataset.theme,'light');
 f.controller.dispose();assert.equal(f.listeners.size,0);
});
test('named defaults adapt; explicit colours, scales and scientific domains do not',()=>{
 const view={series:[{}, {style:{color:'#123456',line_width:2,line_style:'dashed'}}]};
 assert.equal(traceStyle(view,0,dark).color,dark.ink);
 assert.equal(traceStyle(view,1,dark).color,'#123456');
 assert.equal(traceStyle({...view,palette:'plasma'},0,dark).color,traceStyle({...view,palette:'plasma'},0,LIGHT_THEME).color);
 assert.equal(contourStyle({},-1,dark).color,dark.negative);
 assert.equal(contourStyle({contour_style:{negative:{color:'#123456'}}},-1,dark).color,'#123456');
 const a=heatmapScale({},[-10,10],2,LIGHT_THEME), b=heatmapScale({},[-10,10],2,dark);
 assert.deepEqual(a.domain,b.domain);assert.deepEqual(b.color(0),[33,33,33]);
 for(const color_scale of [['#123456','#abcdef'],'plasma'])for(const value of [-5,0,5])
 assert.deepEqual(heatmapScale({color_scale},[-10,10],2,LIGHT_THEME).color(value),heatmapScale({color_scale},[-10,10],2,dark).color(value));
 for(const bounds of [[0,0],[-1,1],[0,10]])for(const color_scale of ['teal','rose-teal','purple-green'])
 assert(heatmapScale({color_scale},bounds,1,dark).color(0).every(Number.isFinite));
});
test('branding, marker sizes and non-colour semantics are preserved',()=>{
 for(const kind of ['analyte','non-analyte','unclassified'])for(const selected of [false,true]){
 const a=annotationAppearance(kind,selected,LIGHT_THEME),b=annotationAppearance(kind,selected,dark);
 assert.equal(a.color,b.color);assert.equal(a.radius,b.radius);assert.equal(a.opacity,b.opacity);
 assert.equal(b.edgeColor,b.textColor);assert.notEqual(b.edgeColor,b.color);
 }
});
test('molecular theme changes only default ink; geometry, IDs and special colours survive',()=>{
 const make=(tag,attrs,styles={})=>({tagName:tag,attrs,style:{getPropertyValue:k=>styles[k]||'',setProperty:(k,v)=>styles[k]=v},getAttribute:k=>attrs[k],setAttribute:(k,v)=>attrs[k]=v});
 const bond=make('path',{d:'M1,2 L3,4',stroke:'#000000','data-atom-id':'a1'});
 const oxygen=make('path',{fill:'#ff0000'}), nitrogen=make('path',{}, {fill:'#0000FF'});
 const normalized=make('path',{}, {stroke:'rgb(0, 0, 0)'});
 themeDrawing({querySelectorAll:()=>[bond,oxygen,nitrogen,normalized]});
 assert.equal(bond.attrs.d,'M1,2 L3,4');assert.equal(bond.attrs['data-atom-id'],'a1');
 assert.equal(normalized.style.getPropertyValue('stroke'),'var(--molecule-ink, rgb(0, 0, 0))');
 assert.equal(bond.attrs.stroke,'var(--molecule-ink, #000000)');assert.equal(oxygen.attrs.fill,'#ff0000');
 assert.equal(nitrogen.style.getPropertyValue('fill'),'var(--molecule-nitrogen, #0000FF)');
});

test('thumbnail output remains an inert image with original elemental colour fallbacks',()=>{
 const styles=new Map(), colours=['#000000','#0000FF','#ff0000','#0f766e'];
 const nodes=colours.map(fill=>({tagName:'path',attrs:{fill},style:{getPropertyValue:()=>''},getAttribute(k){return this.attrs[k];},setAttribute(k,v){this.attrs[k]=v;}}));
 const svg={localName:'svg',style:{setProperty:(k,v)=>styles.set(k,v)},querySelectorAll:()=>nodes};
 let parsed;
 const document={defaultView:{DOMParser:class{parseFromString(source,type){parsed={source,type};return {documentElement:svg};}},XMLSerializer:class{serializeToString(node){assert.equal(node,svg);return '<svg>preview</svg>';}}}};
 const source='<svg>original</svg>',url=thumbnailImage(source,document);
 assert.deepEqual(parsed,{source,type:'image/svg+xml'});
 assert.equal(decodeURIComponent(url),'data:image/svg+xml;charset=utf-8,<svg>preview</svg>');
 assert.equal(styles.get('--molecule-ink'),LIGHT_THEME.ink);
 assert.equal(styles.has('--molecule-nitrogen'),false);
 assert.equal(nodes[1].attrs.fill,'var(--molecule-nitrogen, #0000FF)');
 assert.equal(nodes[2].attrs.fill,'#ff0000');assert.equal(nodes[3].attrs.fill,'#0f766e');
});

test('host light-dark colours resolve through DOM before Canvas and dispose the probe',()=>{
 let probe, removed=false, received;
 const root={dataset:{},appendChild:node=>{probe=node;}};
 const document={documentElement:root,createElement:tag=>tag==='span'?{style:{},remove(){removed=true;}}:{getContext:()=>({clearRect(){},fillRect(){},getImageData:()=>({data:[240,240,240,255]})})}};
 const window={getComputedStyle:node=>node===root?{getPropertyValue:key=>key==='--plot-bg'?'light-dark(white, black)':''}:{color:'rgb(240, 240, 240)'}};
 const controller=createThemeController(document,window,value=>{received=value;});
 assert.equal(probe.style.color,'light-dark(white, black)');assert.equal(received.background,'#f0f0f0');
 controller.dispose();assert.equal(removed,true);
});
