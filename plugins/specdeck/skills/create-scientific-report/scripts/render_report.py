#!/usr/bin/env python3
"""Draft local renderer: semantic JSON -> HTML/Chromium -> PDF + partial layout audit."""
import argparse, base64, hashlib, html, io, json, os, re, shutil, subprocess, sys, tempfile, time
from html.parser import HTMLParser
from pathlib import Path
ROOT=Path(__file__).resolve().parents[1]
ASSETS=ROOT/'assets'
STYLE=json.loads((ASSETS/'style.json').read_text())

def digest(p):return hashlib.sha256(Path(p).read_bytes()).hexdigest()
def esc(s):return html.escape(str(s),quote=True)
class Inline(HTMLParser):
    allowed={'b','strong','i','em','sub','sup','br','a'}
    def __init__(self):super().__init__(convert_charrefs=True);self.parts=[];self.stack=[]
    def handle_starttag(self,tag,attrs):
        if tag not in self.allowed:raise ValueError('Unsupported inline tag: '+tag)
        attrs=dict(attrs)
        if tag=='a':
            url=attrs.pop('href','')
            if not re.match(r'^(https://|http://|mailto:)',url):raise ValueError('Links require https/http/mailto')
            attr=' href="'+esc(url)+'"'
        else:attr=''
        if attrs:raise ValueError('Inline styles and extra attributes are unsupported')
        self.parts.append('<'+tag+attr+'>')
        if tag!='br':self.stack.append(tag)
    def handle_endtag(self,tag):
        if not self.stack or self.stack.pop()!=tag:raise ValueError('Unbalanced inline tags')
        self.parts.append('</'+tag+'>')
    def handle_data(self,data):self.parts.append(esc(data))
    def handle_comment(self,data):raise ValueError('Comments are unsupported')
    def handle_decl(self,data):raise ValueError('Declarations are unsupported')

def rich(s):
    p=Inline();p.feed(str(s));p.close()
    if p.stack:raise ValueError('Unclosed inline tags')
    return ''.join(p.parts)
def plain(s):return html.unescape(re.sub('<[^>]+>','',str(s)))
def contained(base,name):
    p=(base/name).resolve()
    if not p.is_relative_to(base.resolve()):raise ValueError('Asset must stay inside the report input directory')
    if not p.is_file():raise ValueError('Missing asset: '+name)
    return p

def image_uri(p):
    kind={'.svg':'image/svg+xml','.png':'image/png','.jpg':'image/jpeg','.jpeg':'image/jpeg'}.get(p.suffix.lower())
    if not kind:raise ValueError('Figures must be SVG, PNG or JPEG')
    if kind=='image/svg+xml':
        import xml.etree.ElementTree as E
        r=E.fromstring(p.read_bytes())
        for el in r.iter():
            if el.tag.split('}')[-1] in {'script','foreignObject'}:raise ValueError('SVG contains active or external styling content')
            if el.tag.split('}')[-1]=='style' and re.search(r'@|url\(',el.text or '',re.I):raise ValueError('SVG external CSS is unsupported')
            for k,v in el.attrib.items():
                if k.lower().startswith('on') or (k.split('}')[-1]=='href' and not v.startswith(('#','data:image/'))):raise ValueError('SVG external resources are unsupported')
                if re.search(r'url\(\s*["\']?(?!#)',v,re.I):raise ValueError('SVG external style references unsupported')
    return 'data:'+kind+';base64,'+base64.b64encode(p.read_bytes()).decode()

def browser_path(arg):
    candidates=[arg,os.environ.get('SPECDECK_CHROME'),shutil.which('chromium'),shutil.which('chromium-browser'),shutil.which('google-chrome'),'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome']
    for root in [os.environ.get('PROGRAMFILES'),os.environ.get('PROGRAMFILES(X86)'),os.environ.get('LOCALAPPDATA')]:
        if root:candidates.append(str(Path(root)/'Google/Chrome/Application/chrome.exe'))
    for c in candidates:
        if c and Path(c).is_file():return str(Path(c).resolve())
    raise ValueError('Chromium/Chrome not found. Supply --chrome PATH or SPECDECK_CHROME; nothing is installed automatically.')

def build(doc,base,layout):
    for key in ['title','abstract','blocks']:
        if not doc.get(key):raise ValueError('Required field: '+key)
    files=[];out=[];anchors=[];fig=table=0
    for b in doc['blocks']:
        t=b['type']
        if t in ('paragraph','reference'):out.append('<p'+(' class="reference"' if t=='reference' else '')+'>'+rich(b['text'])+'</p>')
        elif t=='heading':
            text=plain(b['text']);out.append('<h2>'+rich(b['text'])+'</h2>');anchors.append({'kind':'heading','text':text})
        elif t=='figure':
            fig+=1;src=b['src'];src=src[layout] if isinstance(src,dict) else src;p=contained(base,src);files.append(p)
            kind=b.get('kind','spectrum')
            if kind not in ('spectrum','hero','scheme'):raise ValueError('Unknown figure kind')
            cap=f'Figure {fig}.';out.append(f'<figure class="{kind}"><img alt="{esc(b.get("alt",plain(b["caption"])))}" src="{image_uri(p)}"><figcaption><b>{cap}</b> {rich(b["caption"])}</figcaption></figure>');anchors.append({'kind':'caption','text':cap})
        elif t=='table':
            table+=1;rows=b['rows'];n=len(b['headers'])
            if not n or any(len(r)!=n for r in rows):raise ValueError('Inconsistent table columns')
            cap=f'Table {table}.';out.append('<div class="tableblock"><div class="tablecaption"><b>'+cap+'</b> '+rich(b['caption'])+'</div><table><thead><tr>'+''.join('<th>'+rich(x)+'</th>' for x in b['headers'])+'</tr></thead><tbody>'+''.join('<tr>'+''.join('<td>'+rich(x)+'</td>' for x in row)+'</tr>' for row in rows)+'</tbody></table><div class="tablenote">'+rich(b.get('note',''))+'</div></div>');anchors.append({'kind':'table_caption','text':cap})
        else:raise ValueError('Unknown block type: '+t)
    fonts=[];faces=[]
    for family in ['Sans','Serif']:
        for variant,weight,italic in [('Regular',400,'normal'),('Bold',700,'normal'),('Italic',400,'italic'),('BoldItalic',700,'italic')]:
            p=ASSETS/'fonts'/f'Liberation{family}-{variant}.ttf';fonts.append(p)
            faces.append('@font-face{font-family:Report'+family+';font-weight:'+str(weight)+';font-style:'+italic+';src:url(data:font/ttf;base64,'+base64.b64encode(p.read_bytes()).decode()+')}')
    style=STYLE;credit=doc.get('generated_by','Report generated using SpecDeck')
    # JSON string quoting yields a safe CSS quoted string; no user-authored CSS is accepted.
    page=f'@page{{size:A4;margin:{style["top_margin_pt"]}pt {style["side_margin_pt"]}pt {style["bottom_margin_pt"]}pt;@bottom-left{{content:{json.dumps(credit)};font:7pt ReportSans;color:#777}}@bottom-right{{content:counter(page);font:7pt ReportSans;color:#777}}}}'
    variables=f':root{{--title:{style["title_pt"]}pt;--body:{style[layout+"_body_pt"]}pt;--figure:{style[layout+"_figure_width_pt"]}pt;--caption:{style["caption_pt"]}pt;--gap:{style["column_gap_pt"]}pt;--teal:{style["teal"]}}}'
    css=''.join(faces)+page+variables+(ASSETS/'shared.css').read_text()+(ASSETS/(layout+'.css')).read_text()
    template=(ASSETS/'report.html').read_text();values={'TITLE':esc(doc['title']),'ABSTRACT':rich(doc['abstract']),'LAYOUT':layout,'CSS':css,'BODY':''.join(out)}
    rendered=re.sub(r'@@([A-Z]+)@@',lambda m:values[m[1]],template)
    return rendered,files,fonts,anchors

def stamp(raw,out,doc):
    from pypdf import PdfReader,PdfWriter
    from reportlab.pdfgen.canvas import Canvas
    from reportlab.pdfbase import pdfmetrics
    from reportlab.pdfbase.ttfonts import TTFont
    from reportlab.lib.colors import HexColor
    for name,variant in [('ReportSans','Regular'),('ReportSans-Bold','Bold')]:pdfmetrics.registerFont(TTFont(name,str(ASSETS/'fonts'/f'LiberationSans-{variant}.ttf')))
    writer=PdfWriter()
    for page in PdfReader(raw).pages:
        w,h=float(page.mediabox.width),float(page.mediabox.height);buf=io.BytesIO();c=Canvas(buf,pagesize=(w,h));baseline=h-38
        c.setFillColor(HexColor(STYLE['teal']));c.setFont('ReportSans-Bold',STYLE['brand_pt']);c.drawString(49,baseline,'SpecDeck')
        p=c.beginPath();cx=37.5;cy=baseline+5.7;r=5.7;p.moveTo(cx,cy+r);p.lineTo(cx+r,cy);p.lineTo(cx,cy-r);p.lineTo(cx-r,cy);p.close();c.drawPath(p,fill=1,stroke=0)
        c.setFillColor(HexColor('#666666'));c.setFont('ReportSans',8);c.drawRightString(w-32,baseline,doc.get('report_type','Scientific report'))
        c.setStrokeColor(HexColor('#dddddd'));c.setLineWidth(.5);c.line(32,h-56,w-32,h-56);c.save();page.merge_page(PdfReader(buf).pages[0]);writer.add_page(page)
    writer.add_metadata({'/Title':doc['title'],'/Author':doc.get('generated_by','Report generated using SpecDeck')})
    with out.open('wb') as f:writer.write(f)

def inspect(pdf,anchors,layout):
    import pdfplumber
    result={'scope':'PDF text positions only; graphic overlap, axis labels, semantic correctness and figure-caption attachment are not fully validated','errors':[],'warnings':[],'anchors':[],'pages':[]}
    with pdfplumber.open(pdf) as r:
        for n,p in enumerate(r.pages,1):
            chars=[c for c in p.chars if c['text'].strip()]
            outside=[c for c in chars if c['x0']<0 or c['x1']>p.width+.5 or c['top']<0 or c['bottom']>p.height+.5]
            if outside:result['errors'].append(f'Page {n}: {len(outside)} text characters outside page bounds')
            if not chars:result['errors'].append(f'Page {n}: no extractable text')
            result['pages'].append({'page':n,'width':p.width,'height':p.height,'text_characters':len(chars)})
        for a in anchors:
            matches=[];pattern=r'\s+'.join(re.escape(w) for w in a['text'].split())
            for n,p in enumerate(r.pages,1):
                regions=[p] if layout=='single' else [p.crop((0,0,p.width/2,p.height)),p.crop((p.width/2,0,p.width,p.height))]
                for region in regions:
                    for m in region.search(pattern):matches.append({'page':n,'bbox':[round(m[k],2) for k in ['x0','top','x1','bottom']]})
            result['anchors'].append(dict(a,matches=matches))
            if not matches:result['warnings'].append('Could not locate text anchor: '+a['text'])
        if len(r.pages)>1 and result['pages'][-1]['text_characters']<600:result['warnings'].append('Last page contains little text; inspect whether this is intentional')
    return result

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('input',nargs='?',type=Path);p.add_argument('--layout',choices=['single','double']);p.add_argument('--output',type=Path);p.add_argument('--chrome');p.add_argument('--force',action='store_true');p.add_argument('--describe-style',action='store_true');args=p.parse_args()
    if args.describe_style:print(json.dumps(STYLE,indent=2));return
    if not args.input or not args.output:p.error('input and --output are required')
    start=time.monotonic();src=args.input.resolve();doc=json.loads(src.read_text());layout=args.layout or doc.get('layout','double')
    if layout not in ('single','double'):raise ValueError('Invalid layout')
    rendered,files,fonts,anchors=build(doc,src.parent,layout);chrome=browser_path(args.chrome);version=subprocess.check_output([chrome,'--version'],text=True,timeout=10).strip()
    import importlib.metadata
    dependencies={n:importlib.metadata.version(n) for n in ['reportlab','pypdf','pdfplumber']}
    assets=sorted(p for p in ASSETS.rglob('*') if p.is_file());fingerprint={'input_sha256':digest(src),'layout':layout,'browser':version,'dependencies':dependencies,'renderer_sha256':digest(__file__),'assets':{str(p.relative_to(ASSETS)):digest(p) for p in assets},'figures':{str(p.relative_to(src.parent)):digest(p) for p in files}}
    key=hashlib.sha256(json.dumps(fingerprint,sort_keys=True).encode()).hexdigest();out=args.output.resolve();out.parent.mkdir(parents=True,exist_ok=True);meta=out.with_suffix('.build.json');audit=out.with_suffix('.layout.json');html_out=out.with_suffix('.html')
    if not args.force and meta.exists() and out.exists() and audit.exists():
        old=json.loads(meta.read_text())
        if old.get('build_key')==key and old.get('pdf_sha256')==digest(out) and old.get('layout_sha256')==digest(audit) and not json.loads(audit.read_text())['errors']:
            print(json.dumps({'cached':True,'pdf':str(out),'seconds':round(time.monotonic()-start,3)}));return
    html_out.write_text(rendered)
    with tempfile.TemporaryDirectory(prefix='specdeck-pdf-') as tmp:
        raw=Path(tmp)/'raw.pdf';cmd=[chrome,'--headless','--disable-gpu','--no-first-run','--no-pdf-header-footer','--allow-file-access-from-files','--user-data-dir='+str(Path(tmp)/'profile'),'--print-to-pdf='+str(raw),html_out.as_uri()]
        done=subprocess.run(cmd,capture_output=True,text=True,timeout=60)
        if done.returncode or not raw.exists():raise RuntimeError('Chromium did not produce a PDF. Check runtime/sandbox access. '+done.stderr[-1000:])
        final=Path(tmp)/'final.pdf';stamp(raw,final,doc);checks=inspect(final,anchors,layout)
        if checks['errors']:audit.write_text(json.dumps(checks,indent=2));raise RuntimeError('PDF layout errors; see '+str(audit))
        shutil.copyfile(final,out)
    audit.write_text(json.dumps(checks,indent=2));seconds=round(time.monotonic()-start,3)
    meta.write_text(json.dumps({'build_key':key,'pdf_sha256':digest(out),'layout_sha256':digest(audit),'seconds':seconds,'inputs':fingerprint,'sources':doc.get('sources',[]),'limitations':['Source records retained but external source files are not reverified','PDF timestamps can differ between forced builds; byte identity is not guaranteed']},indent=2))
    print(json.dumps({'cached':False,'pdf':str(out),'pages':len(checks['pages']),'seconds':seconds,'warnings':checks['warnings']}))
if __name__=='__main__':
    try:main()
    except Exception as e:print(str(e),file=sys.stderr);sys.exit(1)
