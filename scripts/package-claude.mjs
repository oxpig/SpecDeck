// Package only the shipped plugin, never reports, repository files or caches.
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const source=path.join(root,'plugins/specdeck-dev');
const output=path.resolve(process.argv[2] || path.join(root,'artifacts/specdeck-dev.mcpb'));
execFileSync(process.execPath,[path.join(root,'scripts/build-mcp.mjs'),'--check'],{stdio:'inherit'});
const staging=await fs.mkdtemp(path.join(os.tmpdir(),'specdeck-mcpb-'));
try {
  for(const name of ['manifest.json','src','web','assets','runtime','scripts','skills','THIRD_PARTY_NOTICES.txt'])
    await fs.cp(path.join(source,name),path.join(staging,name),{recursive:true,filter:p=>!p.endsWith('__pycache__')&&!p.endsWith('.pyc')});
  await fs.copyFile(path.join(root,'LICENSE'),path.join(staging,'LICENSE'));
  await fs.mkdir(path.dirname(output),{recursive:true});
  if (!process.env.npm_execpath) throw new Error('Run through npm run package:claude.');
  execFileSync(process.execPath,[process.env.npm_execpath,'exec','--yes','--package=@anthropic-ai/mcpb@2.1.2','--','mcpb','pack',staging,output],{stdio:'inherit'});
} finally {await fs.rm(staging,{recursive:true,force:true});}
