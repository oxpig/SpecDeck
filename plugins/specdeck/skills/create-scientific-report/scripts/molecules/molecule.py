"""Draw molecules from a SpecDeck report export with SpecDeck's own depiction code from the plugin.

Usage (needs a Python with RDKit, such as SpecDeck's science runtime):
  python molecule.py EXPORT_DIR                  list the molecules: id, SMILES, title
  python molecule.py EXPORT_DIR ID [ID ...] --out figs [--bond 14.4]

Writes figs/<ID>.svg. Each drawing keeps the saved depiction (layout, stereo bonds, labels) and is sized for print
so that a bond prints at about --bond pt (default 14.4 pt, 5.1 mm); place it with natural(image(...)).
"""
import argparse, json, math, pathlib, re, sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[4] / 'src'))
from draw_molecules import depict  # noqa: E402

DRAWN_BOND = 30  # px: SpecDeck draws with a fixed bond length of 30 px on a 360 × 220 px canvas
PAD = 6          # px of white space kept around the drawing


def extent(svg):
    """Bounding box of every path point (bonds and the glyph outlines RDKit draws for labels)."""
    xs, ys = [], []
    for d in re.findall(r"\sd='([^']*)'", svg):
        tokens = re.findall(r'[A-Za-z]|-?\d*\.?\d+(?:e-?\d+)?', d)
        cmd, args = None, []
        for t in tokens:
            if t.isalpha():
                cmd, args = t.upper(), []
                continue
            args.append(float(t))
            n = {'M': 2, 'L': 2, 'T': 2, 'Q': 4, 'S': 4, 'C': 6, 'A': 7}.get(cmd, 2)
            if len(args) == n:
                pts = args[-2:] if cmd == 'A' else args
                xs += pts[0::2]; ys += pts[1::2]; args = []
    return min(xs), min(ys), max(xs), max(ys)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('export')
    ap.add_argument('ids', nargs='*')
    ap.add_argument('--out', default='figs')
    ap.add_argument('--bond', type=float, default=14.4, help='printed bond length in pt')
    a = ap.parse_args()
    if not math.isfinite(a.bond) or not 0 < a.bond <= 100:
        ap.error('--bond must be between 0 and 100 pt')
    if any(not re.fullmatch(r'[A-Za-z0-9_.-]+', mid) or mid in ('.', '..') for mid in a.ids):
        ap.error('Invalid molecule ID')
    report = json.loads((pathlib.Path(a.export) / 'report.json').read_text())
    molecules = report.get('molecules') or {}
    if not a.ids:
        for mid, m in molecules.items():
            print(f"{mid}\t{m.get('smiles', '')}\t{m.get('title', '')}")
        return
    out = pathlib.Path(a.out)
    out.mkdir(parents=True, exist_ok=True)
    scale = a.bond / DRAWN_BOND
    for mid in a.ids:
        if mid not in molecules:
            sys.exit(f'No molecule "{mid}" in {a.export}; run without IDs to list them')
        svg = depict(molecules[mid])['svg']
        # Crop to the drawing and give it a print size in pt; the drawing keeps its own coordinates.
        x0, y0, x1, y1 = extent(svg)
        x0, y0, w, h = x0 - PAD, y0 - PAD, x1 - x0 + 2 * PAD, y1 - y0 + 2 * PAD
        svg = re.sub(r"width='[\d.]+px' height='[\d.]+px'(\s+viewBox='[^']*')?",
                     f"width='{w * scale:.2f}pt' height='{h * scale:.2f}pt' viewBox='{x0:.1f} {y0:.1f} {w:.1f} {h:.1f}'", svg, count=1)
        svg = re.sub(r"<rect style='opacity:1.0;fill:#FFFFFF[^>]*>\s*</rect>", '', svg, count=1)
        target = out / f'{mid}.svg'
        if target.is_symlink():
            sys.exit(f'Refusing to overwrite symbolic link: {target}')
        target.write_text(svg)
        print(f"{out / (mid + '.svg')}\t{w * scale * 25.4 / 72:.1f} × {h * scale * 25.4 / 72:.1f} mm")


if __name__ == '__main__':
    main()
