import test from 'node:test';
import assert from 'node:assert/strict';
import {z} from '../plugins/specdeck/src/report-schema.mjs';
import {withCompactValidation} from '../plugins/specdeck/src/errors.mjs';

const validate = (schema,value) => withCompactValidation(schema)['~standard'].validate(value);
test('UUID and datetime failures are compact while valid values and constraints stay intact', async()=>{
  const schema=z.object({folder_id:z.string().uuid().nullable(),after:z.iso.datetime({offset:true}),before:z.iso.datetime({offset:true})});
  const input={folder_id:'unfiled',after:'bad',before:'bad'};
  const result=await validate(schema,input);
  assert.equal(result.issues[0].message,'folder_id: Invalid UUID\nafter, before: Invalid ISO datetime');
  for(const folder_id of [null,'550e8400-e29b-41d4-a716-446655440000']) {
    const good={folder_id,after:'2026-10-25T00:00:00Z',before:'2026-10-25T00:00:00+01:00'};
    assert.deepEqual(await validate(schema,good),{value:good});
  }
  for(const after of ['2026-02-30T00:00:00Z','2026-10-25T00:00:00','nonsense']) {
    assert.ok((await validate(schema,{folder_id:null,after,before:'2026-10-25T00:00:00Z'})).issues);
  }
  const regex=await validate(z.object({id:z.string().regex(/^abc$/)}),{id:'bad'});
  assert.match(regex.issues[0].message,/\/\^abc\$\//);
});

test('unfamiliar formats and diagnostic fields retain their complete original issues', async()=>{
  for(const issue of [
    {code:'invalid_format',origin:'string',format:'future_format',pattern:'/future/',path:['value'],message:'Future error'},
    {code:'invalid_format',origin:'string',format:'uuid',pattern:'/uuid/',path:['value'],message:'Invalid UUID',new_constraint:{required:true}},
  ]) {
    const result=await validate({'~standard':{version:1,vendor:'test',validate:()=>({issues:[issue]})}},null);
    assert.deepEqual(JSON.parse(result.issues[0].message),[issue]);
  }
});
