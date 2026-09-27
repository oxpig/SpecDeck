"""Fixed reader worker; emits one JSON result and writes float64 arrays."""
import hashlib
import json
from pathlib import Path
import sys
import numpy as np
# Isolated Python ignores the script directory; explicitly load our packaged reader.
import importlib.util
spec = importlib.util.spec_from_file_location('bruker_pdata', Path(__file__).with_name('bruker_pdata.py'))
reader = importlib.util.module_from_spec(spec)
spec.loader.exec_module(reader)

try:
    request = json.load(sys.stdin)
    decoded = reader.read(request['path'])
    out = Path(request['output_dir'])
    arrays = {}
    for name, values in decoded.pop('arrays').items():
        raw = np.asarray(values, dtype='<f8').tobytes()
        file = out / (name + '.f64')
        file.write_bytes(raw)
        arrays[name] = {'file': out.name + '/' + file.name, 'dtype': 'float64-le', 'length': len(raw)//8, 'sha256': hashlib.sha256(raw).hexdigest()}
    decoded['data'] = arrays
    print(json.dumps({'ok': True, 'decoded': decoded}, allow_nan=False))
except Exception as exc:
    code = getattr(exc, 'code', 'missing_file' if isinstance(exc, FileNotFoundError) else 'decode_failed')
    print(json.dumps({'ok': False, 'code': code, 'message': str(exc)}))
