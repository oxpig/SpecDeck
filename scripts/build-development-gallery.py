"""Prepare real local fixtures; run in an environment with numpy and nmrglue.

Product runtime is Node-only. This optional development importer leaves sources
unchanged and emits a portable package outside the repository.
"""
from pathlib import Path
import argparse, hashlib, json, zipfile, xml.etree.ElementTree as ET, re, importlib.util
import numpy as np
import nmrglue as ng

parser=argparse.ArgumentParser()
parser.add_argument('--data',type=Path,default=Path('/Users/nicholas/data/specdeck-development-dataset'))
parser.add_argument('--supplement',type=Path,default=Path('/Users/nicholas/data/specdeck-analytical-supplement'))
parser.add_argument('--noesy',type=Path,default=Path('/Users/nicholas/data/np-mrd/NP0352049/1H_1H_NOESY.zip'))
parser.add_argument('--jeol-reader',type=Path,default=Path('/Users/nicholas/data/specdeck-format-loading-proof/jeol_upstream.py'))
parser.add_argument('--out',type=Path,required=True)
args=parser.parse_args();out=args.out.resolve();(out/'arrays').mkdir(parents=True,exist_ok=True)
doc={'format':"specdeck-report", "schema_version": "1.0.0",'id':'development-gallery','title':'SpecDeck · experimental data gallery','sources':[],'datasets':[],'views':[],'annotations':[]}
validation=[]
def sha(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def source(id,paths,**meta):
 paths=[Path(p).resolve() for p in paths]
 row={'id':id,'files':[{'path':str(p),'sha256':sha(p)} for p in paths],**meta};doc['sources'].append(row);return id
def array(id,key,value):
 a=np.asarray(value,dtype='<f8').ravel();assert np.isfinite(a).all()
 p=out/'arrays'/f'{id}-{key}.f64';p.write_bytes(a.tobytes());return {'file':str(p.relative_to(out)),'dtype':'float64-le','length':a.size,'sha256':sha(p)}
def dataset(id,x,y,axes,src,label,z=None,kind='line',processing=None,direction=None,yscale='linear',quantities=None):
 values={'x':x,'y':y};typ='trace'
 if z is not None:values['z']=z;typ='grid';kind='contour'
 ds={'id':id,'kind':typ,'source_ids':[src],'axes':{k:{'label':v[0],'unit':v[1]} for k,v in axes.items()},'data':{k:array(id,k,v) for k,v in values.items()},'processing':processing or {'description':'Decoded deposited numerical values; no smoothing, normalization or reference correction'}}
 for key,quantity in (quantities or {}).items():ds['axes'][key]['quantity']=quantity
 doc['datasets'].append(ds)
 doc['views'].append({'id':id,'title':label,'kind':kind,'series':[{'dataset_id':id}],'x':({'direction':direction} if direction else {}),'y':{'scale':yscale}})
 validation.append({'id':id,'shape':list(np.shape(z)) if z is not None else [len(x)],'min':float(np.min(z if z is not None else y)),'max':float(np.max(z if z is not None else y)),'sources':src})
 return ds
def numeric(p,delimiter=None,skip=0,cols=None):
 rows=[]
 for line in p.read_text(encoding='latin1').splitlines()[skip:]:
  t=line.split(delimiter) if delimiter else line.split()
  if cols:t=[t[i] if i<len(t) else '' for i in cols]
  try:
   if len(t)<2 or any(not v.strip() for v in t):continue
   values=[float(v.replace(',','.')) for v in t]
   if np.isfinite(values).all():rows.append(values)
  except ValueError:continue
 return np.asarray(rows)
def xlsx(p):
 ns={'m':'http://schemas.openxmlformats.org/spreadsheetml/2006/main'}
 with zipfile.ZipFile(p) as z:
  strings=[]
  if 'xl/sharedStrings.xml' in z.namelist():strings=[''.join(t.itertext()) for t in ET.fromstring(z.read('xl/sharedStrings.xml')).findall('m:si',ns)]
  rows=[]
  for row in ET.fromstring(z.read('xl/worksheets/sheet1.xml')).findall('.//m:sheetData/m:row',ns):
   values={}
   for c in row.findall('m:c',ns):
    index=0
    for ch in re.match('[A-Z]+',c.attrib['r']).group():index=index*26+ord(ch)-64
    v=c.find('m:v',ns)
    values[index-1]=(strings[int(v.text)] if c.get('t')=='s' else float(v.text)) if v is not None else ''.join(c.itertext())
   rows.append([values.get(i) for i in range(max(values,default=-1)+1)])
  return rows
def axes_bruker(d,a,kind):
 result=[]
 for dim,n in enumerate(a.shape):
  v=d['procs' if dim==a.ndim-1 else 'proc2s'];sf=float(v['SF']);ft=int(v.get('FTSIZE',0) or v['SI']);start=int(v.get('STSR',0)) if int(v.get('STSI',0))==n and ft!=n else 0
  x=float(v['OFFSET'])-(np.arange(n)+start)*float(v['SW_p'])/(sf*ft)
  label,unit=str(v.get('AXNUC','NMR')),'ppm'
  if kind=='JRES' and dim==0:x=x*sf;label,unit='J dimension (stored reference)','Hz'
  result.append((x,(label,unit)))
 return result

# One genuine deposited processed case per geometry/experiment; all kept at full resolution.
wanted={'1H','13C','DEPT135','COSY','HSQC','HMBC','JRES'};selected=set()
for meta in sorted(args.data.glob('samples/*/sample.json')):
 sm=json.loads(meta.read_text())
 for e in sm['experiments']:
  kind=e['type']
  if e['vendor_format']!='Bruker' or kind not in wanted or kind in selected:continue
  if kind=='HSQC' and sm['sample_id']!='bmse001020':continue # edited HSQC, signed cross-peaks
  if not e.get('processed_paths'):continue
  p=meta.parent/e['processed_paths'][0];d,a=ng.bruker.read_pdata(str(p),scale_data=True);a=np.asarray(a,float)
  if kind=='DEPT135' and a.min()>=-.02*a.max():continue
  ax=axes_bruker(d,a,kind);id=kind.lower();files=[p/f for f in ['1r','2rr','procs','proc2s'] if (p/f).exists()];src=source('src-'+id,files,sample=sm['sample_id'],experiment=kind)
  common={'src':src,'label':{'1H':'¹H · Bruker','13C':'¹³C · Bruker','DEPT135':'DEPT-135 · signed','HSQC':'Edited HSQC','JRES':'J-resolved · ppm / Hz'}.get(kind,kind),'quantities':{'x':'nmr_chemical_shift',**({'y':'nmr_chemical_shift'} if a.ndim==2 and kind!='JRES' else {})}}
  if a.ndim==1:dataset(id,ax[0][0],a,{'x':ax[0][1],'y':('Intensity',None)},**common)
  else:dataset(id,ax[1][0],ax[0][0],{'x':ax[1][1],'y':ax[0][1],'z':('Intensity',None)},z=a,**common)
  if kind=='DEPT135':
   i=int(np.argmin(a));doc['annotations'].append({'id':'dept-negative','title':'Negative DEPT-135 signal','summary':'Negative stored DEPT-135 signal — a display test, not an atom assignment.','anchor':{'dataset_id':id,'kind':'point','coordinates':{'x':[float(ax[0][0][i])],'y':[float(a[i])]}}})
  selected.add(kind)
assert selected==wanted,(selected,wanted)
# NMRPipe format is independent of the original instrument format.
p=next(args.data.glob('samples/**/*.ft2'));d,a=ng.pipe.read(str(p));ax=[ng.pipe.make_uc(d,a,dim=i).ppm_scale() for i in range(a.ndim)]
src=source('src-nmrpipe',[p],format='NMRPipe FT2')
dataset('nmrpipe',ax[1],ax[0],{'x':('Direct NMR shift','ppm'),'y':('Indirect NMR shift','ppm'),'z':('Intensity',None)},src,'NMRPipe · 2D',z=a,quantities={'x':'nmr_chemical_shift','y':'nmr_chemical_shift'})
# Genuine 2D NOESY raw acquisition. Explicit magnitude reconstruction for viewer development.
if args.noesy.exists():
 rawdir=out/'noesy-input';rawdir.mkdir(exist_ok=True)
 with zipfile.ZipFile(args.noesy) as archive:
  for name in ['acqu','acqu2','acqus','acqu2s','ser']:(rawdir/name).write_bytes(archive.read(name))
 d,a=ng.bruker.read(str(rawdir));assert d['acqu2s']['FnMODE']==5 # States-TPPI
 a=a[:int(d['acqu2s']['TD']),:int(d['acqus']['TD'])//2]
 a=ng.bruker.remove_digital_filter(d,a)
 t=np.arange(a.shape[1])/d['acqus']['SW_h'];a=a*np.exp(-np.pi*2*t)[None,:]
 a=np.fft.fftshift(np.fft.fft(a,n=2048,axis=1),axes=1)
 ar,ai=a[::2],a[1::2];sign=(-1.)**np.arange(ar.shape[0]);win=np.sin(np.linspace(0,np.pi,ar.shape[0]))
 real=np.fft.fftshift(np.fft.fft((ar.real+1j*ai.real)*(sign*win)[:,None],n=256,axis=0),axes=0)
 imag=np.fft.fftshift(np.fft.fft((ar.imag+1j*ai.imag)*(sign*win)[:,None],n=256,axis=0),axes=0)
 z=np.sqrt(abs(real)**2+abs(imag)**2)
 def raw_axis(key,n):
  q=d[key];return q['O1']/q['BF1']-np.fft.fftshift(np.fft.fftfreq(n,1/q['SW_h']))/q['BF1']
 src=source('src-noesy',[args.noesy],accession='NP0352049',experiment='2D NOESY',pulse_program=d['acqus']['PULPROG'])
 dataset('noesy',raw_axis('acqus',z.shape[1]),raw_axis('acqu2s',z.shape[0]),{'x':('¹H, acquisition-reference','ppm'),'y':('¹H, acquisition-reference','ppm'),'z':('Magnitude',None)},src,'NOESY · magnitude preview',z=z,quantities={'x':'nmr_chemical_shift','y':'nmr_chemical_shift'},processing={'description':'Genuine 2D NOESY. Removed raw padding and Bruker digital filter; 2 Hz direct exponential window; States-TPPI decoding with indirect sine window; zero-filled 256×2048 Fourier transforms; quadrature magnitude. No phase fitting or independent reference validation. Viewer fixture, not vendor-equivalent processing.','FnMODE':5})
# Native JEOL FID and explicit magnitude preview, never disguised as vendor processing.
if args.jeol_reader.exists():
 spec=importlib.util.spec_from_file_location('nmrglue.fileio.jeol',args.jeol_reader);jeol=importlib.util.module_from_spec(spec);spec.loader.exec_module(jeol)
 jm=json.loads((args.data/'samples/JEREMY-07/sample.json').read_text())
 je=next(e for e in jm['experiments'] if e['type']=='1H')
 p=args.data/'samples/JEREMY-07'/je['path'];d,a=jeol.read(p);pa=d['parameters'];assert a.ndim==1
 src=source('src-jeol',[p,args.jeol_reader],format='JEOL JDF')
 x=pa['x_offset']+np.fft.fftshift(np.fft.fftfreq(a.size,1/pa['x_sweep']))/(pa['x_freq']/1e6)
 dataset('jeol',x,abs(np.fft.fftshift(np.fft.fft(a))),{'x':('¹H (header-derived)','ppm'),'y':('FFT magnitude',None)},src,'JEOL · magnitude preview',quantities={'x':'nmr_chemical_shift'},processing={'description':'Magnitude FFT of original JDF data; no delay trimming, phase fitting or vendor-equivalent processing claimed'})
 dataset('fid',np.arange(a.size)/pa['x_sweep'],a.real,{'x':('Acquisition time','s'),'y':('Real FID',None)},src,'JEOL · raw FID')
# Separate sample/reference LCMS channels, and one real centroid spectrum.
p=args.data/'samples/russell-010/data/ms.npz';src=source('src-ms',[p],format='Converted SWX NPZ, not native Waters raw')
with np.load(p,allow_pickle=False) as z:
 off=z['offsets'];tic=np.asarray([z['intensity'][off[i]:off[i+1]].sum() for i in range(len(z['time_min']))]);sample=np.flatnonzero(z['channel']==0);ref=np.flatnonzero(z['channel']==1)
 for id,idx,label in [('tic',sample,'LC–MS · sample TIC'),('lockspray',ref,'LC–MS · reference TIC')]:dataset(id,z['time_min'][idx],tic[idx],{'x':('Retention time','min'),'y':('Summed intensity',None)},src,label,processing={'description':'Sum of all centroid intensities per scan; channels kept separate'})
 scan=sample[np.argmax(tic[sample])];lo,hi=off[scan:scan+2]
 dataset('ms',z['mz'][lo:hi],z['intensity'][lo:hi],{'x':('m/z','Th'),'y':('Intensity',None)},src,'MS · centroid sticks',kind='sticks',processing={'description':'Original centroid order, no mass correction or sorting','scan_index':int(scan),'time_min':float(z['time_min'][scan])})
# Numerical exports intentionally exercise units, multi-channel data and acquisition order.
for index,p in enumerate(sorted((args.supplement/'ir').glob('*.csv'))):
 a=numeric(p,';',1);src=source('src-ir'+str(index),[p],experiment='FTIR');dataset('ir'+str(index),a[:,0],a[:,1],{'x':('Wavenumber','cm⁻¹'),'y':('Intensity',None)},src,'Infrared · film '+str(index+1),quantities={'x':'ir_wavenumber'})
p=args.supplement/'repod/SC7_ACN.txt';a=numeric(p,'\t',3);src=source('src-uv',[p],experiment='UV–Vis');dataset('uv',a[:,0],a[:,1],{'x':('Wavelength','nm'),'y':('Absorbance','AU')},src,'UV–Vis')
p=next((args.supplement/'photostability').glob('*.csv'));a=numeric(p,',',1);src=source('src-uv-series',[p],experiment='UV–Vis photostability');series=[]
for i in range(1,a.shape[1]):
 id='uv-time-'+str(i);dataset(id,a[:,0],a[:,i],{'x':('Wavelength','nm'),'y':('Absorbance','AU')},src,'UV timepoint '+str(i));doc['views'].pop();series.append({'dataset_id':id,'label':p.read_text().splitlines()[0].split(',')[i]})
doc['views'].append({'id':'uv-series','title':'UV · seven timepoints','kind':'line','series':series})
p=args.supplement/'repod/SC7_FINAL_new.txt';a=numeric(p,'\t',20,[0,1,2]);src=source('src-cd',[p],experiment='Circular dichroism');dataset('cd',a[:,0],a[:,1],{'x':('Wavelength','nm'),'y':('Circular dichroism','mdeg')},src,'CD · signed')
p=args.supplement/'mxene/Ti3C2 0,02 V.xlsx';rows=xlsx(p);a=np.array([[float(v) for v in row[:8]] for row in rows[1:]]);src=source('src-cv',[p],experiment='Cyclic voltammetry');dataset('cv',a[:,3],a[:,2]*1e6,{'x':('Electrode potential (reference unspecified)','V'),'y':('Current','µA')},src,'CV · sweep order',processing={'description':'Acquisition order preserved, potential not sorted; current converted from A to µA'})
p=args.supplement/'mxene/Ti3C2 H2SO4 .xlsx';a=np.asarray(xlsx(p)[1:],float);src=source('src-eis',[p],experiment='EIS');dataset('nyquist',a[:,2],a[:,3],{'x':('Z′','Ω'),'y':('−Z″','Ω')},src,'EIS · Nyquist',processing={'description':'Stored negative imaginary component used without a second negation'})
dataset('bode',a[:,1],a[:,4],{'x':('Frequency','Hz'),'y':('|Z|','Ω')},src,'EIS · log axes',yscale='log');doc['views'][-1]['x']['scale']='log'
doc['views'].append({'id':'jres-heatmap','title':'J-resolved · heatmap','kind':'heatmap','series':[{'dataset_id':'jres'}]})
(out/'report.json').write_text(json.dumps(doc,ensure_ascii=False,indent=2))
(out/'validation.json').write_text(json.dumps(validation,indent=2))
print(json.dumps({'package':str(out/'report.json'),'datasets':len(doc['datasets']),'views':len(doc['views']),'negative_dept':next(v for v in validation if v['id']=='dept135'),'noesy':next((v for v in validation if v['id']=='noesy'),None)},indent=2))
