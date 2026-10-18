"""Round-trip stereochemistry and coordinate identity, using the locked runtime."""
import copy
import json
from pathlib import Path
import sys
import tempfile
import unittest
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'plugins/specdeck-dev/src'))
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'plugins/specdeck-dev/scripts'))
from molecule_model import graph_from_smiles,from_graph,to_graph,set_geometry,inspect_record
from molecule_io import load_molecule,write_geometry
from draw_molecules import depict
from rdkit import Chem
from rdkit.Chem import AllChem


def geometry(m):
    assert AllChem.EmbedMolecule(m,randomSeed=42)==0
    return {'unit':'angstrom','method':'ETKDG test','coordinates':{
        a.GetProp('_SpecDeckID'):list(m.GetConformer().GetAtomPosition(a.GetIdx())) for a in m.GetAtoms()}}

class MolecularGraph(unittest.TestCase):
    def test_stereo_roundtrip(self):
        for s in ['N[C@@H](C)C(=O)O','F/C=C/F','F/C=C\\F','[13CH3][C@H](O)C(=O)[O-]',
                  'CC[C@H](F)[C@H](C)O |o1:2,4|','CC[C@H](F)[C@H](C)O |&1:2,4|','c1ccccc1','CC(O)CC']:
            with self.subTest(smiles=s):
                g=graph_from_smiles(s);m=from_graph(g)
                self.assertEqual(to_graph(m),g)
                self.assertEqual(sum(a.GetNumImplicitHs() for a in m.GetAtoms()),0)
                result=depict({'smiles':s,'graph':g})
                m2=Chem.MolFromSmiles(result['canonical_smiles'])
                original=Chem.MolFromSmiles(s)
                self.assertEqual(Chem.MolToCXSmiles(m2),Chem.MolToCXSmiles(original))
                self.assertTrue(all('visible' in a for a in result['atoms']))
                if '|o1' in s:self.assertIn('Relative configuration',result['stereo_notes'][0])
    def test_stored_graph_must_match_source(self):
        graph = graph_from_smiles('CCO')
        with self.assertRaisesRegex(ValueError, 'does not match'):
            inspect_record({'smiles': 'CCN', 'graph': graph})

    def test_absolute_and_relative_geometry(self):
        for s,mirror_allowed in [('N[C@@H](C)C(=O)O',False),('C[C@H](F)[C@H](O)C |o1:1,3|',True)]:
            m=from_graph(graph_from_smiles(s));geo=geometry(m)
            set_geometry(m,geo)
            mirrored=copy.deepcopy(geo)
            for xyz in mirrored['coordinates'].values():xyz[0]*=-1
            if mirror_allowed:set_geometry(m,mirrored)
            else:
                with self.assertRaisesRegex(ValueError,'absolute'):set_geometry(m,mirrored)
    def test_relative_single_center_flip_is_rejected(self):
        m=from_graph(graph_from_smiles('C[C@H](F)[C@H](O)C |o1:1,3|'));geo=geometry(m)
        center=m.GetAtomWithIdx(1);neighbors=list(center.GetNeighbors())
        a,b=[n.GetProp('_SpecDeckID') for n in neighbors[:2]]
        geo['coordinates'][a],geo['coordinates'][b]=geo['coordinates'][b],geo['coordinates'][a]
        with self.assertRaisesRegex(ValueError,'relative'):set_geometry(m,geo)
    def test_double_bond_geometry(self):
        for s in ['F/C=C/F','F/C=C\\F']:
            m=from_graph(graph_from_smiles(s));geo=geometry(m);set_geometry(m,geo)
            h=next(a for a in m.GetAtoms() if a.GetSymbol()=='H')
            carbon=h.GetNeighbors()[0];f=next(a for a in carbon.GetNeighbors() if a.GetSymbol()=='F')
            a,b=h.GetProp('_SpecDeckID'),f.GetProp('_SpecDeckID')
            geo['coordinates'][a],geo['coordinates'][b]=geo['coordinates'][b],geo['coordinates'][a]
            with self.assertRaisesRegex(ValueError,'double-bond'):set_geometry(m,geo)
    def test_ch2_identity_through_optimisation(self):
        record={'id':'product','smiles':'C[C@H](O)CC'}
        m,details=inspect_record(record);record.update(details)
        geo=geometry(m);ref=set_geometry(m,geo)
        record.update(geometry=geo,hydrogen_reference=ref)
        with tempfile.TemporaryDirectory() as directory:
            path=Path(directory)/'molecule.json';path.write_text(json.dumps({'molecule':record}))
            r,calculation=load_molecule(path)
            AllChem.MMFFOptimizeMolecule(calculation)
            payload=write_geometry(r,calculation,Path(directory)/'update.json',method='MMFF94')
            nextgeo=payload['updates'][0]['set']['geometry']
            self.assertEqual(set_geometry(calculation,nextgeo,ref),ref)
            # Rotate/translate freely; reflected CH2 hydrogen identities must fail.
            moved=copy.deepcopy(nextgeo)
            for xyz in moved['coordinates'].values():xyz[:]=[-xyz[1]+5,xyz[0]-2,xyz[2]+8]
            self.assertEqual(set_geometry(calculation,moved,ref),ref)
            c=next(a for a in calculation.GetAtoms() if sum(n.GetSymbol()=='H' for n in a.GetNeighbors())==2)
            a,b=[n.GetProp('_SpecDeckID') for n in c.GetNeighbors() if n.GetSymbol()=='H']
            moved['coordinates'][a],moved['coordinates'][b]=moved['coordinates'][b],moved['coordinates'][a]
            with self.assertRaisesRegex(ValueError,'hydrogen correspondence'):set_geometry(calculation,moved,ref)
            rebuilt=Chem.AddHs(Chem.MolFromSmiles(record['smiles']))
            with self.assertRaises((ValueError,KeyError)):write_geometry(r,rebuilt,Path(directory)/'bad.json',method='unmapped')
    def test_invalid_coordinates_and_unspecified_stereo(self):
        m=from_graph(graph_from_smiles('CC(O)CC'));g=to_graph(m);geo=geometry(m)
        set_geometry(m,geo)
        self.assertEqual(to_graph(m),g)
        for modification in ('missing','nan','units'):
            bad=copy.deepcopy(geo)
            if modification=='missing':del bad['coordinates']['a1']
            if modification=='nan':bad['coordinates']['a1'][0]=float('nan')
            if modification=='units':bad['unit']='nm'
            with self.assertRaises(ValueError):set_geometry(m,bad)


    def test_terminal_alkene_correspondence(self):
        for smiles in ['C=CC','C=C','C=C(C)C','C=CC=C','C=Cc1ccccc1',
                       'C=C1CCCCC1','C=CC(=O)O','C=CC[C@H](F)C',
                       '[2H]/C([H])=C(/F)Cl']:
            with self.subTest(smiles=smiles):
                m=from_graph(graph_from_smiles(smiles));geo=geometry(m)
                reference=set_geometry(m,geo)
                terminals=[a for a in m.GetAtoms() if a.GetAtomicNum()==6 and a.GetDegree()==3
                           and sum(n.GetAtomicNum()==1 for n in a.GetNeighbors())==2]
                self.assertTrue(terminals)
                for center in terminals:
                    self.assertIn(center.GetProp('_SpecDeckID'),reference)
                    h=[n.GetProp('_SpecDeckID') for n in center.GetNeighbors() if n.GetAtomicNum()==1]
                    bad=copy.deepcopy(geo)
                    bad['coordinates'][h[0]],bad['coordinates'][h[1]]=bad['coordinates'][h[1]],bad['coordinates'][h[0]]
                    with self.assertRaisesRegex(ValueError,'correspondence|double-bond'):
                        set_geometry(m,bad,reference)
                moved=copy.deepcopy(geo)
                for xyz in moved['coordinates'].values():xyz[:]=[-2*xyz[1]+5,2*xyz[0]-2,2*xyz[2]+8]
                self.assertEqual(set_geometry(m,moved,reference),reference)
                # Optimization retains the exported graph and must preserve mapping.
                AllChem.MMFFOptimizeMolecule(m)
                optimized={'unit':'angstrom','method':'MMFF94','coordinates':{
                    a.GetProp('_SpecDeckID'):list(m.GetConformer().GetAtomPosition(a.GetIdx())) for a in m.GetAtoms()}}
                self.assertEqual(set_geometry(m,optimized,reference),reference)
                self.assertEqual(set_geometry(m,geo,dict(reversed(list(reference.items())))),reference)

    def test_terminal_alkene_degenerate_geometry_and_scope(self):
        m=from_graph(graph_from_smiles('C=CC'));geo=geometry(m)
        reference=set_geometry(m,geo)
        h=[n.GetProp('_SpecDeckID') for n in m.GetAtomWithIdx(0).GetNeighbors() if n.GetAtomicNum()==1]
        for kind in ['coincident','axial','near_axial','same_side','orthogonal']:
            with self.subTest(kind=kind):
                bad=copy.deepcopy(geo);c=bad['coordinates'];a,b=c['a1'],c['a2']
                axis=[b[i]-a[i] for i in range(3)];norm=sum(v*v for v in axis)
                if kind=='coincident':c['a2']=a[:]
                elif kind in ['axial','near_axial']:c[h[0]]=[a[i]+axis[i]+(1e-9 if kind=='near_axial' else 0) for i in range(3)]
                elif kind=='same_side':c[h[0]]=c[h[1]][:]
                else:
                    v=[c['a3'][i]-b[i] for i in range(3)]
                    cross=[axis[1]*v[2]-axis[2]*v[1],axis[2]*v[0]-axis[0]*v[2],axis[0]*v[1]-axis[1]*v[0]]
                    c[h[0]]=[a[i]+cross[i] for i in range(3)]
                with self.assertRaisesRegex(ValueError,'Indeterminate terminal alkene'):
                    set_geometry(m,bad,reference)
        allene=from_graph(graph_from_smiles('C=C=C'));g=geometry(allene)
        self.assertEqual(set_geometry(allene,g),{})
        # Exchanging both H pairs in ethene is equivalent to a rigid rotation.
        ethene=from_graph(graph_from_smiles('C=C'));g=geometry(ethene);ref=set_geometry(ethene,g)
        for center in [a for a in ethene.GetAtoms() if a.GetAtomicNum()==6]:
            ids=[n.GetProp('_SpecDeckID') for n in center.GetNeighbors() if n.GetAtomicNum()==1]
            g['coordinates'][ids[0]],g['coordinates'][ids[1]]=g['coordinates'][ids[1]],g['coordinates'][ids[0]]
        self.assertEqual(set_geometry(ethene,g,ref),ref)

if __name__=='__main__':unittest.main()
