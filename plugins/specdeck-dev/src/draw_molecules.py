"""SMILES to deterministic, selectable 2D depictions. No scientific assignments."""
import json
import sys

from rdkit import Chem
from rdkit.Chem import rdMolDescriptors
from rdkit.Chem.Draw import rdMolDraw2D


def depict(smiles):
    params = Chem.SmilesParserParams()
    params.removeHs = False
    params.parseName = False
    params.allowCXSMILES = False
    mol = Chem.MolFromSmiles(smiles, params)
    if mol is None or not mol.GetNumAtoms():
        raise ValueError("Invalid or empty SMILES")
    atoms = [dict(id=f"a{a.GetIdx()+1}", element=a.GetSymbol(),
                  charge=a.GetFormalCharge(), isotope=a.GetIsotope(),
                  map_number=a.GetAtomMapNum(), hydrogens=a.GetTotalNumHs())
             for a in mol.GetAtoms()]
    bonds = [dict(id=f"b{b.GetIdx()+1}", atoms=[f"a{b.GetBeginAtomIdx()+1}",
             f"a{b.GetEndAtomIdx()+1}"], order=str(b.GetBondType())) for b in mol.GetBonds()]
    canonical = Chem.MolToSmiles(mol)
    formula = rdMolDescriptors.CalcMolFormula(mol)
    drawing = Chem.Mol(mol)
    for atom in drawing.GetAtoms():
        atom.SetAtomMapNum(0)
    drawing = rdMolDraw2D.PrepareMolForDrawing(drawing, addChiralHs=False)
    drawer = rdMolDraw2D.MolDraw2DSVG(360, 220)
    opts = drawer.drawOptions()
    opts.useBWAtomPalette()
    opts.clearBackground = False
    opts.padding = 0.12
    opts.bondLineWidth = 1.7
    opts.fixedBondLength = 30
    drawer.DrawMolecule(drawing)
    for i, atom in enumerate(atoms):
        point = drawer.GetDrawCoords(i)
        atom.update(x=point.x, y=point.y)
    drawer.FinishDrawing()
    svg = drawer.GetDrawingText()
    svg = svg[svg.index("<svg"):]
    return dict(canonical_smiles=canonical, formula=formula, atoms=atoms,
                bonds=bonds, svg=svg, width=360, height=220)


def main():
    result = []
    for smiles in json.load(sys.stdin):
        try:
            result.append(depict(smiles))
        except Exception as error:
            result.append({"error": str(error)})
    json.dump(result, sys.stdout, allow_nan=False)


if __name__ == "__main__":
    main()
