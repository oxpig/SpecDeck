import copy,json,sys,unittest,math
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'plugins/specdeck/src'))
from molecule_model import inspect_record,graph_from_smiles,from_graph,to_graph
from molecule_depiction import prepare_depiction,DepictionError,_infer
from draw_molecules import depict
from rdkit import Chem
from rdkit.Chem import rdDepictor

def coordinates(smiles):
    m=Chem.RemoveHs(from_graph(graph_from_smiles(smiles)));rdDepictor.Compute2DCoords(m)
    c=m.GetConformer()
    return {a.GetProp('_SpecDeckID'):[c.GetAtomPosition(a.GetIdx()).x,c.GetAtomPosition(a.GetIdx()).y] for a in m.GetAtoms()}
def payload(smiles): return {'coordinates':coordinates(smiles)}
def mirror(d):
    d=copy.deepcopy(d)
    for xy in d['coordinates'].values():xy[0]*=-1
    return d

def styles_from_drawing(m):
    return [{'from':b.GetBeginAtom().GetProp('_SpecDeckID'),'to':b.GetEndAtom().GetProp('_SpecDeckID'),'style':'wedge' if b.GetBondDir()==Chem.BondDir.BEGINWEDGE else 'hashed'}
            for b in m.GetBonds() if b.GetBondDir() in (Chem.BondDir.BEGINWEDGE,Chem.BondDir.BEGINDASH)]

class DepictionTests(unittest.TestCase):
    def test_coordinate_only_layouts_preserve_graph_stereo_and_hidden_h(self):
        for s in ['CC(C)(C)OC(=O)N1CCc2[nH]ncc2C1','N[C@@H](C)C(=O)O','N[C@H](C)C(=O)O','C[C@H](O)[C@@H](F)Cl',
                  'C[C@H](O)[C@@H](F)Cl |o1:1,3|','C[C@H](O)[C@@H](F)Cl |&1:1,3|',
                  'F/C=C/F','F/C=C\\F','C/C=C/C=C/C','[2H][C@](F)(Cl)Br','CC(O)CC','c1ccccc1','[Na+].[Cl-]','[He]',
                  'C1C[C@H]2CCCC[C@@H]2C1']:
            for d in (payload(s),mirror(payload(s))):
                with self.subTest(smiles=s,depiction=d):
                    before=depict({'smiles':s});record={'smiles':s,'depiction':d};after=depict(record)
                    self.assertEqual(after['graph'],before['graph']);self.assertEqual(after['fingerprint'],before['fingerprint'])
                    self.assertEqual(after['stereo_notes'],before['stereo_notes'])
                    self.assertEqual([(a['id'],a['visible']) for a in after['atoms']],[(a['id'],a['visible']) for a in before['atoms']])
                    for a in after['atoms']:
                        self.assertTrue(0<=a['x']<=360 and 0<=a['y']<=220)
                        if not a['visible']:
                            self.assertTrue(any(b['id'] in a['bonded_to'] and (b['x'],b['y'])==(a['x'],a['y']) for b in after['atoms']))
    def test_rotated_reflected_and_rescaled_layouts_preserve_stereochemistry(self):
        # Include heteroatom and multiple stereocentres, beyond the Boc examples.
        for smiles in ['N[C@@H](CS)C(=O)O', 'C[N@+](CC)(CCC)CCCC',
                       'C[S@](=O)CC', 'C[P@](=O)(O)CC',
                       'OC[C@H]1O[C@H](O)[C@@H](O)[C@H](O)[C@@H]1O',
                       'C[C@H](O)[C@@H](F)Cl |o1:1,3|', 'C/C=C/C=C/C']:
            original = depict({'smiles': smiles})
            points = coordinates(smiles)
            for reflection in (1, -1):
                for angle in (0, .42, 1.57, 2.71):
                    with self.subTest(smiles=smiles, reflection=reflection, angle=angle):
                        transformed = {
                            id: [reflection*(x*math.cos(angle)-y*math.sin(angle))*1e-8+2e-8,
                                 (x*math.sin(angle)+y*math.cos(angle))*1e-8-3e-8]
                            for id, (x, y) in points.items()
                        }
                        result = depict({'smiles': smiles, 'depiction': {'coordinates': transformed}})
                        self.assertEqual(result['graph'], original['graph'])
                        self.assertEqual(result['fingerprint'], original['fingerprint'])
                        self.assertEqual(result['stereo_notes'], original['stereo_notes'])

    def test_absolute_wedges_are_validated_in_both_directions(self):
        for s in ['N[C@@H](C)C(=O)O','C[C@H](F)[C@@H](O)C','[2H][C@](F)(Cl)Br']:
            d=payload(s);m=from_graph(graph_from_smiles(s));drawing,_=prepare_depiction(m,d)
            marks=styles_from_drawing(drawing);self.assertTrue(marks)
            d['bonds']=marks;prepare_depiction(m,d)
            for i,row in enumerate(marks):
                bad=copy.deepcopy(d);bad['bonds'][i]['style']='hashed' if row['style']=='wedge' else 'wedge'
                with self.assertRaises(DepictionError):prepare_depiction(m,bad)
            bad=mirror(d)
            with self.assertRaises(DepictionError):prepare_depiction(m,bad)
    def test_ez_misdrawings_and_collapsed_alkenes_reject(self):
        for s in ['F/C=C/F','F/C=C\\F']:
            d=payload(s);m=from_graph(graph_from_smiles(s));visible=Chem.RemoveHs(m)
            b=next(b for b in visible.GetBonds() if b.GetBondType()==Chem.BondType.DOUBLE)
            confids=[a.GetProp('_SpecDeckID') for a in visible.GetAtoms()]
            a,z=[d['coordinates'][confids[i]] for i in (b.GetBeginAtomIdx(),b.GetEndAtomIdx())]
            j=confids[b.GetStereoAtoms()[0]];q=d['coordinates'][j];dx,dy=z[0]-a[0],z[1]-a[1];t=((q[0]-a[0])*dx+(q[1]-a[1])*dy)/(dx*dx+dy*dy)
            foot=[a[0]+t*dx,a[1]+t*dy];d['coordinates'][j]=[2*foot[k]-q[k] for k in (0,1)]
            with self.assertRaisesRegex(DepictionError,'double-bond'):prepare_depiction(m,d)
            d['coordinates'][j]=foot
            with self.assertRaises(DepictionError):prepare_depiction(m,d)
    def test_unspecified_stereo_not_created(self):
        s='CC(O)CC';d=payload(s);d['bonds']=[{'from':'a2','to':'a3','style':'wedge'}]
        with self.assertRaisesRegex(DepictionError,'unspecified'):depict({'smiles':s,'depiction':d})
    def test_metal_styles_preserve_dative_direction_and_stable_graph(self):
        for s in ['[NH3]->[Pt+2](<-[NH3])(<-[Cl-])<-[Cl-]',
                  '[NH3]->[Co+3](<-[NH3])(<-[NH3])(<-[NH3])(<-[NH3])<-[NH3]',
                  'c1cc[n]2->[Ru+2]34(<-[n]5ccccc5-c2c1)(<-[n]1ccccc1-c1cccc[n]->31)<-[n]1ccccc1-c1cccc[n]->41']:
            d=payload(s);m=from_graph(graph_from_smiles(s));metal=next(a for a in m.GetAtoms() if a.GetSymbol() in ['Pt','Co','Ru'])
            if metal.GetSymbol() == 'Ru':
                # Deliberately separate all visible atoms: RDKit's default Ru
                # layout has exact overlaps, the problem this fallback solves.
                ids=[id for id in d['coordinates'] if id != metal.GetProp('_SpecDeckID')]
                d['coordinates']={id:[5*math.cos(2*math.pi*i/len(ids)),5*math.sin(2*math.pi*i/len(ids))] for i,id in enumerate(ids)}
                d['coordinates'][metal.GetProp('_SpecDeckID')]=[0,0]
            d['bonds']=[{'from':metal.GetProp('_SpecDeckID'),'to':b.GetOtherAtom(metal).GetProp('_SpecDeckID'),'style':'wedge' if i%2 else 'hashed'} for i,b in enumerate(metal.GetBonds())]
            before=to_graph(m);drawing,styles=prepare_depiction(m,d);after=depict({'smiles':s,'depiction':d})
            self.assertEqual(after['graph'],before);self.assertEqual(to_graph(m),before)
            for b in drawing.GetBonds():
                if b.GetBondType()==Chem.BondType.DATIVE:self.assertEqual(b.GetEndAtom().GetSymbol(),metal.GetSymbol())
            self.assertEqual(after['svg'].count('data-depiction-style='),len(styles))
    def test_invalid_contract(self):
        s='CCOC=O';d=payload(s)
        cases=[{},None,{'coordinates':{}},{'coordinates':{**d['coordinates'],'bad':[0,0]}},
               {**d,'bonds':[{'from':'a1','to':'a5','style':'wedge'}]},
               {**d,'bonds':[{'from':'a4','to':'a5','style':'wedge'}]},
               {**d,'bonds':[{'from':'a1','to':'a2','style':'wedge'},{'from':'a2','to':'a1','style':'hashed'}]}]
        for point in ([float('nan'),0],[float('inf'),0],[True,0],[0,0,0],d['coordinates']['a2']):
            cases.append({'coordinates':{**d['coordinates'],'a1':point}})
        for invalid in cases:
            with self.subTest(depiction=invalid):
                with self.assertRaises((DepictionError,ValueError)):prepare_depiction(from_graph(graph_from_smiles(s)),invalid)
if __name__=='__main__':unittest.main()
