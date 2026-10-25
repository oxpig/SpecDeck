import test from "node:test";
import assert from "node:assert/strict";
import { errorDetails, withCompactValidation } from "../plugins/specdeck/src/errors.mjs";
import { loadDocument } from "../plugins/specdeck/src/package.mjs";
import { inspectReport } from "../plugins/specdeck/src/report-operations.mjs";

test("errors distinguish host socket permission from filesystem access and preserve unknown causes", () => {
  const denied = errorDetails(Object.assign(new Error("listen denied"), {code: "EPERM", syscall: "listen"}));
  assert.match(denied.recovery, /localhost.*permission/);
  assert.doesNotMatch(denied.recovery, /writable/);
  const readonly = errorDetails(Object.assign(new Error("read-only"), {code:"EROFS", path:"/inputs/state"}));
  assert.equal(readonly.path, "/inputs/state");
  assert.match(readonly.recovery, /writable/);
  const unknown = errorDetails(new Error("Unexpected reader failure"));
  assert.deepEqual(unknown, {error:"Unexpected reader failure", code:"operation_failed"});
});

test("inspection describes external grids without arrays or duplicate shape fields", async () => {
  const report = await loadDocument({
    format:"specdeck-report", "schema_version": "2.0.0", id:"grid", title:"External grid",
    datasets:[{id:"data",kind:"grid",source_ids:[],axes:{x:{label:"F2",unit:"ppm",quantity:"nmr_chemical_shift"},y:{label:"F1",unit:"ppm",quantity:"nmr_chemical_shift"},z:{label:"Signal",unit:null}},data:{x:[8,4,0],y:[10,0],z:[0,-5,1,2,3,9]}}],
    views:[{id:"view",title:"Selected axes",kind:"contour",series:[{dataset_id:"data"}],y:{direction:"ascending"}}]
  });
  const result=inspectReport(report),d=result.datasets[0];
  assert.deepEqual(d.lengths,{x:3,y:2,z:6});
  assert.deepEqual(d.bounds,{x:[0,8],y:[0,10],z:[-5,9]});
  assert.equal(d.axes.x.unit,"ppm");
  assert.equal(result.views[0].x.direction,"descending");
  assert.equal(result.views[0].y.direction,"ascending");
  assert.equal(d.data,undefined);
  assert.equal(d.shape,undefined);
});

test("selective inspection pages tab catalogues and filters integral metadata by annotation ID", async () => {
  const { inspectPage } = await import("../plugins/specdeck/src/report-operations.mjs");
  const report = await loadDocument({
    format: "specdeck-report", "schema_version": "2.0.0", id: "integral-inspection", title: "Metadata",
    sources: [{ id: "source", details: {description: "Fixture provenance"} }],
    datasets: [{ id: "trace", kind: "trace", source_ids: ["source"], axes: { x: { label: "X", unit: null }, y: { label: "Y", unit: null } }, data: { x: [1, 2, 3], y: [0, 2, 0] } }],
    views: Array.from({ length: 25 }, (_, i) => ({ id: "view-" + i, title: "View " + i, kind: "line", series: [{ dataset_id: "trace" }] })),
    annotations: [{ id: "area", title: "Test observation", summary: "Integrated region", anchor: { kind: "region", dataset_id: "trace", coordinates: { x: [1, 3] } }, integral: { baseline: { kind: "none" } } }],
  });
  const overview = inspectPage(report, {}, 2);
  assert.equal(overview.records.length, 20);
  assert.equal(overview.total, 25);
  assert.equal(overview.counts.comments, undefined);
  assert.equal(overview.counts.integrals, 1);
  const rest = inspectPage(report, { offset: overview.next_offset, expected_revision: overview.revision });
  assert.equal(rest.records.length, 5);
  assert.equal(rest.next_offset, null);
  assert.deepEqual(inspectPage(report, { section: "sources", ids: ["source"] }).records, report.doc.sources);
  const integral = inspectPage(report, { section: "integrals", ids: ["area"] }).records[0];
  assert.equal(integral.id, "area");
  assert.equal(integral.area, 2);
  assert.equal(integral.x, undefined);
  assert.equal(integral.cumulative, undefined);
  assert.equal(inspectPage(report, { offset: 100 }).next_offset, null);
});

test('validation diagnostics group repeated fields without losing distinct constraints', async () => {
  const {z} = await import('zod');
  const nonblank = z.string().min(1).refine(value => value.trim().length > 0);
  const schema = z.object({annotations:z.array(z.object({details:nonblank.optional(),text:nonblank}))});
  const result = schema.safeParse({annotations:[{details:'',text:'Valid'},{details:'',text:'Valid'},{text:42},{text:' '}]});
  assert.equal(result.success,false);
  const formatted = errorDetails(result.error);
  assert.equal(formatted.code,'operation_failed');
  assert.match(formatted.error,/annotations\[0\]\.details, annotations\[1\]\.details:/);
  assert.match(formatted.error,/annotations\[2\]\.text: Invalid input: expected string, received number/);
  assert.match(formatted.error,/annotations\[3\]\.text: Invalid input/);
  for(const issue of result.error.issues) assert.ok(formatted.error.includes(issue.message));
  assert.equal(formatted.error.split('\n').length,3);
  assert.ok(formatted.error.length < result.error.message.length / 2);
});

test('validation diagnostics preserve unusual paths and unfamiliar failures', async () => {
  const {z} = await import('zod');
  const result = z.object({'a.b':z.string(),a:z.object({b:z.string()})}).safeParse({'a.b':42,a:{b:42}});
  assert.match(errorDetails(result.error).error,/\["a\.b"\], a\.b:/);
  const nested = z.union([z.object({a:z.string()}),z.object({b:z.number()})]).safeParse({});
  assert.match(errorDetails(nested.error).error, /Alternative 1:[\s\S]*a: Invalid input[\s\S]*Alternative 2:[\s\S]*b: Invalid input/);
  const unknown = new z.ZodError([{code:'future_check',path:['x'],message:'Keep full diagnostic',extra:{reason:'unknown'}}]);
  assert.equal(errorDetails(unknown).error,unknown.message);
  const bigint = z.bigint().min(2n).safeParse(1n);
  assert.equal(errorDetails(bigint.error).error,bigint.error.message);
  const sameMessage = new z.ZodError([1,2].map(minimum=>({code:'too_small',origin:'string',minimum,inclusive:true,path:['field'+minimum],message:'Too short'})));
  assert.equal(errorDetails(sameMessage).error.split('\n').length,2);
});


test('nested diagnostics preserve every branch, leaf message and full path in mixed batches', async () => {
  const {z} = await import('zod');
  const normalization = z.union([
    z.object({mode:z.literal('reference'), reference_id:z.string(), value:z.number().positive()}),
    z.object({mode:z.literal('provided'), value:z.number()}),
  ]);
  const integral = z.union([
    z.object({mode:z.literal('computed'), baseline:z.number(), normalization}),
    z.object({mode:z.literal('provided'), area:z.number(), normalization}),
  ]);
  const schema = z.object({annotations:z.array(z.object({title:z.string(), integral}))});
  const parsed = schema.safeParse({annotations:[{title:42,integral:{mode:'provided',area:'two',normalization:{mode:'reference',value:0}}}]});
  assert.equal(parsed.success,false);
  const message = errorDetails(parsed.error).error;
  assert.match(message,/^annotations\[0\]\.title: Invalid input: expected string, received number/);
  assert.match(message,/annotations\[0\]\.integral\.normalization\.reference_id:/);
  assert.match(message,/annotations\[0\]\.integral\.area:/);
  assert.equal((message.match(/Alternative \d:/g)||[]).length,6);
  const checkLeaves = issues => {for(const issue of issues) {assert.ok(message.includes(issue.message));if(issue.errors)issue.errors.forEach(checkLeaves);}};
  checkLeaves(parsed.error.issues);
  assert.ok(message.length < parsed.error.message.length);
  // Formatting must not mutate the diagnostics or input schema.
  assert.deepEqual(schema.safeParse({annotations:[{title:42,integral:{mode:'provided',area:'two',normalization:{mode:'reference',value:0}}}]}).error.issues,parsed.error.issues);
});

test('union variants and unknown nested issues retain diagnostics without false no-match claims', async () => {
  const {z} = await import('zod');
  const xor = z.xor([z.object({a:z.string()}),z.object({b:z.string()})]).safeParse({a:'a',b:'b'});
  assert.equal(xor.success,false);
  assert.equal(errorDetails(xor.error).error,xor.error.message);
  const discriminated = z.discriminatedUnion('kind',[
    z.object({kind:z.literal('a'),a:z.string()}),z.object({kind:z.literal('b'),b:z.string()})
  ]).safeParse({kind:'c'});
  assert.equal(errorDetails(discriminated.error).error,discriminated.error.message);
  const unknown = {code:'future_check',path:['a.b'],message:'Keep extra diagnostic',extra:{reason:'future constraint'}};
  const error = new z.ZodError([
    {code:'invalid_union',path:['records',2],message:'Original union message',errors:[[unknown],[{code:'custom',path:['leaf'],message:'Custom failure',params:{meaning:'retain'}}]]},
    {code:'invalid_type',expected:'string',path:['title'],message:'Expected a string'},
  ]);
  const text = errorDetails(error).error;
  assert.ok(text.includes(new z.ZodError([{...unknown,path:['records',2,'a.b']}]).message.split('\n').map(line=>'    '+line).join('\n')));
  assert.match(text,/Original union message\n  Alternative 1:/);
  assert.match(text,/future constraint/);assert.match(text,/retain/);
  assert.match(text,/\ntitle: Expected a string$/);
});


test('compact validation adapter preserves schema, acceptance, transformations and async refinements', async () => {
  const {z}=await import('zod');
  const schema=z.strictObject({
    label:z.string().trim().min(1),
    records:z.array(z.strictObject({value:z.union([z.number(),z.literal(null)])})),
    metadata:z.object({}).passthrough().optional(),
  });
  const adapted=withCompactValidation(schema);
  assert.notEqual(adapted['~standard'],schema['~standard']);
  for(const io of ['input','output']) assert.deepEqual(
    adapted['~standard'].jsonSchema[io]({target:'draft-2020-12'}),
    schema['~standard'].jsonSchema[io]({target:'draft-2020-12'}));
  for(const input of [
    {label:' ok ',records:[{value:1},{value:null}],metadata:{note:'Keep me'}},
    {label:' ',records:[]},
    {label:'ok',records:[{value:'invalid'}]},
    {label:'ok',records:[],extra:true},
    {},null,
  ]) {
    const before=structuredClone(input);
    const original=await schema['~standard'].validate(input);
    const actual=await adapted['~standard'].validate(input);
    if(original.issues) assert.deepEqual(actual,{issues:[{message:errorDetails(new z.ZodError(original.issues)).error}]});
    else assert.deepEqual(actual,original);
    assert.deepEqual(input,before);
  }
  const asyncSchema=z.string().refine(async v=>v==='ok','Use ok');
  for(const value of ['ok','bad']) {
    const original=await asyncSchema['~standard'].validate(value);
    const result=await withCompactValidation(asyncSchema)['~standard'].validate(value);
    assert.equal(Boolean(result.issues),Boolean(original.issues));
    if(!original.issues) assert.deepEqual(result,original);
  }
});

test('unknown-field diagnostics group equivalent failures and preserve different keys and unfamiliar context', async () => {
  const {z}=await import('zod');
  const schema=z.array(z.strictObject({id:z.string()}));
  const result=schema.safeParse([{id:'a',note:'one'},{id:'b',note:'two'},{id:'c',typo:true}]);
  assert.equal(errorDetails(result.error).error,'[0], [1]: Unrecognized key: "note"\n[2]: Unrecognized key: "typo"');
  const future=new z.ZodError([{code:'unrecognized_keys',keys:['note'],path:['x'],message:'Unknown key',extra:'Preserve new constraint'}]);
  assert.equal(errorDetails(future).error,future.message);
});

test('identical union failures share alternatives without interrupting ordinary error grouping', async () => {
  const {z}=await import('zod');
  const schema=z.object({records:z.array(z.object({
    title:z.string(),
    anchor:z.union([
      z.strictObject({x:z.array(z.number())}),
      z.strictObject({asset_id:z.string(),y:z.number()}),
    ]),
  }))});
  const parsed=schema.safeParse({records:Array.from({length:3},()=>({title:42,anchor:{x:['bad']}}))});
  const before=structuredClone(parsed.error.issues);
  const text=errorDetails(parsed.error).error;
  assert.match(text,/records\[0\]\.title, records\[1\]\.title, records\[2\]\.title: Invalid input/);
  assert.match(text,/records\[0\]\.anchor, records\[1\]\.anchor, records\[2\]\.anchor: Invalid input/);
  assert.equal((text.match(/Alternative \d:/g)||[]).length,2);
  assert.match(text,/Paths below are relative to each listed location/);
  assert.match(text,/Alternative 1:\n    x\[0\]: Invalid input: expected number, received string/);
  assert.match(text,/Alternative 2:[\s\S]*asset_id: Invalid input:[\s\S]*y: Invalid input:[\s\S]*Unrecognized key: "x"/);
  assert.deepEqual(parsed.error.issues,before);
});

test('union grouping preserves different constraints, relative paths, branch order and non-JSON context', async () => {
  const {z}=await import('zod');
  const base={code:'invalid_union',message:'Invalid input',errors:[
    [{code:'too_small',origin:'number',minimum:1,inclusive:true,path:['value'],message:'Too small'}],
    [{code:'invalid_type',expected:'string',path:['label'],message:'Expected string'}],
  ]};
  const variants=Array.from({length:6},()=>structuredClone(base));
  variants[1].errors[0][0].minimum=2; // Same message, different constraint.
  variants[2].errors[0][0].path=['other'];
  variants[3].errors.reverse();
  variants[4].errors[0][0].extra=undefined; // JSON signatures match; complete structures do not.
  variants[5].errors[0][0].minimum=2n; // Non-JSON values must not break formatting.
  const issues=[{...base,path:['r',0]},{...structuredClone(base),path:['r',1]},
    ...variants.slice(1).map((v,i)=>({...v,path:['r',i+2]}))];
  const text=errorDetails(new z.ZodError(issues)).error;
  assert.match(text,/r\[0\], r\[1\]: Invalid input/);
  assert.equal((text.match(/Paths below are relative/g)||[]).length,1);
  for(let i=2;i<7;i++) assert.ok(text.includes(`r[${i}]: Invalid input\n  Alternative 1:`));
  assert.equal((text.match(/Alternative 1:/g)||[]).length,6);
  assert.match(text,/r\[3\]\.other: Too small/);
  assert.match(text,/r\[4\]: Invalid input\n  Alternative 1:\n    r\[4\]\.label: Expected string/);
  // Unknown failures keep their full diagnostics, even across compact groups.
  const unknown={code:'future_check',path:['x'],message:'Keep me',extra:{constraint:'unknown'}};
  const mixed=new z.ZodError([unknown,...issues,{...unknown,path:['y']}]);
  const formatted=errorDetails(mixed).error;
  assert.ok(formatted.startsWith(new z.ZodError([unknown]).message));
  assert.ok(formatted.endsWith(new z.ZodError([{...unknown,path:['y']}]).message));
});

test('regex diagnostics group complete constraints and preserve custom messages, patterns and flags',async()=>{
  const {z}=await import('zod');
  const pattern=/^peak-[\d]+$/i;
  const schema=z.array(z.string().regex(pattern));
  const parsed=schema.safeParse([' ','bad']);
  const original=structuredClone(parsed.error.issues);
  const text=errorDetails(parsed.error).error;
  assert.equal(text,'[0], [1]: '+parsed.error.issues[0].message);
  assert.ok(text.includes(pattern.toString()));
  assert.deepEqual(parsed.error.issues,original);
  const custom=z.object({
    a:z.string().regex(/^a/, 'Bad ID'),
    b:z.string().regex(/z$/i, 'Bad ID'),
    both:z.string().regex(/^a/, 'Bad ID').regex(/z$/i, 'Bad ID'),
  }).safeParse({a:'x',b:'x',both:'x'});
  assert.equal(errorDetails(custom.error).error,
    'a: Bad ID (pattern: /^a/)\nb: Bad ID (pattern: /z$/i)\nboth: Bad ID (pattern: /^a/); Bad ID (pattern: /z$/i)');
});

test('unfamiliar regex diagnostics and other formats retain full output',async()=>{
  const {z}=await import('zod');
  const base={code:'invalid_format',format:'regex',origin:'string',pattern:'/^a$/',path:['id'],message:'Bad ID'};
  for(const issue of [
    {...base,extra:'Retain context'}, {...base,pattern:undefined}, {...base,pattern:42},
    {...base,origin:'future-origin'}, {...base,format:'email'}, {...base,format:'future-format'},
  ]){
    const error=new z.ZodError([issue]);
    assert.equal(errorDetails(error).error,error.message);
  }
});

test('known UUID and datetime errors also compact through handler error reporting',async()=>{
  const {z}=await import('zod');
  for(const [schema,message] of [[z.string().uuid(),'Invalid UUID'],[z.iso.datetime(),'Invalid ISO datetime']]){
    const result=z.object({value:schema}).safeParse({value:'invalid'});
    assert.equal(result.success,false);
    assert.equal(errorDetails(result.error).error,'value: '+message);
  }
});

test('nested regex failures preserve alternatives and compact adapter acceptance',async()=>{
  const {z}=await import('zod');
  const schema=z.array(z.union([
    z.object({id:z.string().regex(/^peak-\d+$/,'Use a peak ID')}),
    z.object({id:z.string().regex(/^other-\d+$/,'Use another ID')}),
  ]));
  const input=[{id:'bad'},{id:'bad'}];
  const parsed=schema.safeParse(input);
  const text=errorDetails(parsed.error).error;
  assert.ok(text.startsWith('[0], [1]: Invalid input\n  Paths below are relative to each listed location.'));
  assert.equal((text.match(/Alternative \d:/g)||[]).length,2);
  assert.ok(text.includes('id: Use a peak ID (pattern: /^peak-\\d+$/)'));
  assert.ok(text.includes('id: Use another ID (pattern: /^other-\\d+$/)'));
  const adapter=withCompactValidation(schema)['~standard'];
  assert.deepEqual(await adapter.validate(input),{issues:[{message:text}]});
  assert.deepEqual(input,[{id:'bad'},{id:'bad'}]);
  const valid=[{id:'peak-1'},{id:'other-3'}];
  assert.deepEqual(await adapter.validate(valid),await schema['~standard'].validate(valid));
});
