import fs from 'node:fs/promises';
import path from 'node:path';
export async function brukerFixture(root, { grid = false, big = false, floating = false } = {}) {
  const directory = path.join(root, '1', 'pdata', '1');
  await fs.mkdir(directory, { recursive: true });
  const params = offset => `##TITLE= Independent test fixture\n##$SI= 4\n##$XDIM= 2\n##$SF= 100\n##$SW_p= ${offset === 10 ? 400 : 800}\n##$OFFSET= ${offset}\n##$NC_proc= 1\n##$BYTORDP= ${big ? 1 : 0}\n##$DTYPP= ${floating ? 2 : 0}\n##END=\n`;
  await fs.writeFile(path.join(directory, 'procs'), params(10));
  if (grid) await fs.writeFile(path.join(directory, 'proc2s'), params(20));
  const values = grid ? [1,-2,5,6,3,4,7,8,9,10,13,14,11,12,15,16] : [1,-2,3,4];
  const data = Buffer.alloc(values.length * (floating ? 8 : 4));
  const method = floating ? (big ? 'writeDoubleBE' : 'writeDoubleLE') : (big ? 'writeInt32BE' : 'writeInt32LE');
  values.forEach((v,i) => data[method](v, i*(floating ? 8:4)));
  await fs.writeFile(path.join(directory, grid ? '2rr' : '1r'), data);
  return directory;
}
