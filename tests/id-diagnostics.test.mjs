import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {idList, quotedID, recordIDsError} from '../plugins/specdeck/src/id-diagnostics.mjs';
import {resolveAssets} from '../plugins/specdeck/src/assets.mjs';
import {withCompactValidation} from '../plugins/specdeck/src/errors.mjs';
import {id,z} from '../plugins/specdeck/src/report-schema.mjs';

test('ID messages bound and quote values while preserving validation compaction', async()=>{
  assert.equal(recordIDsError(['a','b','a'],'views'),'views: duplicate IDs: "a"');
  assert.match(recordIDsError(['.'],'views'),/invalid ID "\."/);
  assert.equal(quotedID('a"b'),JSON.stringify('a"b'));
  const many=idList(Array.from({length:10000},(_,i)=>'a'.repeat(10000)+i));
  assert.ok(many.length<750);assert.match(many,/and 9995 more/);
  const schema=withCompactValidation(z.object({ids:z.array(id)}));
  const r=await schema['~standard'].validate({ids:Array(100).fill('bad+id')});
  const message=r.issues[0].message;
  assert.equal((message.match(/invalid ID/g)||[]).length,1);assert.ok(message.length<1500);
  const different=await schema['~standard'].validate({ids:Array.from({length:100},(_,i)=>'bad+'+i)});
  assert.equal(different.issues[0].message.split('\n').length,1);
  assert.match(different.issues[0].message,/and 95 more/);
  assert.ok(different.issues[0].message.length<1700);
  const huge=await withCompactValidation(id)['~standard'].validate('a'.repeat(10000)+'+');
  assert.ok(huge.issues[0].message.length<300);
  for(const value of ['.', '..', 'a+b', '(x)', 'é']) assert.equal(id.safeParse(value).success,false);
  for(const value of ['a', 'a_b.c-d', '123']) assert.equal(id.safeParse(value).success,true);
});

test('asset errors distinguish empty/unknown bytes without weakening SVG or binary validation',async t=>{
  const root=await fs.mkdtemp(path.join(os.tmpdir(),'sd-asset-diagnostic-'));t.after(()=>fs.rm(root,{recursive:true,force:true}));
  const file=path.join(root,'empty.png');await fs.writeFile(file,'');
  await assert.rejects(resolveAssets([{id:'empty',file}]),{message:'Asset "empty": image data is empty'});
  await assert.rejects(resolveAssets([{id:'inline',data:'='}]),{message:'Asset "inline": image data is empty'});
  const image=text=>({id:'image',data:Buffer.from(text).toString('base64')});
  await assert.rejects(resolveAssets([image('not an image')]),{message:'Asset "image": unrecognised image format; expected PNG, WebP or SVG'});
  const svg='<svg xmlns="http://www.w3.org/2000/svg" width="20" height="10"><rect width="20" height="10"/></svg>';
  for(const prefix of ['', ' \n', '\uFEFF', '<?xml version="1.0"?>\n', '<!-- sample -->\n', '\uFEFF <?xml version="1.0"?> <!-- sample --> ']){
    const [result]=await resolveAssets([image(prefix+svg)]);assert.equal(result.mime_type,'image/svg+xml');assert.equal(result.width,20);
  }
  for(const text of ['<svg width="20" height="10">','<!DOCTYPE svg>'+svg,'<svg width="20" height="10"><script/></svg>']){
    await assert.rejects(resolveAssets([image(text)]),e=>/SVG/.test(e.message)&&!/unrecognised image/.test(e.message));
  }
  await assert.rejects(resolveAssets([{id:'png',data:Buffer.from([137,80,78,71,13,10,26,10]).toString('base64')}]),/Invalid PNG/);
  const webp=Buffer.alloc(16);webp.write('RIFF');webp.write('WEBP',8);webp.write('NOPE',12);
  await assert.rejects(resolveAssets([{id:'webp',data:webp.toString('base64')}]),/Unsupported WebP encoding/);
  await assert.rejects(resolveAssets([image(svg),image(svg)]),{message:'assets: duplicate IDs: "image"'});
});
