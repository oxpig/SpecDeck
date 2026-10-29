import copy,json,pathlib,subprocess,sys,tempfile,unittest,xml.etree.ElementTree as ET
ROOT=pathlib.Path(__file__).resolve().parents[1]
SCRIPT=ROOT/'plugins/specdeck/skills/create-scientific-report/scripts/molecules/molecule.py'
sys.path.insert(0,str(SCRIPT.parent));sys.path.insert(0,str(ROOT/'plugins/specdeck/src'))
from highlights import highlight_layer
from draw_molecules import depict

class Highlights(unittest.TestCase):
 def setUp(self):
  self.d=depict({'smiles':'CCOC1CCCCC1'})
 def group(self,ids,style='atoms',color='teal'):
  return {'atom_ids':ids,'style':style,'color':color}
 def test_defaults_palette_and_no_mutation(self):
  original=copy.deepcopy(self.d)
  for c in ['teal','blue','gold','violet']:
   layer,settings,bounds=highlight_layer(self.d,[self.group(['a1','a2'],color=c)])
   self.assertEqual(layer.count('<circle'),2);self.assertIsNotNone(bounds)
   ET.fromstring('<svg>'+layer+'</svg>')
  self.assertEqual(self.d,original)
  self.assertEqual(highlight_layer(self.d,[]),('',[],None))
 def test_connected_uses_only_real_selected_bonds_and_group_opacity(self):
  layer,_,_=highlight_layer(self.d,[self.group(['a1','a2','a5'],'connected')])
  self.assertEqual(layer.count('<path'),1);self.assertEqual(layer.count('opacity='),1)
 def test_ring_order_independent(self):
  ids=['a4','a5','a6','a7','a8','a9']
  self.assertEqual(highlight_layer(self.d,[self.group(ids,'ring')]),highlight_layer(self.d,[self.group(ids[::-1],'ring')]))
 def test_bad_selections(self):
  for group in [self.group(['nope']),self.group(['a1','a1']),self.group(['a10']),self.group(['a1'],color='<script>'),self.group(['a1'],style='halo'),{'atom_ids':['a1'],'opacity':.5},self.group(['a1','a2'],'ring'),self.group(['a4','a5','a6'],'ring')]:
   with self.subTest(group=group),self.assertRaises(ValueError):highlight_layer(self.d,[group])
 def test_crossed_ring(self):
  d={'atoms':[{'id':str(i),'x':x,'y':y,'visible':True,'bonded_to':[str((i-1)%4),str((i+1)%4)]} for i,(x,y) in enumerate([(0,0),(1,1),(0,1),(1,0)])]}
  with self.assertRaisesRegex(ValueError,'crosses'):highlight_layer(d,[self.group(['0','1','2','3'],'ring')])
 def test_disconnected_rings(self):
  d=depict({'smiles':'C1CC1.C1CC1'})
  with self.assertRaisesRegex(ValueError,'single connected'):highlight_layer(d,[self.group(['a1','a2','a3','a4','a5','a6'],'ring')])
 def test_cli_manifest_and_preserved_bonds(self):
  with tempfile.TemporaryDirectory() as directory:
   p=pathlib.Path(directory);(p/'report.json').write_text(json.dumps({'molecules':{'test':{'smiles':'N[C@@H](C)C(=O)O'}}}))
   def run(*args):return subprocess.run([sys.executable,str(SCRIPT),str(p),*args,'--out',str(p/'figs')],capture_output=True,text=True)
   self.assertEqual(run('test').returncode,0);baseline=(p/'figs/test.svg').read_text()
   config=p/'highlight.json';config.write_text(json.dumps({'molecule':'test','highlights':[self.group(['a2','a3'],'connected')]}))
   result=run('--highlights',str(config));self.assertEqual(result.returncode,0,result.stderr)
   rendered=(p/'figs/test.svg').read_text();tree=ET.fromstring(rendered)
   import re
   original_paths=re.findall(r'<path\b[^>]*>',baseline)
   self.assertTrue(all(path in rendered for path in original_paths))
   self.assertLess(rendered.index('<g opacity'),rendered.index(original_paths[0]))
   manifest=json.loads((p/'figs/test.highlights.json').read_text());self.assertEqual(manifest['highlights'][0]['style'],'connected')
   config.write_text(json.dumps({'molecule':'test','highlights':[self.group(['bad'])]}))
   self.assertNotEqual(run('--highlights',str(config)).returncode,0)
   self.assertEqual((p/'figs/test.svg').read_text(),rendered)
   self.assertEqual(run('test').returncode,0);self.assertEqual((p/'figs/test.svg').read_text(),baseline)

if __name__=='__main__':unittest.main()
