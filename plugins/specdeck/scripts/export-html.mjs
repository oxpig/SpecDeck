#!/usr/bin/env node
import {parseArgs} from 'node:util';
import {exportHTML} from '../src/html-export.mjs';
try {
  const {values}=parseArgs({options:{package:{type:'string'},report:{type:'string'},library:{type:'string'},output:{type:'string'},quality:{type:'string',default:'compact'},view:{type:'string'},revision:{type:'string'},help:{type:'boolean'}},strict:true,allowPositionals:false});
  if(values.help) console.log('export-html --package /path/report.json | --report REPORT_ID [--library /path/library]\n  --output /path/new.html [--quality compact|lossless] [--view VIEW_ID] [--revision EXPECTED_REVISION]');
  else console.log(JSON.stringify(await exportHTML({package_path:values.package,report_id:values.report,library:values.library,output:values.output,quality:values.quality,view_id:values.view,expected_revision:values.revision})));
} catch(error) {console.error(error.message);process.exitCode=1;}
