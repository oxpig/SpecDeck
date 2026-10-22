import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {runInNewContext} from 'node:vm';
import {resolveMoleculeDrawing} from '../plugins/specdeck/web/molecule-drawing.mjs';
import {prepareSchemeScene} from '../plugins/specdeck/web/scheme-model.mjs';
import {renderSchemeSVG} from '../plugins/specdeck/web/scheme-svg.mjs';
import {selectMolecularAtom} from '../plugins/specdeck/web/molecules.mjs';
import {moleculeHighlightPath} from '../plugins/specdeck/web/molecule-highlight.mjs';

const molecule = {
 id:'m',title:'M',atoms:[{id:'c',element:'C',x:100,y:100},{id:'o',element:'O',x:130,y:100}],
 bonds:[{atoms:['c','o'],order:'single'}],
 svg:'<svg viewBox="0 0 360 220"><path d="M100 100L130 100"/></svg>',
};
const drawing = {...molecule,atoms:[{...molecule.atoms[0],x:20,y:30},{...molecule.atoms[1],x:20,y:100}],
 svg:'<svg viewBox="0 0 360 220"><path d="M20 30L20 100"/></svg>'};
const custom = {id:'custom',kind:'molecule',molecule_id:'m',_drawing:drawing};
const plain = {id:'plain',kind:'molecule',molecule_id:'m'};

test('occurrence artwork and measurements agree in SVG export without changing the molecule default',()=>{
 const view={id:'s',kind:'scheme',items:[plain,custom],connections:[]};
 const scene=prepareSchemeScene(view,{m:molecule});
 assert.deepEqual(scene.items[0].bounds,[75,75,80,52]);
 assert.deepEqual(scene.items[1].bounds,[-5,5,52,120]);
 const {svg}=renderSchemeSVG(view,{m:molecule});
 assert.match(svg,/viewBox="75 75 80 52"><path d="M100 100L130 100"/);
 assert.match(svg,/viewBox="-5 5 52 120"><path d="M20 30L20 100"/);
 assert.equal(resolveMoleculeDrawing(molecule),molecule);
 assert.equal(resolveMoleculeDrawing(molecule,custom),drawing);
 assert.equal(resolveMoleculeDrawing(molecule,{...custom,representation:'3d'}),molecule);
 assert.equal(resolveMoleculeDrawing(molecule,custom,'3d'),molecule);
 assert.equal(molecule.atoms[0].x,100);
});

// Exercise the actual card builder with a small DOM surface: the SVG, atom hit
// targets, keyboard selection and silhouette must all use the same drawing.
class Node {
 constructor(tag,attrs={}){this.tag=tag;this.attrs={...attrs};this.dataset={};this.children=[];this.classList={add(){}};}
 append(...nodes){this.children.push(...nodes);}
 prepend(...nodes){this.children.unshift(...nodes);}
 setAttribute(key,value){this.attrs[key]=value;}
 getAttribute(key){return this.attrs[key];}
 removeAttribute(key){delete this.attrs[key];}
}
test('scheme atom hits and whole-molecule highlight follow occurrence geometry and retain evidence IDs',async()=>{
 const source=await fs.readFile(new URL('../plugins/specdeck/web/molecules.mjs',import.meta.url),'utf8');
 const cardSource=source.slice(source.indexOf('  function card('),source.indexOf('  function highlight()'));
 const highlights=[];let selection=[];
 const context={session:{molecules:{m:molecule}},view:{kind:'scheme'},resolveMoleculeDrawing,themeDrawing:()=>{},
 element:(tag)=>new Node(tag),svgElement:(tag,attrs)=>new Node(tag,attrs),
 DOMParser:class {parseFromString(svg){return {documentElement:new Node('svg',{source:svg})};}},
 document:{importNode:node=>node},createMoleculeHighlight:(atoms,bonds)=>{highlights.push({atoms,bonds});return new Node('highlight',{d:moleculeHighlightPath(atoms,bonds)});},
 pick:(id,atom,additive)=>{selection=selectMolecularAtom(selection,id,atom,additive);},
 };
 const card=runInNewContext(cardSource+';card',context);
 const a=card('m',false,plain),b=card('m',false,custom);
 const svgA=a.children.at(-1),svgB=b.children.at(-1);
 assert.equal(svgA.attrs.source,molecule.svg);
 assert.equal(svgB.attrs.source,drawing.svg);
 const targets=svgB.children.at(-1).children;
 assert.deepEqual(targets.map(t=>[t.attrs['data-atom-id'],t.attrs.cx,t.attrs.cy]),[['c',20,30],['o',20,100]]);
 targets[0].onclick({shiftKey:false});
 assert.deepEqual(selection,[{molecule_id:'m',atom_ids:['c']}]);
 targets[1].onkeydown({key:'Enter',shiftKey:true,preventDefault(){}});
 assert.deepEqual(selection,[{molecule_id:'m',atom_ids:['c','o']}]);
 assert.equal(highlights[0].atoms[0].x,100);
 assert.equal(highlights[1].atoms[0].x,20);
 assert.equal(svgB.children[0].attrs.d,moleculeHighlightPath(drawing.atoms,drawing.bonds));
 assert.notEqual(svgA.children[0].attrs.d,svgB.children[0].attrs.d);
});
