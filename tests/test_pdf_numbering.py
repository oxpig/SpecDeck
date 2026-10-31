import copy, hashlib, json, pathlib, re, subprocess, sys, tempfile, unittest
from rdkit import Chem
from rdkit.Chem import rdDepictor
ROOT=pathlib.Path(__file__).resolve().parents[1]
PLUGIN=ROOT/'plugins/specdeck'
SCRIPTS=PLUGIN/'skills/create-scientific-report/scripts/molecules'
sys.path[:0]=[str(PLUGIN/'src'),str(SCRIPTS)]
from draw_molecules import depict
from molecule_model import graph_from_smiles, from_graph
from numbering import numbering_layer, drawing_text_bounds, avoid_text

class NumberingTests(unittest.TestCase):
 def setUp(self):
  self.record={'smiles':'N[C@@H](C)C(=O)O'};self.d=depict(self.record)
 def test_actual_glyph_avoidance(self):
  svg="<svg xmlns='http://www.w3.org/2000/svg'><path class='CIP_Code' d='M0,0 L10,0 L10,10 L0,10 Z'/><path class='bond-0 atom-0' d='M0,0 L100,100'/></svg>"
  bounds=drawing_text_bounds(svg)
  self.assertEqual(len(bounds),1)
  dx,dy=avoid_text([1,1,5,5],bounds)
  self.assertNotEqual((dx,dy),(0,0))
  self.assertTrue(5+dx+2<=0 or 1+dx-2>=10 or 5+dy+2<=0 or 1+dy-2>=10)
 def test_default_and_immutability(self):
  before=copy.deepcopy(self.d);record=copy.deepcopy(self.record)
  svg,settings,bounds=numbering_layer(self.record,self.d,{},.48)
  self.assertEqual([s['label'] for s in settings],['1','2','3']);self.assertIn('#0F766E',svg)
  self.assertTrue(all(7 < s['bounds_px'][3]-s['bounds_px'][1] < 12 for s in settings))
  self.assertEqual(self.d,before);self.assertEqual(self.record,record);self.assertTrue(all(map(lambda x: isinstance(x,float),bounds)))
  for label in settings:
   a=label['bounds_px']
   for b in drawing_text_bounds(self.d['svg']):
    self.assertFalse(a[2]>b[0] and a[0]<b[2] and a[3]>b[1] and a[1]<b[3])
 def test_offsets_and_selection(self):
  cfg={'labels':{'a2':'12','a3':'3a'}}
  _,first,_=numbering_layer(self.record,self.d,cfg,.48)
  cfg['offsets_mm']={'a2':[1,-.5]}
  _,second,_=numbering_layer(self.record,self.d,cfg,.48)
  for i in (0,2):self.assertAlmostEqual(second[0]['bounds_px'][i]-first[0]['bounds_px'][i],72/25.4/.48)
  for i in (1,3):self.assertAlmostEqual(second[0]['bounds_px'][i]-first[0]['bounds_px'][i],-.5*72/25.4/.48)
  self.assertEqual(first[1],second[1])
 def test_unicode_labels_and_offsets(self):
  labels=['α','β','γ','Δ','Ω','1′','1″','3A','Hβ','Cα','β1′','H₂','¹³C','α/β','C-1','é','1‴','1⁗','C+','C−','C±','(1)']
  labels += list('αβγδεζηθικλμνξοπρστυφχψωςΑΒΓΔΕΖΗΘΙΚΛΜΝΞΟΠΡΣΤΥΦΧΨΩ')
  for label in labels:
   with self.subTest(label=label):
    svg,settings,bounds=numbering_layer(self.record,self.d,{'labels':{'a2':label,'a3':'3'}},.48)
    self.assertEqual(settings[0]['label'],label);self.assertEqual(svg.count('data-atom-label='),2)
    self.assertGreater(bounds[2],bounds[0]);self.assertGreater(bounds[3],bounds[1])
    _,shifted,_=numbering_layer(self.record,self.d,{'labels':{'a2':label,'a3':'3'},'offsets_mm':{'a2':[1,0]}},.48)
    self.assertAlmostEqual(shifted[0]['bounds_px'][0]-settings[0]['bounds_px'][0],72/25.4/.48)
    self.assertEqual(shifted[1],settings[1])
 def test_unsupported_unicode(self):
  for label in ['🙂','\n','<x>','\u202e1','e\u0301','𐍈']:
   with self.subTest(label=label),self.assertRaises(ValueError):numbering_layer(self.record,self.d,{'labels':{'a2':label}},.48)
 def test_invalid_configuration(self):
  invalid=[{'typo':1},{'labels':[]},{'labels':None},{'labels':{'bad':'1'}},{'labels':{'a2':'<x>'}},{'labels':{'a2':1}}, {'offsets_mm':{'bad':[0,0]}}, {'offsets_mm':{'a2':[float('nan'),0]}},{'offsets_mm':{'a2':[True,0]}},{'offsets_mm':{'a2':[21,0]}}]
  for cfg in invalid:
   with self.subTest(cfg=cfg),self.assertRaises(ValueError):numbering_layer(self.record,self.d,cfg,.48)
 def test_hidden_hydrogen(self):
  hidden=next(a['id'] for a in self.d['atoms'] if not a['visible'])
  with self.assertRaisesRegex(ValueError,'hidden'):numbering_layer(self.record,self.d,{'labels':{hidden:'1'}},.48)
 def test_empty_and_no_carbons(self):
  self.assertEqual(numbering_layer(self.record,self.d,{'labels':{}},.48),('',[],None))
  r={'smiles':'O'};self.assertEqual(numbering_layer(r,depict(r),{},.48),('',[],None))
 def test_cli_custom_geometry_highlights_and_roundtrip(self):
  m=Chem.RemoveHs(from_graph(graph_from_smiles(self.record['smiles'])));rdDepictor.Compute2DCoords(m);c=m.GetConformer()
  r={**self.record,'depiction':{'coordinates':{a.GetProp('_SpecDeckID'):[-c.GetAtomPosition(a.GetIdx()).x,c.GetAtomPosition(a.GetIdx()).y] for a in m.GetAtoms()}}}
  with tempfile.TemporaryDirectory() as directory:
   p=pathlib.Path(directory);(p/'report.json').write_text(json.dumps({'molecules':{'test':r}}))
   def run(*args):return subprocess.run([sys.executable,str(SCRIPTS/'molecule.py'),str(p),'test','--out',str(p/'figs'),*args],capture_output=True,text=True)
   result=run();self.assertEqual(result.returncode,0,result.stderr);baseline=(p/'figs/test.svg').read_text()
   config=p/'labels.json';config.write_text(json.dumps({'molecule':'test','offsets_mm':{'a2':[10,-10]}}))
   hi=p/'highlight.json';hi.write_text(json.dumps({'molecule':'test','highlights':[{'atom_ids':['a2','a3']}]}))
   result=run('--numbering',str(config),'--highlights',str(hi));self.assertEqual(result.returncode,0,result.stderr)
   rendered=(p/'figs/test.svg').read_text()
   for path in re.findall(r'<path\b[^>]*>',baseline):self.assertIn(path,rendered)
   manifest=json.loads((p/'figs/test.numbering.json').read_text());self.assertEqual(manifest['font'],'Inter Semibold');self.assertEqual(manifest['svg_sha256'],hashlib.sha256(rendered.encode()).hexdigest())
   self.assertNotEqual(re.search("viewBox='([^']*)'",baseline)[1],re.search("viewBox='([^']*)'",rendered)[1])
   config.write_text(json.dumps({'molecule':'test','labels':{'bad':'1'}}));self.assertNotEqual(run('--numbering',str(config)).returncode,0);self.assertEqual((p/'figs/test.svg').read_text(),rendered)
   self.assertEqual(run().returncode,0);self.assertEqual((p/'figs/test.svg').read_text(),baseline)
   self.assertNotEqual(run('--number-atoms','--numbering',str(config)).returncode,0)
 def test_label_manifest_symlink(self):
  with tempfile.TemporaryDirectory() as directory:
   p=pathlib.Path(directory);(p/'report.json').write_text(json.dumps({'molecules':{'test':self.record}}));(p/'figs').mkdir();(p/'keep').write_text('untouched');(p/'figs/test.numbering.json').symlink_to(p/'keep')
   result=subprocess.run([sys.executable,str(SCRIPTS/'molecule.py'),str(p),'test','--number-atoms','--out',str(p/'figs')],capture_output=True,text=True)
   self.assertNotEqual(result.returncode,0);self.assertEqual((p/'keep').read_text(),'untouched');self.assertFalse((p/'figs/test.svg').exists())
if __name__=='__main__':unittest.main()
