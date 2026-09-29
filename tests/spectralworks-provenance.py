"""A changed source path must not change provenance for an already-read snapshot."""
import hashlib
from pathlib import Path
import sys
from unittest.mock import patch

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'plugins/specdeck-dev/src/readers'))
import spectralworks

root = Path(sys.argv[1])
read_bytes = spectralworks.read_bytes

for filename, reader in [('small.swx', spectralworks.read_swx),
                         ('processed.swrx', spectralworks.read_swrx)]:
    source = root / filename
    original = source.read_bytes()
    def read_then_replace(path):
        result = read_bytes(path)
        # Model an acquisition/export replacing the file after it was read.
        source.write_bytes(b'replacement file')
        return result
    try:
        with patch.object(spectralworks, 'read_bytes', side_effect=read_then_replace):
            decoded = reader(source)
        assert decoded['files'][0]['sha256'] == hashlib.sha256(original).hexdigest()
        assert decoded['datasets']
    finally:
        source.write_bytes(original)
print('SWX and SWRX provenance matches decoded bytes despite source replacement')
