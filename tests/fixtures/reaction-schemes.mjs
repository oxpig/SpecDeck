// Geometry-only regressions from the Luna Suzuki/network trials. Molecular
// drawings are replaced by their coordinate extrema; these are not chemistry fixtures.
export const reactionSchemes = [
  {
    "name": "suzuki",
    "view": {
      "id": "suzuki-network",
      "label": "Catalytic cycle & speciation",
      "kind": "scheme",
      "items": [
        {
          "id": "pd0",
          "caption": "Active Pd(0)",
          "kind": "text",
          "text": "LPd(0)"
        },
        {
          "id": "arylpdbr",
          "caption": "Oxidative-addition complex",
          "kind": "text",
          "text": "LPd(II)(Ph)(Br)"
        },
        {
          "id": "arylpdoh",
          "caption": "Hydroxo complex",
          "kind": "text",
          "text": "LPd(II)(Ph)(OH)"
        },
        {
          "id": "diarylpd",
          "caption": "Diarylpalladium",
          "kind": "text",
          "text": "LPd(II)(Ph)(p-Tol)"
        },
        {
          "id": "phbr",
          "caption": "Electrophile",
          "kind": "molecule",
          "molecule_id": "bromobenzene"
        },
        {
          "id": "ptolboronic",
          "caption": "Organoboron partner",
          "kind": "molecule",
          "molecule_id": "p-tolylboronic-acid"
        },
        {
          "id": "biaryl",
          "caption": "Coupled product",
          "kind": "molecule",
          "molecule_id": "4-methylbiphenyl"
        },
        {
          "id": "ligand-reservoir",
          "caption": "Reversible ligand reservoir",
          "kind": "text",
          "text": "L\u2082Pd(0)"
        },
        {
          "id": "boronate-pool",
          "caption": "One possible boronate pool",
          "kind": "text",
          "text": "p-TolB(OH)\u2083\u207b"
        },
        {
          "id": "alternative",
          "caption": "Boronate-first transmetalation is also plausible",
          "kind": "text",
          "text": "Alternative transfer pathway"
        },
        {
          "id": "side-path",
          "caption": "Protodeboronation or biaryl homocoupling may compete",
          "kind": "text",
          "text": "Competing outcomes"
        }
      ],
      "connections": [
        {
          "id": "network-oa",
          "from": {
            "item": "pd0"
          },
          "to": {
            "item": "arylpdbr"
          },
          "arrow": "forward",
          "above": "Ph\u2013Br; oxidative addition"
        },
        {
          "id": "network-exchange",
          "from": {
            "item": "arylpdbr"
          },
          "to": {
            "item": "arylpdoh"
          },
          "arrow": "equilibrium",
          "above": "OH\u207b \u21cc Br\u207b"
        },
        {
          "id": "network-tm",
          "from": {
            "item": "arylpdoh"
          },
          "to": {
            "item": "diarylpd"
          },
          "arrow": "forward",
          "above": "transmetalation"
        },
        {
          "id": "network-re",
          "from": {
            "item": "diarylpd"
          },
          "to": {
            "item": "pd0"
          },
          "arrow": "forward",
          "above": "reductive elimination"
        },
        {
          "id": "ligand-pool",
          "from": {
            "item": "ligand-reservoir"
          },
          "to": {
            "item": "pd0"
          },
          "arrow": "equilibrium",
          "above": "\u2212 L \u21cc + L"
        },
        {
          "id": "substrate-entry",
          "from": {
            "item": "phbr"
          },
          "to": {
            "item": "arylpdbr"
          },
          "arrow": "forward",
          "above": "C\u2013Br activation"
        },
        {
          "id": "boronate-formation",
          "from": {
            "item": "ptolboronic"
          },
          "to": {
            "item": "boronate-pool"
          },
          "arrow": "equilibrium",
          "above": "base"
        },
        {
          "id": "alt-transfer",
          "from": {
            "item": "boronate-pool"
          },
          "to": {
            "item": "diarylpd"
          },
          "arrow": "forward",
          "above": "alternate transfer"
        },
        {
          "id": "product-structure",
          "from": {
            "item": "diarylpd"
          },
          "to": {
            "item": "biaryl"
          },
          "arrow": "forward",
          "above": "Ph\u2013p-Tol"
        },
        {
          "id": "side-path-branch",
          "from": {
            "item": "boronate-pool"
          },
          "to": {
            "item": "side-path"
          },
          "arrow": "blocked",
          "above": "possible side reactions"
        }
      ],
      "layout": {
        "kind": "cycle",
        "order": [
          "pd0",
          "arylpdbr",
          "arylpdoh",
          "diarylpd"
        ]
      },
      "note": "Expanded schematic for PhBr + p-tolylboronic acid \u2192 4-methylbiphenyl; L = PPh\u2083. Pd complexes and the boronate are formula-level cartoons, not asserted isolated intermediates. The native substrate, reagent and product drawings show only organic structures; they do not imply atom mapping. Base, mixed aqueous/organic solvent and heating are common condition classes, but no particular recipe or experiment is claimed. Hydroxo and boronate-first transmetalation pathways are both discussed in the literature; ligand, base, solvent and halide affect speciation. D\u2019Alterio et al., Chem. Eur. J. 2021, https://doi.org/10.1002/chem.202101880; Lennox & Lloyd-Jones, Angew. Chem. Int. Ed. 2013, https://doi.org/10.1002/anie.201301737."
    },
    "molecules": {
      "bromobenzene": {
        "label": "Bromobenzene (PhBr)",
        "atoms": [
          {
            "id": "min",
            "x": 106.6173,
            "y": 70.92885682970025
          },
          {
            "id": "max",
            "x": 241.6173,
            "y": 148.87114317029977
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "p-tolylboronic-acid": {
        "label": "p-Tolylboronic acid",
        "atoms": [
          {
            "id": "min",
            "x": 87.6678,
            "y": 70.82985682970026
          },
          {
            "id": "max",
            "x": 290.1678,
            "y": 148.77214317029978
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "4-methylbiphenyl": {
        "label": "4-Methylbiphenyl",
        "atoms": [
          {
            "id": "min",
            "x": 44.69999999999997,
            "y": 70.92885682970022
          },
          {
            "id": "max",
            "x": 314.70000000000005,
            "y": 148.87114317029977
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      }
    }
  },
  {
    "name": "network",
    "view": {
      "id": "network-overview",
      "label": "Network overview",
      "kind": "scheme",
      "items": [
        {
          "id": "ov-aldehyde",
          "caption": "Benzaldehyde",
          "kind": "molecule",
          "molecule_id": "benzaldehyde"
        },
        {
          "id": "ov-alcohol",
          "caption": "Benzyl alcohol",
          "kind": "molecule",
          "molecule_id": "benzyl_alcohol"
        },
        {
          "id": "ov-acid",
          "caption": "Benzoic acid",
          "kind": "molecule",
          "molecule_id": "benzoic_acid"
        },
        {
          "id": "ov-recycled-aldehyde",
          "caption": "Recycled benzaldehyde",
          "kind": "molecule",
          "molecule_id": "benzaldehyde"
        },
        {
          "id": "ov-imine",
          "caption": "N-methyl benzaldimine",
          "kind": "molecule",
          "molecule_id": "n_methyl_benzaldimine"
        },
        {
          "id": "ov-secondary-amine",
          "caption": "Secondary amine",
          "kind": "molecule",
          "molecule_id": "n_methyl_benzylamine"
        },
        {
          "id": "ov-formaldehyde",
          "caption": "HCHO",
          "kind": "molecule",
          "molecule_id": "formaldehyde"
        },
        {
          "id": "ov-hemiaminal",
          "caption": "N-methylol intermediate",
          "kind": "molecule",
          "molecule_id": "n_methylol_secondary_amine"
        },
        {
          "id": "ov-iminium",
          "caption": "Iminium",
          "kind": "molecule",
          "molecule_id": "n_methyl_benzyl_iminium"
        },
        {
          "id": "ov-tertiary-amine",
          "caption": "Tertiary amine",
          "kind": "molecule",
          "molecule_id": "n_n_dimethylbenzylamine"
        },
        {
          "id": "ov-methanol",
          "caption": "Methanol",
          "kind": "molecule",
          "molecule_id": "methanol"
        },
        {
          "id": "ov-methyl-benzoate",
          "caption": "Methyl benzoate",
          "kind": "molecule",
          "molecule_id": "methyl_benzoate"
        }
      ],
      "groups": [
        {
          "id": "ov-amine-plus-formaldehyde",
          "item_ids": [
            "ov-secondary-amine",
            "ov-formaldehyde"
          ],
          "separator": "plus"
        },
        {
          "id": "ov-acid-plus-methanol",
          "item_ids": [
            "ov-acid",
            "ov-methanol"
          ],
          "separator": "plus"
        }
      ],
      "connections": [
        {
          "id": "ov-reduce-aldehyde",
          "from": {
            "item": "ov-aldehyde"
          },
          "to": {
            "item": "ov-alcohol"
          },
          "above": "Reduction"
        },
        {
          "id": "ov-oxidize-direct",
          "from": {
            "item": "ov-aldehyde"
          },
          "to": {
            "item": "ov-acid"
          },
          "above": "Oxidation"
        },
        {
          "id": "ov-oxidize-alcohol",
          "from": {
            "item": "ov-alcohol"
          },
          "to": {
            "item": "ov-acid"
          }
        },
        {
          "id": "ov-oxidize-recycle",
          "from": {
            "item": "ov-alcohol"
          },
          "to": {
            "item": "ov-recycled-aldehyde"
          },
          "above": "Oxidation"
        },
        {
          "id": "ov-recycle-reduce",
          "from": {
            "item": "ov-recycled-aldehyde"
          },
          "to": {
            "item": "ov-alcohol"
          }
        },
        {
          "id": "ov-condensation",
          "from": {
            "item": "ov-aldehyde"
          },
          "to": {
            "item": "ov-imine"
          },
          "arrow": "equilibrium",
          "above": "Methylamine condensation / hydrolysis"
        },
        {
          "id": "ov-imine-reduction",
          "from": {
            "item": "ov-imine"
          },
          "to": {
            "item": "ov-secondary-amine"
          },
          "above": "Reduction"
        },
        {
          "id": "ov-formaldehyde-equilibrium",
          "from": {
            "group": "ov-amine-plus-formaldehyde"
          },
          "to": {
            "item": "ov-hemiaminal"
          },
          "arrow": "reversible",
          "above": "Addition / dissociation"
        },
        {
          "id": "ov-dehydration",
          "from": {
            "item": "ov-hemiaminal"
          },
          "to": {
            "item": "ov-iminium"
          },
          "above": "Dehydration"
        },
        {
          "id": "ov-iminium-reduction",
          "from": {
            "item": "ov-iminium"
          },
          "to": {
            "item": "ov-tertiary-amine"
          },
          "above": "Reduction"
        },
        {
          "id": "ov-esterification",
          "from": {
            "group": "ov-acid-plus-methanol"
          },
          "to": {
            "item": "ov-methyl-benzoate"
          },
          "arrow": "equilibrium",
          "above": "Esterification / hydrolysis"
        }
      ],
      "layout": {
        "kind": "flow",
        "direction": "right"
      },
      "note": "Illustrative network only; conditions and stoichiometric coproducts are omitted. The benzyl alcohol \u2194 benzaldehyde branch is a redox recycling loop; benzoic acid + methanol \u21cc methyl benzoate is illustrative esterification/hydrolysis. No experimental result or atom mapping is asserted."
    },
    "molecules": {
      "benzaldehyde": {
        "label": "Benzaldehyde",
        "atoms": [
          {
            "id": "min",
            "x": 100.27758394085419,
            "y": 66.93396576760664
          },
          {
            "id": "max",
            "x": 262.49238695660495,
            "y": 152.86603423239336
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "benzyl_alcohol": {
        "label": "Benzyl alcohol",
        "atoms": [
          {
            "id": "min",
            "x": 107.81039849212463,
            "y": 66.93396576760664
          },
          {
            "id": "max",
            "x": 270.02520150787535,
            "y": 152.86603423239336
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "benzoic_acid": {
        "label": "Benzoic acid",
        "atoms": [
          {
            "id": "min",
            "x": 92.0472,
            "y": 70.82985682970026
          },
          {
            "id": "max",
            "x": 249.5472,
            "y": 148.77214317029976
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "n_methyl_benzylamine": {
        "label": "N-methylbenzylamine",
        "atoms": [
          {
            "id": "min",
            "x": 76.70759532830712,
            "y": 66.7295026792692
          },
          {
            "id": "max",
            "x": 282.6924046716929,
            "y": 153.0704973207308
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "formaldehyde": {
        "label": "Formaldehyde",
        "atoms": [
          {
            "id": "min",
            "x": 154.275,
            "y": 109.801
          },
          {
            "id": "max",
            "x": 199.275,
            "y": 109.801
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "n_methylol_secondary_amine": {
        "label": "N-methylol secondary amine",
        "atoms": [
          {
            "id": "min",
            "x": 89.62529966862351,
            "y": 66.26162532422178
          },
          {
            "id": "max",
            "x": 286.0471134125507,
            "y": 159.9823746757782
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "n_methyl_benzyl_iminium": {
        "label": "Benzyl iminium intermediate",
        "atoms": [
          {
            "id": "min",
            "x": 77.64959228750865,
            "y": 66.02978475131306
          },
          {
            "id": "max",
            "x": 281.7504077124913,
            "y": 154.40803029689002
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "n_n_dimethylbenzylamine": {
        "label": "N,N-dimethylbenzylamine",
        "atoms": [
          {
            "id": "min",
            "x": 77.64959228750865,
            "y": 65.71087722721153
          },
          {
            "id": "max",
            "x": 281.7504077124913,
            "y": 154.08912277278847
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "n_methyl_benzaldimine": {
        "label": "N-methyl benzaldimine",
        "atoms": [
          {
            "id": "min",
            "x": 76.70759532830712,
            "y": 66.7295026792692
          },
          {
            "id": "max",
            "x": 282.6924046716929,
            "y": 153.0704973207308
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "methanol": {
        "label": "Methanol",
        "atoms": [
          {
            "id": "min",
            "x": 148.2972,
            "y": 109.801
          },
          {
            "id": "max",
            "x": 193.2972,
            "y": 109.801
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      },
      "methyl_benzoate": {
        "label": "Methyl benzoate",
        "atoms": [
          {
            "id": "min",
            "x": 76.75903847261611,
            "y": 58.988361709197
          },
          {
            "id": "max",
            "x": 282.64096152738387,
            "y": 154.16963829080302
          }
        ],
        "bonds": [],
        "svg": "<svg xmlns=\"http://www.w3.org/2000/svg\"/>"
      }
    }
  }
];
