import test from 'node:test';
import assert from 'node:assert/strict';
import {loadDocument, materializedDocument, summary} from '../plugins/specdeck/src/package.mjs';
import {acceptReport} from '../plugins/specdeck/src/report-state.mjs';
import {inspectPage, mutationReceipt} from '../plugins/specdeck/src/report-operations.mjs';
import {fitImageWindow, drawImageView, imageRegion, imageContext} from '../plugins/specdeck/web/image-view.mjs';
import {createPlotProjection, navigationAxes, normalize} from '../plugins/specdeck/web/geometry.mjs';
import {annotationsForView, evidenceView} from '../plugins/specdeck/web/view-group-model.mjs';
import {createChatSelection} from '../plugins/specdeck/web/chat-selection.mjs';
import {validateDestination} from '../plugins/specdeck/web/view-links.mjs';
import {resolveAssets} from '../plugins/specdeck/src/assets.mjs';

const asset = (id = 'photo', color = 'white') => ({id,
  data:Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="800" height="400"><rect width="800" height="400" fill="${color}"/></svg>`).toString('base64'),
  details:{provenance:{path:'/original/spectrum.pdf',page:2,note:'Cropped upper panel'}},
});
const anchor = {asset_id:'photo',kind:'region',coordinates:{x:[0.2,0.4],y:[0.3,0.6]}};
function fixture() { return {format:"specdeck-report", "schema_version": "2.0.0",id:'images',title:'Image evidence',
  assets:[asset()], views:[{id:'image',kind:'image',asset_id:'photo',title:'Image',alt:'Source image',molecule_ids:[]}],
  annotations:[{id:'band',title:'Broad band',summary:'Visible feature',anchor:structuredClone(anchor),entities:[{entity_id:'feature'}]}],
  entities:[{id:'feature',kind:'visible feature'}],
}; }

test('image-only reports retain assets, source references and observations without numerical data', async () => {
  const pkg = await loadDocument(fixture());
  assert.equal(pkg.datasets.size,0);
  assert.equal(inspectPage(pkg).records[0].observation_count,1);
  const metadata = inspectPage(pkg,{section:'assets'}).records[0];
  assert.equal(metadata.data,undefined);
  assert.equal(metadata.width,800);
  assert.match(metadata.sha256,/^[a-f0-9]{64}$/);
  assert.deepEqual(metadata.details.provenance,asset().details.provenance);
  const filtered = inspectPage(pkg,{section:'annotations',entity_ids:['feature']}).records[0];
  assert.equal(filtered.image_label,'Image');
  const saved = materializedDocument(pkg);
  const reopened = await loadDocument(saved);
  assert.deepEqual(reopened.assets,pkg.assets);
  assert.deepEqual(reopened.doc.annotations,pkg.doc.annotations);
  assert.equal(summary(reopened).annotations.length,1);
});

test('image anchors validate both dimensions, reference identity and numerical-only operations', async () => {
  for (const change of [
    d => d.annotations[0].anchor.asset_id = 'missing',
    d => d.annotations[0].anchor.dataset_id = 'mixed',
    d => delete d.annotations[0].anchor.coordinates.y,
    d => d.annotations[0].anchor.coordinates.x = [-0.1,0.4],
    d => d.annotations[0].anchor.coordinates.y = [0.3,1.1],
    d => d.annotations[0].anchor.coordinates.y = [0.3,1+Number.EPSILON],
    d => d.annotations[0].anchor.coordinates.y = [0.3,0.3],
    d => d.annotations[0].anchor.coordinates.x = [NaN,0.4],
    d => d.annotations[0].integral = {baseline:{kind:'none'}},
    d => d.annotations[0].entities[0].axis = 'z',
    d => d.views[0].asset_id = 'missing',
    d => delete d.views[0].alt,
    d => d.views[0].series = [],
  ]) { const doc = fixture(); change(doc); await assert.rejects(loadDocument(doc)); }
  const doc = fixture();
  doc.annotations[0].anchor = {asset_id:'photo',kind:'point',coordinates:{x:[0],y:[1]}};
  doc.annotations[0].entities[0].axis = 'y';
  await loadDocument(doc);
});

test('image replacement cannot silently move existing evidence and dangling asset removal is rejected', async () => {
  const pkg = await loadDocument(fixture());
  const update = edit => acceptReport(pkg,{base_revision:pkg.revision,edit},process.cwd(),true);
  await assert.rejects(update({assets:[asset('photo','red')]}),/same asset_id/);
  await assert.rejects(update({remove:{assets:['photo']}}),/asset_id/);
  const result = await update({assets:[asset('new-photo','red')]});
  assert.equal(result.accepted.assets.length,2);
  assert.deepEqual(result.accepted.doc.annotations,pkg.doc.annotations);
});

test('image identity permits metadata changes and explicit re-anchoring while protecting newly attached evidence', async () => {
  const pkg = await loadDocument(fixture());
  const update = (before, edit) => acceptReport(before,{base_revision:before.revision,edit},process.cwd(),true);
  const revised = await update(pkg,{assets:[{...asset(),details:{provenance:{path:'/corrected.pdf',page:3}}}]});
  assert.equal(revised.accepted.assets[0].sha256,pkg.assets[0].sha256);
  assert.equal(revised.accepted.assets[0].details.provenance.page,3);
  const moved = await update(pkg,{assets:[asset('new','red')],
    views:[{...pkg.doc.views[0],asset_id:'new'}],
    annotations:[{...pkg.doc.annotations[0],anchor:{...anchor,asset_id:'new'}}],remove:{assets:['photo']}});
  assert.equal(moved.accepted.doc.annotations[0].anchor.asset_id,'new');
  const unannotated = await loadDocument({...fixture(),annotations:[]});
  await update(unannotated,{assets:[asset('photo','red')]});
  await assert.rejects(update(unannotated,{assets:[asset('photo','red')],annotations:pkg.doc.annotations}),/same asset_id/);
});

test('package-file assets reject undeclared provenance and preserve details independently', async () => {
  for (const provenance of [null, {path:' '}, {path:'/source.pdf',page:0},
    {path:'/source.pdf',page:1.5}, {path:'/source.pdf',note:''}, {path:'/source.pdf',data:'unrelated payload'}]) {
    await assert.rejects(resolveAssets([{...asset(),provenance}]),/Unrecognized key/);
  }
  const input=asset(), [resolved]=await resolveAssets([input]);
  input.details.provenance.path='/changed.pdf';
  assert.equal(resolved.details.provenance.path,'/original/spectrum.pdf');
});

test('image projection preserves proportions and coordinate round trips across resize, crop and portrait images', () => {
  for (const asset of [{width:800,height:400},{width:300,height:1200}]) {
    for (const area of [{left:18,top:12,width:900,height:500},{left:18,top:12,width:340,height:700}]) {
      for (const window of [{x:[0,1],y:[0,1]},{x:[0.2,0.6],y:[0.4,0.9]}]) {
        const camera = fitImageWindow(asset,window,area);
        assert.ok(Math.abs(area.width/(camera.x[1]-camera.x[0])/asset.width-area.height/(camera.y[1]-camera.y[0])/asset.height)<1e-9);
        const projection = createPlotProjection(area,camera,{x:{},y:{direction:'descending'}});
        for (const axis of ['x','y']) for (const v of window[axis])
          assert.ok(Math.abs(projection.unproject(projection.project(v,axis),axis)-v) < 1e-12);
        assert.equal(projection.project(camera.y[0],'y'),area.top);
      }
    }
  }
  assert.deepEqual(navigationAxes({kind:'image'}),['x','y']);
});

test('temporary image regions retain independent asset identities and coordinate-only context', () => {
  const selection = createChatSelection();
  for (const id of ['photo','other-photo']) {
    const region = imageRegion(id,{x:[0.8,0.2],y:[-0.1,0.7]});
    assert.deepEqual(region.coordinates,{x:[0.2,0.8],y:[0,0.7]});
    selection.select({selected_anchor:region,image:imageContext({id,width:800,height:400,data:'not sent',sha256:'hash'})},{collect:true,toggle:false});
  }
  assert.equal(selection.values().length,2);
  assert.equal(selection.values()[0].image.data,undefined);
  assert.match(selection.values()[0].image.coordinate_system,/top-left/);
  assert.equal(imageRegion('photo',{x:[0,0],y:[0,1]}),null);
  selection.replace(selection.values().slice(1));
  assert.equal(selection.values()[0].selected_anchor.asset_id,'other-photo');
});

test('drawing uses decoded intrinsic dimensions, retaining alignment for density-corrected images', () => {
  const image={naturalWidth:400,naturalHeight:200};
  const rect={left:60,top:12,width:800,height:400};
  const calls=[],clips=[],context={drawImage:(...args)=>calls.push(args),save(){},restore(){},beginPath(){},clip(){},rect:(...args)=>clips.push(args)};
  drawImageView(context,image,{x:[0,1],y:[0,1]},rect);
  assert.deepEqual(calls[0],[image,60,12,800,400]);
  drawImageView(context,image,{x:[0.25,0.75],y:[0.5,1]},rect);
  assert.deepEqual(calls[1],[image,-340,-388,1600,800]);
  assert.deepEqual(clips,[[60,12,800,400],[60,12,800,400]]);
});

test('focusing narrow image evidence preserves surrounding context and never stretches it', () => {
  const asset={width:800,height:400},area={width:400,height:500};
  const window=fitImageWindow(asset,{x:[0.3,0.4],y:[0,1]},area);
  assert.deepEqual(window.y,[0,1]);
  assert.ok(Math.abs(window.x[1]-window.x[0]-0.4)<1e-12);
  assert.ok(window.x[0]<=0.3 && window.x[1]>=0.4);
  assert.ok(Math.abs(area.width/(window.x[1]-window.x[0])/asset.width-area.height/(window.y[1]-window.y[0])/asset.height)<1e-9);
});

test('zoom consumes empty viewport space before clipping image edges, with stable anchor alignment', () => {
  for (const asset of [{width:800,height:400},{width:400,height:800}]) {
    const area={left:18,top:0,width:500,height:500};
    const full=fitImageWindow(asset,{x:[0,1],y:[0,1]},area);
    const zoom=Object.fromEntries(['x','y'].map(axis=>[axis,normalize(full[axis].map(v=>0.5+(v-0.5)/1.5),full[axis])]));
    const projection=createPlotProjection(area,zoom,{x:{},y:{direction:'descending'}});
    const calls=[],context={save(){},restore(){},beginPath(){},rect(){},clip(){},drawImage:(...args)=>calls.push(args)};
    drawImageView(context,{},zoom,area);
    const [,left,top,width,height]=calls[0];
    assert.ok(Math.abs(width/height-asset.width/asset.height)<1e-12);
    if(asset.width>asset.height) {assert.ok(top>area.top);assert.ok(top+height<area.top+area.height);}
    else {assert.ok(left>area.left);assert.ok(left+width<area.left+area.width);}
    assert.ok(Math.abs(projection.project(0.3,'x')-(left+0.3*width))<1e-10);
    assert.ok(Math.abs(projection.project(0.7,'y')-(top+0.7*height))<1e-10);
    const dragged=imageRegion('photo',{x:[projection.unproject(left,'x'),projection.unproject(left+width*0.4,'x')],y:[-1,0.7]});
    assert.ok(Math.abs(dragged.coordinates.x[1]-0.4)<1e-12);
    assert.deepEqual(dragged.coordinates.y,[0,0.7]);
  }
});

test('image observations stay scoped and evidence navigation uses the matching image view', () => {
  const session = fixture(), annotation = session.annotations[0];
  session.views.push({id:'other',kind:'image',asset_id:'other-photo',title:'Other image'});
  assert.equal(annotationsForView(session,session.views[0]).length,1);
  assert.equal(annotationsForView(session,session.views[1]).length,0);
  assert.equal(evidenceView(session.views,'other',annotation).id,'image');
  const destination = {report_id:'a'.repeat(24),view_id:'image',annotation_id:'band'};
  assert.equal(validateDestination(destination,session).annotation,annotation);
  assert.throws(() => validateDestination({...destination,view_id:'other'},session),/not displayed/);
});

test('image and spectral sources with the same ID never share observations or links', () => {
  const session=fixture();
  const spectrum={id:'spectrum',kind:'line',title:'Spectrum',series:[{dataset_id:'photo'}]};
  const observation={id:'peak',anchor:{dataset_id:'photo',kind:'point',coordinates:{x:[0.3]}}};
  session.views.push(spectrum);session.annotations.push(observation);
  assert.deepEqual(annotationsForView(session,spectrum).map(a=>a.id),['peak']);
  assert.deepEqual(annotationsForView(session,session.views[0]).map(a=>a.id),['band']);
  assert.equal(evidenceView(session.views,'image',observation).id,'spectrum');
  assert.throws(()=>validateDestination({report_id:'a'.repeat(24),view_id:'image',annotation_id:'peak'},session),/not displayed/);
  assert.throws(()=>validateDestination({report_id:'a'.repeat(24),view_id:'spectrum',annotation_id:'band'},session),/not displayed/);
});

test('image observation selection preserves evidence links and rejects cross-asset membership',async()=>{
 const doc=fixture();doc.views[0].observation_ids=[];
 const pkg=await loadDocument(doc);
 assert.deepEqual(inspectPage(pkg,{section:'annotations',view_id:'image',fields:['id']}).records,[{id:'band'}]);
 assert.equal(validateDestination({report_id:'0'.repeat(24),view_id:'image',annotation_id:'band'},summary(pkg)).annotation.id,'band');
 const retained=materializedDocument(pkg);
 assert.deepEqual(retained.views[0].observation_ids,[]);
 assert.deepEqual(retained.annotations,doc.annotations);
 const other=fixture();other.assets.push(asset('other'));other.annotations.push({id:'foreign',title:'Other',summary:'Other image',anchor:{...anchor,asset_id:'other'}});
 other.views[0].observation_ids=['foreign'];
 await assert.rejects(loadDocument(other),/foreign.*does not belong/);
});


test('image mutation receipts describe the stored selection including none and all',async()=>{
 const before=await loadDocument(fixture());
 for(const ids of [undefined,[],['band']]){
  const doc=fixture();
  if(ids!==undefined)doc.views[0].observation_ids=ids;
  const after=await loadDocument(doc);
  const receipt=mutationReceipt(before,after,{views:doc.views});
  assert.deepEqual(receipt.changes.views.observation_selection,{image:ids===undefined?{mode:'all'}:{mode:'selected',count:ids.length}});
 }
 // Non-plot view kinds must not imply support for observation selection.
 for(const kind of ['molecules','scheme']){
  const view={id:'other',kind,molecule_ids:[],items:[],groups:[],connections:[]};
  const receipt=mutationReceipt(before,{...before,views:[view]},{views:[view]});
  assert.equal(receipt.changes.views.observation_selection,undefined);
 }
});

test('file assets preserve authored details and add source provenance without overwriting values',async t=>{
 const fs=await import('node:fs/promises'),os=await import('node:os'),path=await import('node:path');
 const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-asset-details-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
 const file=path.join(root,'image.svg');await fs.writeFile(file,Buffer.from(asset().data,'base64'));
 for(const details of [undefined,{note:'Acquisition note'},{provenance:{page:2}},{provenance:{path:'/original.pdf',page:2}}]){
  const before=structuredClone(details);const [resolved]=await resolveAssets([{id:'image',file,...(details===undefined?{}:{details})}]);
  assert.equal(resolved.details.provenance.path,details?.provenance?.path??file);assert.deepEqual(details,before);
  assert.equal(resolved.details.note,details?.note);assert.equal(resolved.details.provenance.page,details?.provenance?.page);
  assert.deepEqual(imageContext(resolved).provenance,resolved.details.provenance);
 }
 for(const details of ['Preserve this note',false,0,['array'],{provenance:'External citation'}]){
  const [resolved]=await resolveAssets([{id:'image',file,details}]);assert.deepEqual(resolved.details,details);
 }
});
