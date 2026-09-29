"""Tiny synthetic interoperability fixtures; no experimental/private data."""
from pathlib import Path
import struct
import sys
import zlib
import msgpack
import numpy as np

root = Path(sys.argv[1])
root.mkdir(parents=True, exist_ok=True)
def vector(a):
    return struct.pack('<I', len(a)) + np.asarray(a, dtype='<f8').tobytes()
def field(s):
    return s.encode().ljust(1024, b'\0')
def swx(file, scans, *, mismatch=False, profile=False, auxiliary=False, trailing_block=False):
    times = [i * .125 for i in range(len(scans))]
    tic = [sum(y) + (1 if mismatch else 0) for ch, x, y in scans]
    bpc = [max(y) if y else 0 for ch, x, y in scans]
    types = ['<u4', '<u2', '<f8', '<f8']
    values = [[len(x) for ch, x, y in scans], [ch for ch, x, y in scans],
              [v for ch, x, y in scans for v in x], [v for ch, x, y in scans for v in y]]
    payload = struct.pack('<BII', 1, len(scans), len(values[2]))
    for typ, a in zip(types, values):
        b = zlib.compress(np.asarray(a, dtype=typ).tobytes())
        if trailing_block and typ == '<u4':
            b += b'unexpected'
        payload += struct.pack('<I', len(b)) + b
    sections = {2: struct.pack('<H', 2) + field('Sample ESI+') + field('Reference'),
                3: vector(times), 4: vector(tic), 5: vector(bpc),
                10: struct.pack('<H', 1) + field('DataType') + field('Profile' if profile else 'Centroid'),
                6: payload}
    if auxiliary:
        sections[9] = vector([0., .5, 1.]) + vector([2., -3., 4.]) + bytes(24)
    # Deliberately different section order and offsets from the real sample.
    offset = 1469 + 2 + (len(sections) + 2) * 6
    entries = [(1, 1469), (0, 0)]
    for k, v in sections.items():
        entries.append((k, offset)); offset += len(v)
    header = bytes.fromhex('8d9cf9a0000001000600').ljust(1469, b'\0')
    directory = struct.pack('<H', len(entries)) + b''.join(struct.pack('<HI', *e) for e in entries)
    file.write_bytes(header + directory + b''.join(sections.values()))

scans = [(0, [100., 101.], [5., 2.]), (1, [550.], [9.]), (0, [99., 102., 103.], [1., 3., 7.])]
swx(root / 'small.swx', scans)
swx(root / 'longer.swx', scans + [(1, [551., 552.], [4., 8.])])
swx(root / 'mismatch.swx', scans, mismatch=True)
swx(root / 'profile.swx', scans, profile=True)
swx(root / 'empty.swx', scans + [(0, [], [])])
swx(root / 'auxiliary.swx', scans, auxiliary=True)
swx(root / 'trailing-block.swx', scans, trailing_block=True)
swx(root / 'nonfinite.swx', [(0, [100.], [float('nan')])])
raw = (root / 'small.swx').read_bytes()
(root / 'truncated.swx').write_bytes(raw[:-7])
(root / 'unknown.swx').write_bytes(b'NOPE' + raw[4:])
bad = bytearray(raw);struct.pack_into('<I', bad, 1473, 99999999)
(root / 'bad-offset.swx').write_bytes(bad)
root_record = [[] for _ in range(21)]
root_record[6] = [[] for _ in range(10)]
root_record[14] = 'SPECTRALWORKS'
root_record[6][4] = 'SPECTRALWORKS$'
root_record[6][5] = 'SPECTRALWORKS'
c = [0 for _ in range(18)];c[1]='Sample ESI+';c[4]=[[.1, 5.],[.2, 9.]]
p = [0 for _ in range(36)];p[3]=.2;p[27]=[[100., 5.]];p[31]=[[100., 4.],[102., 1.]]
c[17]=[p];root_record[6][0]=[c]
(root / 'processed.swrx').write_bytes(msgpack.packb(root_record))
p[27][0][1] = 2**53 + 1
(root / 'inexact.swrx').write_bytes(msgpack.packb(root_record))
p[27][0][1] = 5.
root_record[14] = 'OTHER'
(root / 'wrong-vendor.swrx').write_bytes(msgpack.packb(root_record))
root_record[14] = 'SPECTRALWORKS'
root_record[6][0][0][17][0].append('unknown-field')
(root / 'unknown.swrx').write_bytes(msgpack.packb(root_record))
