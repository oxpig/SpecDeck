import test from 'node:test';
import assert from 'node:assert/strict';
import {readyRuntime} from '../plugins/specdeck/src/ready-runtime.mjs';
import {runProcess,scienceEnvironment,runtimeHome} from '../plugins/specdeck/src/science-runtime.mjs';

// Exercise the image codecs used by agent plotting/conversion after dependency updates.
test('scientific plots and oriented image copies roundtrip through the managed image libraries', async () => {
  const runtime = await readyRuntime();
  const script = `
import io, json
import numpy as np
from PIL import Image, ImageOps
from matplotlib.figure import Figure
from matplotlib.backends.backend_agg import FigureCanvasAgg
pixels = np.arange(8*12*3, dtype=np.uint8).reshape(8,12,3)
original = Image.fromarray(pixels)
for fmt in ('PNG', 'TIFF', 'WEBP'):
    stream = io.BytesIO()
    original.save(stream, format=fmt, lossless=True)
    stream.seek(0)
    with Image.open(stream) as restored:
        np.testing.assert_array_equal(np.asarray(restored.convert('RGB')), pixels)
exif = Image.Exif(); exif[274] = 6
stream = io.BytesIO(); original.save(stream, format='PNG', exif=exif)
stream.seek(0)
with Image.open(stream) as source:
    upright = ImageOps.exif_transpose(source)
    np.testing.assert_array_equal(np.asarray(upright), np.rot90(pixels, -1))
    assert source.size == (12,8) and upright.size == (8,12)
    assert upright.getexif().get(274) is None
stream = io.BytesIO(); original.save(stream, format='JPEG', quality=95)
stream.seek(0)
with Image.open(stream) as restored:
    restored.load(); assert restored.size == original.size
figure = Figure(figsize=(3,2)); FigureCanvasAgg(figure)
axes = figure.subplots(); axes.plot([0,1,2,3], [0,2,-1,0]); axes.set_xlabel('Shift (ppm)')
stream = io.BytesIO(); figure.savefig(stream, format='png'); stream.seek(0)
with Image.open(stream) as rendered:
    rendered.load(); assert rendered.width > 0 and rendered.height > 0
stream = io.BytesIO(); figure.savefig(stream, format='pdf')
assert stream.getvalue().startswith(b'%PDF-') and b'%%EOF' in stream.getvalue()[-1024:]
print(json.dumps({'lossless_formats':3,'orientation':True,'jpeg':True,'png_plot':True,'pdf_plot':True}))
`;
  const result = JSON.parse(await runProcess(runtime.python,['-I','-c',script],{
    env:await scienceEnvironment(runtimeHome()),capture:true,
  }));
  assert.deepEqual(result,{lossless_formats:3,orientation:true,jpeg:true,png_plot:true,pdf_plot:true});
});
