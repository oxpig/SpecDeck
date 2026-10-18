import {schemeFields} from './scheme-schema.mjs';
import {assetInput} from './asset-schema.mjs';
import {resolveAssets} from './assets.mjs';
import {renderSchemeSVG} from '../web/scheme-svg.mjs';
import { validateDestination, viewLink } from '../web/view-links.mjs';
import { LINE_PATTERNS, TRACE_PALETTES, COLOR_SCALES, HEX_COLOR } from "../web/plot-style.mjs";
import { MAX_GROUP_DEPTH, MAX_GROUP_LABEL } from "../web/view-group-model.mjs";
import { specdeckIcon } from "./branding.mjs";
import { library, registerNativeUI, renderMetadata } from "./native-ui.mjs";
import { errorDetails } from "./errors.mjs";
import { prepareSpectra } from "./preparation.mjs";
import fs from "node:fs/promises";
import path from "node:path";
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { readReportInput } from "./viewer-client.mjs";
import {
  materializedDocument,
  resolveDatasetFiles,
  requireValue,
} from "./package.mjs";
import { inspectionSections, validationReceipt } from "./report-operations.mjs";

// The protocol describes representation, never a required scientific analysis method.
const id = z.string().regex(/^(?!\.{1,2}$)[\w.-]+$/);
const record = z.object({ id }).passthrough();
const axis = z
  .object({
    label: z.string(),
    unit: z.string().nullable(),
    quantity: z.string().optional(),
  })
  .passthrough();
const array = z.union([
  z.array(z.number().nullable()),
  z.object({
    file: z.string(),
    dtype: z.enum(["float64-le", "float32-le"]),
    length: z.number().int().positive(),
    sha256: z.string().optional(),
  }),
]);
const dataset = z
  .object({
    id,
    kind: z.enum(["trace", "grid"]),
    source_ids: z.array(id),
    axes: z.object({ x: axis, y: axis, z: axis.optional() }),
    data: z.object({ x: array, y: array, z: array.optional() }),
  })
  .passthrough();
const molecule = z
  .object({
    smiles: z
      .string()
      .min(1)
      .optional()
      .describe(
        "SMILES/CXSMILES required for new molecules. Omit for metadata, group or geometry updates.",
      ),
    label: z.string().optional().describe("Short molecule name or identifier for display."),
    explanation: z.string().optional().describe("Optional concise molecule-level interpretation or qualification. Stored and queryable; not displayed in the viewer."),
    details: z.string().optional().describe("Optional fuller reasoning, provenance or limitations. Avoid repeating the explanation; retain observation-specific evidence on linked observations."),
    groups: z
      .record(
        id,
        z.object({
          label: z.string().optional(),
          atom_ids: z.array(id).min(1),
        }),
      )
      .optional(),
    geometry: z
      .object({
        unit: z.literal("angstrom"),
        method: z.string().min(1),
        coordinates: z.record(id, z.array(z.number()).length(3)),
      })
      .nullable()
      .optional(),
  })
  .passthrough();
const moleculeUpdate = molecule.refine(
  (m) =>
    !["graph", "atoms", "bonds", "hydrogen_reference"].some((k) =>
      Object.hasOwn(m, k),
    ),
  "Structural input is SMILES/CXSMILES; use inspected IDs only for groups and geometry",
);
const target = z.object({
  molecule_id: id,
  atom_ids: z.array(id).min(1).optional(),
  group_id: id
    .optional()
    .describe("Named atom group; use instead of atom_ids."),
});
const entityLink = z.object({
  entity_id: id,
  axis: z.enum(["x", "y", "z"]).optional(),
});
const entity = z
  .object({
    id,
    label: z.string().optional(),
    kind: z.string().min(1).optional().describe("Open descriptive kind; no registration or kind-specific behaviour."),
    properties: z.record(z.string(), z.unknown()).optional().describe("Descriptive JSON metadata, such as nucleus; does not select processing rules."),
    assignment: z
      .object({
        mode: z.enum(["exact", "collective", "ambiguous"]),
        targets: z.array(target).min(1),
      })
      .optional(),
  })
  .passthrough();
const assignmentAlternative = z
  .object({
    id,
    label: z.string().optional(),
    alternatives: z
      .array(z.array(z.object({ entity_id: id, target: target.describe("One candidate atom or atom set (atom_ids or group_id). All atoms in this target are assigned together within this possibility.") })).min(1))
      .min(2),
  })
  .passthrough();
const integralNormalization = z.union([
  z.object({
    mode: z.literal("reference").optional(),
    reference_id: id,
    value: z.number().positive(),
    unit: z.string().min(1),
    description: z.string().min(1),
  }).passthrough(),
  z.object({
    mode: z.literal("provided"),
    value: z.number(),
    unit: z.string().min(1),
    description: z.string().min(1),
  }).passthrough(),
]);
const integral = z.union([
  z.object({
    mode: z.literal("computed").nullable().optional(),
    baseline: z.union([
      z.object({kind: z.literal("none")}).passthrough(),
      z.object({kind: z.literal("constant"), value: z.number()}).passthrough(),
      z.object({kind: z.literal("linear"), y: z.array(z.number()).length(2)
        .describe("Baseline values at low x and high x, regardless of display direction.")}).passthrough(),
    ]),
    method: z.literal("trapezoid").optional(),
    normalization: integralNormalization.optional(),
  }).passthrough(),
  z.object({
    mode: z.literal("provided"),
    area: z.number(),
    area_unit: z.string().nullable(),
    method: z.string().min(1),
    curve: z.object({
      x: z.array(z.number()).min(2),
      cumulative: z.array(z.number()).min(2),
    }).passthrough().optional().describe("Optional matching arrays in source x and area units; endpoint change must equal area. Omit for scalar-only results."),
    normalization: integralNormalization.optional(),
  }).passthrough(),
]).describe("Integral on an x-only trace region; renders a curve or range line instead of a diamond. Default computed mode uses signed trapezoids with an explicit baseline. Provided mode accepts external methods. Extra provenance metadata is retained.");
const annotation = z
  .object({
    id,
    title: z.string().min(1).refine(v => v.trim().length > 0).describe("Chemist-facing headline stating the main finding, including essential uncertainty."),
    text: z.string().min(1).refine(v => v.trim().length > 0).describe("Compact key measurements or evidence, displayed in bold. Plain text; line breaks are preserved."),
    explanation: z.string().min(1).refine(v => v.trim().length > 0).optional().describe("Optional interpretation or essential qualification, displayed below text. Avoid repeating title or text."),
    details: z.string().min(1).refine(v => v.trim().length > 0).optional().describe("Optional fuller scientific record: reasoning, methods, supporting evidence and limitations. Stored and returned by inspection. Keep essential uncertainty visible in title, text or explanation."),
    anchor: z.union([z.object({
      dataset_id: id,
      kind: z.enum(["point", "region"]),
      coordinates: z.object({
        x: z.array(z.number()).min(1).max(2),
        y: z.array(z.number()).min(1).max(2).optional(),
      }),
    }).strict(), z.object({
      asset_id: id,
      kind: z.enum(['point', 'region']),
      coordinates: z.object({x:z.array(z.number().min(0).max(1)).min(1).max(2),y:z.array(z.number().min(0).max(1)).min(1).max(2)}).strict(),
    }).strict()]).describe('Spectral anchor: dataset coordinates. Image anchor: asset_id and normalized x/y in [0,1], origin top-left, y downward. Point uses one value per axis; region uses two bounds.'),
    classification: z.enum(["unclassified", "analyte", "non-analyte"]).optional().describe(
      "Classify recognised solvents, impurities and artifacts as non-analyte (red slash), even if their exact identity is unknown. Analyte is solid teal; omitted/unclassified is grey with a dot only while the signal role is unresolved. Apply consistently across spectra and integrals; revise earlier records as evidence changes. Independent of atom-assignment certainty.",
    ),
    marker: z
      .object({
        placement: z.enum(["auto", "above", "below", "at"]).optional().describe(
          "For 1D signals choose above for upward peaks or below for downward troughs, even when intensities remain positive (e.g. IR transmittance). Regions use the displayed upper/lower extremum; points use the nearest sample. Auto follows sign relative to zero; at removes the offset. No visual tuning is needed.",
        ),
      })
      .strict()
      .optional()
      .describe(
        "Optional diamond placement relative to the trace or explicit anchor coordinates; changes presentation only.",
      ),
    integral: integral.optional(),
    targets: z.array(target).min(1).optional(),
    entities: z.array(entityLink).optional(),
  })
  .passthrough();
const plotStyle = z.object({
  color: z.string().regex(HEX_COLOR).optional(),
  line_style: z.enum(Object.keys(LINE_PATTERNS)).optional(),
  line_width: z.number().positive().max(10).optional().describe("CSS pixels. Prefer the default; override only for a specific readability need or user request."),
}).strict();
const displayAxis = z
  .object({
    direction: z.enum(["ascending", "descending"]).optional(),
    scale: z.enum(["linear", "log"]).optional(),
    range: z.array(z.number()).length(2).optional().describe("Initial and reset display range [low, high], in displayed axis units before logarithms. Reuse existing datasets for focused views; data and annotations are unchanged."),
    show_ticks: z.boolean().optional(),
    include_zero: z.boolean().optional(),
  })
  .passthrough();
const viewBase = {
  group_path: z.array(z.string().min(1).max(MAX_GROUP_LABEL).refine(s => s.trim() === s && s.trim().length > 0, "Use nonblank labels without surrounding whitespace")).max(MAX_GROUP_DEPTH).optional().describe("Optional navigation path, outermost first; free labels such as sample, condition or technique. Omit or use [] for report-level tabs available in every group. Visible tabs follow the report's views order. Does not change evidence links."),
  id,
  label: z
    .string()
    .min(1)
    .describe(
      "Short human-readable tab name. Lead spectral labels with the experiment, e.g. ¹H NMR or NOESY; add known sample/condition details only to distinguish views. Keep source filenames in provenance; do not invent identities.",
    ),
};
const view = z.union([
  z.object({...viewBase, kind:z.literal('image'), asset_id:id,
    alt:z.string().min(1).describe('Description of the displayed image.'),
    molecule_ids:z.array(id).optional().describe('Optional molecules beside the image; omitted means all, [] hides the panel.'),
  }).strict(),
  z
    .object({
      ...viewBase,
      kind: z.enum(["line", "sticks", "contour", "heatmap"]),
      series: z
        .array(z.object({ dataset_id: id, label: z.string().optional(),
          display: z.object({ y_scale: z.number().positive().optional(), y_offset: z.number().optional() }).strict().optional().describe("Display y = source y × y_scale + y_offset (defaults 1, 0). Line/stick views with linear y only; each dataset once. Data, annotations and integrals retain source coordinates."),
          style: plotStyle.optional().describe("Optional line/stick colour, pattern and width overrides. Defaults use the view palette and solid lines; monochrome varies patterns.") }))
        .min(1),
      molecule_ids: z
        .array(id)
        .optional()
        .describe(
          "Molecules offered beside this spectrum; omitted means all, [] hides the panel.",
        ),
      x: displayAxis.optional(),
      y: displayAxis.optional(),
      navigation: z.enum(["x", "xy"]).optional(),
      contour_levels: z.array(z.number()).optional(),
      palette: z.enum(Object.keys(TRACE_PALETTES)).optional().describe("Line/stick palette; default specdeck."),
      color_scale: z.union([z.enum(Object.keys(COLOR_SCALES)), z.array(z.string().regex(HEX_COLOR)).min(2).max(32)]).optional().describe("Heatmap scale or equally spaced #RRGGBB stops. Default teal for nonnegative data, rose-teal for signed data. Signed range is centred at zero."),
      contour_style: z.object({positive: plotStyle.optional(), negative: plotStyle.optional()}).strict().optional().describe("Contour sign overrides; defaults remain solid black positive and red negative."),
    })
    .passthrough(),
  z
    .object({
      ...viewBase,
      kind: z.literal("molecules"),
      representation: z.enum(["2d", "3d"]).optional().describe("Defaults to 2D. Set \"3d\" only when the user explicitly requests interactive 3D. Requires stored geometry; supplying geometry alone does not enable 3D display."),
      molecule_ids: z
        .array(id)
        .min(1)
        .describe("Existing molecule IDs to display, in order."),
    })
    .passthrough(),
  z
    .object({
      ...viewBase,
      kind: z.literal("scheme"),
      ...schemeFields,
    })
    .passthrough(),
]);
const report = z
  .object({
    format: z.literal("specdeck-viewer-v1"),
  assets: z.array(assetInput).max(100).optional(),
    id,
    title: z.string().min(1),
    sources: z.array(record).optional(),
    datasets: z.array(dataset).optional(),
    molecules: z.record(z.string(), molecule).optional(),
    views: z.array(view).optional(),
    annotations: z.array(annotation).optional(),
    entities: z.array(entity).optional(),
    assignment_alternatives: z.array(assignmentAlternative).optional(),
  })
  .passthrough();
const input = {
  package_path: z
    .string()
    .optional()
    .describe("Absolute report JSON path; binary arrays resolve beside it."),
  report: report
    .optional()
    .describe(
      "Inline report, alternative to package_path. At least one view or molecule is required.",
    ),
  base_dir: z
    .string()
    .optional()
    .describe("Absolute base for inline array file descriptors."),
};
const session = {
  report_id: z
    .string()
    .regex(/^[a-f0-9]{24}$/)
    .describe(
      "Persistent report_id returned by open_report or list_reports; independent of any viewer.",
    ),
};
const mutation = {
  ...session,
  expected_revision: z
    .string()
    .describe(
      "Revision from the most recent inspection or successful update; stale updates are rejected.",
    ),
};
const atomResult = z
  .object({
    id,
    element: z.string(),
    charge: z.number(),
    isotope: z.number(),
    map_number: z.number(),
    hydrogens: z.number(),
    bonded_to: z.array(id),
    x: z.number(),
    y: z.number(),
    visible: z.boolean(),
  })
  .passthrough();
const moleculeResult = z
  .object({
    id,
    smiles: z.string(),
    label: z.string(),
    fingerprint: z.string(),
    formula: z.string(),
    canonical_smiles: z.string(),
    graph: z
      .object({
        atoms: z.array(z.object({ id, element: z.string() }).passthrough()),
        bonds: z.array(
          z
            .object({ atoms: z.array(id).length(2), order: z.string() })
            .passthrough(),
        ),
      })
      .passthrough(),
    atoms: z.array(atomResult),
    bonds: z.array(
      z
        .object({ atoms: z.array(id).length(2), order: z.string() })
        .passthrough(),
    ),
  })
  .passthrough();
const reportResult = z
  .object({
    id: z.string(),
    title: z.string(),
    revision: z.string(),
    views: z.array(
      z
        .object({ id: z.string(), label: z.string(), kind: z.string() })
        .passthrough(),
    ),
    datasets: z.array(z.object({ id: z.string() }).passthrough()),
    molecules: z.record(
      z.string(),
      z.object({ smiles: z.string(), atom_count: z.number() }).passthrough(),
    ),
  })
  .passthrough();
const counts = z.record(z.string(), z.number().int().nonnegative());
const mutationResult = z.object({
  id: z.string(),
  revision: z.string(),
  counts,
  changes: z.record(
    z.string(),
    z.object({
      upserted_ids: z.array(z.string()),
      removed_ids: z.array(z.string()),
      upserted_count: z.number().int(),
      removed_count: z.number().int(),
      ids_truncated: z.boolean(),
    }),
  ),
  warnings: z.array(z.string()),
});
const inspectionResult = z.object({
  id: z.string(),
  title: z.string(),
  revision: z.string(),
  counts,
  section: z.enum(inspectionSections),
  fields: z.array(z.string()).optional().describe("Present only for partial reads; includes the always-returned id."),
  unavailable_fields: z.array(z.string()).optional().describe("Requested fields absent from every record on this page; may be optional, misspelled or excluded. Does not establish absence elsewhere in the report."),
  records: z.array(z.record(z.string(), z.unknown())),
  total: z.number().int(),
  offset: z.number().int(),
  limit: z.number().int(),
  next_offset: z.number().int().nullable(),
});
const dataPath = z
  .string()
  .min(1)
  .optional()
  .describe(
    "Absolute local JSON fragment path, alternative to inline records. Put the same payload fields in the file; omit report_id and expected_revision. Do not combine with inline payload fields.",
  );
const moleculePayload = z
  .object({
    molecules: z
      .record(z.string(), moleculeUpdate)
      .refine((v) => Object.keys(v).length > 0, "Nonempty molecules required"),
    views: z.array(view).optional(),
  })
  .strict();
const evidencePayload = z
  .object({
    entities: z.array(entity).optional(),
    assignment_alternatives: z.array(assignmentAlternative).optional(),
    annotations: z.array(annotation).optional(),
  })
  .strict();
const viewPayload = z.object({
  assets: z.array(assetInput).max(100).optional(),
  views: z.array(view).min(1).optional(),
  view_order: z.array(id).min(1).optional().describe(
    "All resulting view IDs exactly once, in desired order, including automatic tabs. Applied after view updates; omit to retain existing order and append new views.",
  ),
}).strict().refine(v => v.views !== undefined || v.view_order !== undefined, "Supply views or view_order");
const annotationPayload = z
  .object({ annotations: z.array(annotation).min(1) })
  .strict();

// File and inline payloads take exactly the same validation path before any viewer mutation.
async function readUpdate(args, schema) {
  const inline = Object.fromEntries(
    Object.keys(schema.shape)
      .filter((key) => args[key] !== undefined)
      .map((key) => [key, args[key]]),
  );
  let payload = inline;
  if (args.data_path !== undefined) {
    requireValue(
      Object.keys(inline).length === 0,
      "Supply data_path OR inline records, not both",
    );
    requireValue(path.isAbsolute(args.data_path), "data_path must be absolute");
    payload = JSON.parse(await fs.readFile(args.data_path, "utf8"));
  }
  return schema.parse(payload);
}
const server = new McpServer(
  {
    name: "specdeck",
    title: "SpecDeck",
    version: "0.1.0",
    icons: [specdeckIcon],
  },
  {
    instructions:
      "Use SpecDeck to create, explore and revise interactive chemical reports. Reports can combine data, molecular structures and interpretations, with evidence links connecting observations across experiments and to molecular targets.",
  },
);
function tool(
  name,
  title,
  description,
  inputSchema,
  handler,
  {
    read = false,
    destructive = false,
    idempotent = true,
    open = false,
    resultSchema = reportResult,
    meta,
  } = {},
) {
  server.registerTool(
    name,
    {
      title,
      description,
      _meta: meta,
      inputSchema,
      outputSchema: z.object({ result: resultSchema }),
      annotations: {
        readOnlyHint: read,
        destructiveHint: destructive,
        idempotentHint: idempotent,
        openWorldHint: open,
      },
    },
    async (args) => {
      try {
        const result = await handler(args);
        return {
          structuredContent: { result },
          content: [{ type: "text", text: JSON.stringify(result) }],
        };
      } catch (error) {
        return {
          isError: true,
          content: [
            { type: "text", text: JSON.stringify(errorDetails(error)) },
          ],
        };
      }
    },
  );
}
tool(
  "prepare_spectra",
  "Prepare selected spectra",
  "Decode explicitly selected datasets into a prepared report without opening or modifying a viewer. Native formats: bruker-pdata (processed real 1D/2D), spectralworks-swx (supported centroid layout), spectralworks-swrx (supported processed-results layout). Each path names one exact dataset or file; no archive extraction or recursive discovery. One input can yield many datasets and editable suggested views. Other formats return unsupported; consider external preparation. Review every per-source outcome. Open package_path with open_report, or pass it as data_path to add_datasets in an existing report.",
  {
    sources: z
      .array(
        z.object({
          format: z
            .string()
            .min(1)
            .describe(
              "Supported: bruker-pdata, spectralworks-swx, spectralworks-swrx. Use separate entries for SWX and SWRX files. Other identifiers receive an explicit unsupported result.",
            ),
          path: z
            .string()
            .min(1)
            .describe(
              "Absolute path to one explicitly selected dataset, including its required companion files.",
            ),
          label: z
            .string()
            .min(1)
            .optional()
            .describe(
              "Optional tab label, or prefix for multiple suggested views. Suggested views remain editable.",
            ),
        }),
      )
      .min(1),
    title: z.string().min(1).optional(),
    output_dir: z
      .string()
      .optional()
      .describe(
        "Absolute parent for a new prepared-document directory; defaults to SpecDeck application data. Existing files are never overwritten.",
      ),
  },
  prepareSpectra,
  {
    idempotent: false,
    resultSchema: z.object({
      status: z.enum(["ready", "partial", "failed"]),
      package_path: z.string().nullable(),
      results: z.array(
        z.object({
          index: z.number(),
          path: z.string(),
          format: z.string(),
          status: z.enum(["loaded", "unsupported", "failed"]),
          code: z.string().optional(),
          message: z.string().optional(),
          recovery: z.string().optional(),
          setup_command: z
            .object({ command: z.string(), args: z.array(z.string()) })
            .optional(),
          dataset_id: z.string().optional(),
          view_id: z.string().optional(),
          label: z.string().optional(),
          dataset_count: z.number().int().optional(),
          view_count: z.number().int().optional(),
          summary: z.record(z.string(), z.unknown()).optional(),
          diagnostics_path: z.string().optional(),
          warnings: z.array(z.string()).optional(),
        }),
      ),
    }),
  },
);
const edit = (args, changes) =>
  library.mutate(args.report_id, {
    base_revision: args.expected_revision,
    edit: changes,
  });
tool(
  "list_reports",
  "List saved reports",
  "Find saved SpecDeck reports to inspect or reopen. No viewer needs to be running.",
  {
    sort: z.enum(["updated", "oldest", "title"]).optional(),
    folder: z.string().optional().describe("all (default), unfiled, trash, or a folder ID from this listing."),
    query: z.string().max(256).optional().describe("Search report titles, view titles, group names and molecule labels."),
    offset: z.number().int().nonnegative().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  },
  (a) => library.list(a),
  {
    read: true,
    resultSchema: z.object({
      reports: z.array(
        z.object({
          report_id: z.string(),
          id: z.string(),
          title: z.string(),
          revision: z.string(),
          updated_at: z.string(),
          folder_id: z.string().nullable(),
          deleted_at: z.string().nullable(),
          contents: z.array(z.string()).describe("Top-level groups and report-level view titles, in authored order."),
          has_thumbnail: z.boolean(),
          counts: z.object({datasets: z.number(), observations: z.number(), molecules: z.number()}),
        }),
      ),
      total: z.number(),
      folders: z.array(z.object({id:z.string(),name:z.string(),count:z.number()})),
      trash_count: z.number(),
      statistics: z.object({reports: z.number(), datasets: z.number(), observations: z.number(), molecules: z.number()}),
    }),
  },
);
tool(
  "search_reports",
  "Search saved reports",
  "Find reports by words in titles, tabs/groups, molecule labels, folder names and saved source filenames/paths/titles. All whitespace-separated terms must match at word boundaries; case-insensitive, ranked by relevance. Returns short match excerpts and IDs for inspect_report, open_report or viewer_library. Empty query lists filtered matches by modification time. Excludes Trash unless requested; does not open the viewer or read original files.",
  {
    query:z.string().max(256).optional(),
    folder:z.string().optional().describe("all (default), unfiled, trash, or a folder ID from list_reports."),
    updated_since:z.iso.datetime({offset:true}).optional().describe("Inclusive report modification time, not experiment acquisition time."),
    updated_until:z.iso.datetime({offset:true}).optional().describe("Inclusive report modification time."),
    datasets_min:z.number().int().nonnegative().optional(),
    datasets_max:z.number().int().nonnegative().optional().describe("Set 0 to find reports with no datasets."),
    offset:z.number().int().nonnegative().optional(),
    limit:z.number().int().min(1).max(100).optional().describe("Results per page; default 10. Follow next_offset for all matches."),
  },
  args=>library.search(args),
  {read:true,resultSchema:z.object({
    reports:z.array(z.object({
      report_id:z.string(),title:z.string(),updated_at:z.string(),folder_id:z.string().nullable(),folder_name:z.string().nullable(),
      counts:z.object({datasets:z.number(),observations:z.number(),molecules:z.number()}),
      matches:z.array(z.object({field:z.enum(["title","view","group","molecule","source","folder"]),text:z.string()})),
    })),
    total:z.number(),offset:z.number(),limit:z.number(),next_offset:z.number().nullable(),
  })},
);
const molecularRecordSchema=z.object({
  report_id:z.string(),report_title:z.string(),revision:z.string(),folder_id:z.string().nullable(),folder_name:z.string().nullable(),
  molecule_id:z.string(),label:z.string(),source_smiles:z.string(),canonical_structure:z.string(),formula:z.string(),score:z.number().optional(),
});
const molecularMethodSchema=z.object({version:z.number(),rdkit_version:z.string(),identity:z.string(),fingerprint:z.string(),radius:z.number(),bits:z.number(),chirality:z.boolean(),metric:z.string()});
const moleculePaging={offset:z.number().int().nonnegative().optional(),limit:z.number().int().min(1).max(100).optional().describe("Molecule matches per page; default 20, maximum 100. Follow next_offset for all matches.")};
const moleculeFolder=z.string().optional().describe("all (default), unfiled, trash, or a folder ID from list_reports. Trash is excluded unless requested.");
tool(
  "search_molecules", "Search molecular structures",
  "Find molecules across saved reports by exact structure or ranked Morgan/Tanimoto similarity. Query SMILES/CXSMILES or an existing report/molecule reference. Exact matching ignores atom maps and drawing labels but preserves stereo, isotopes, charge, components and tautomers. Similarity scores are not identity proofs. Returns molecule matches with report IDs; deduplicate report IDs before bulk organization. Read-only apart from rebuildable caches; requires the prepared scientific runtime for uncached structures. Does not open the viewer.",
  {query:z.union([z.object({smiles:z.string().trim().min(1).max(100000)}).strict(),z.object({report_id:session.report_id,molecule_id:id}).strict()]),
   mode:z.enum(["exact","similarity"]),min_similarity:z.number().min(0).max(1).optional().describe("Similarity mode only. Omit for nearest matches without a score cutoff."),folder:moleculeFolder,...moleculePaging},
  args=>library.searchMolecules(args),
  {read:true,resultSchema:z.object({records:z.array(molecularRecordSchema),total:z.number(),total_reports:z.number(),offset:z.number(),limit:z.number(),next_offset:z.number().nullable(),mode:z.enum(["exact","similarity"]),query_structure:z.string(),method:molecularMethodSchema})},
);
tool(
  "list_molecules", "Read molecular catalogue",
  "Read compact structures and report/molecule IDs for custom chemical searches or analysis. Supply report_id OR folder; otherwise lists active reports. No spectra, atom tables or drawings. For complete scoped data set export_path to a NEW absolute JSON file and omit pagination; returns only path, count and method. Never overwrites a file. Rebuildable indexing may require the prepared scientific runtime. Does not open the viewer.",
  {report_id:session.report_id.optional(),folder:moleculeFolder,...moleculePaging,export_path:z.string().optional()},
  args=>library.listMolecules(args),
  {resultSchema:z.union([
    z.object({records:z.array(molecularRecordSchema),total:z.number(),offset:z.number(),limit:z.number(),next_offset:z.number().nullable(),method:molecularMethodSchema}),
    z.object({export_path:z.string(),total:z.number(),method:molecularMethodSchema}),
  ])},
);
tool(
  "open_report",
  "SpecDeck",
  "Display a report in the native SpecDeck panel. Supply report_id to reopen saved work, OR package_path / inline report to import. Reopening preserves accepted data. Returns a durable report_id for later tools; no browser URL is needed. In hosts without MCP Apps the report remains available through tools.",
  { ...input, report_id: session.report_id.optional() },
  async (a) => {
    if (a.report_id) {
      requireValue(
        !a.package_path && !a.report && !a.base_dir,
        "Supply report_id OR new report input",
      );
      const state = await library.access(a.report_id, (s) =>
        library.reference(a.report_id, s),
      );
      return { ...state, reused: true };
    }
    return library.open(a);
  },
  {
    meta: renderMetadata,
    resultSchema: z.object({
      report_id: z.string(),
      id: z.string(),
      title: z.string(),
      revision: z.string(),
      reused: z.boolean(),
    }),
  },
);
tool(
  "get_view_link",
  "Link to SpecDeck evidence",
  "Return a validated link that opens a saved report view in the Codex global SpecDeck app. Use the returned URL in Markdown explanations. Does not open a viewer or change the report. Optional annotation_id highlights one observation; optional bounds override automatic observation framing in displayed axis units (before logarithms). Links address the current saved report, not a frozen revision, and require a configured Codex installation.",
  {
    ...session,
    view_id: id,
    annotation_id: id.optional(),
    bounds: z.object({
      x: z.array(z.number()).length(2).optional(),
      y: z.array(z.number()).length(2).optional(),
    }).strict().optional(),
  },
  async (args) => library.access(args.report_id, ({pkg}) => {
    validateDestination(args, {
      views: pkg.views,
      datasets: [...pkg.datasets.values()],
      annotations: pkg.doc.annotations || [],
    });
    return {
      url: viewLink(process.env.SPECDECK_APP_LINK_BASE, args),
      report_id: args.report_id,
      view_id: args.view_id,
      revision: pkg.revision,
    };
  }),
  {
    read: true,
    resultSchema: z.object({
      url: z.string(), report_id: z.string(), view_id: z.string(), revision: z.string(),
    }),
  },
);
tool(
  "validate_report",
  "Validate prepared report",
  "Check arrays, axes, references and SMILES without opening a viewer. Returns validity, report identity, revision and record counts only; no report records or arrays. Molecule depiction requires the prepared scientific runtime; missing runtime returns an external setup command.",
  input,
  async (a) => validationReceipt(await readReportInput(a)),
  {
    read: true,
    resultSchema: z.object({
      valid: z.literal(true),
      id: z.string(),
      title: z.string(),
      revision: z.string(),
      counts,
    }),
  },
);
tool(
  "inspect_report",
  "Inspect current report",
  "Inspect a saved report’s overview or records by section. For observations, select section annotations and narrow results using query, dataset_id, view_id, entity_ids or molecule_id as appropriate. For views displaying a dataset, use section views with dataset_id. Results include report identity, revision, counts and paginated records. Filters intersect before pagination and field selection, preserving report order. Use fields to select returned record fields and expected_revision for consistent reads. Spectral observation_count and integral_count cover whole datasets, not peak counts or completeness scores. Dataset sample arrays, asset data, molecule SVG and atom tables are excluded.",
  {
    ...session,
    section: z
      .enum(inspectionSections)
      .optional()
      .describe(
        "Default overview returns short tab records; other sections return their metadata. Views use label for tab names, series for spectral dataset references, and asset_id for images.",
      ),
    fields: z.array(z.string().regex(/^[A-Za-z_][A-Za-z0-9_-]{0,127}$/)).min(1).max(32)
      .refine(values => new Set(values).size === values.length, "fields must be distinct").optional()
      .describe("Return selected top-level record fields; id is always included. Example: [title, text, explanation]. Omit for the usual complete inspection records, especially before edits that replace whole records. Absent fields are omitted; unavailable_fields lists names absent from every returned record. No nested paths or access to excluded payloads."),
    dataset_id: id.optional().describe("Existing dataset ID. For annotations: observations anchored to it, including integrals. For views: tabs with any series referencing it, including overlays."),
    view_id: id.optional().describe("For section annotations only: observations anchored to a spectrum or image view's data. Overlays include all series; zoom and visibility do not restrict matches. Molecule/scheme views are unsupported."),
    query: z.string().refine(value => value.trim().length > 0, "query must be nonblank").optional()
      .describe("For section annotations only: case-insensitive search of title, text, explanation and details. Every whitespace-separated term must occur as a literal substring in at least one of those fields. No regex, fuzzy matching or ranking. Searches full text regardless of selected output fields."),
    molecule_id: id.optional().describe("For section annotations only: return annotations linked to this report-local molecule through direct targets or entity assignments, including ambiguous candidates."),
    entity_ids: z.array(id).min(1).max(100).optional().describe("For section annotations only: observations linked to any of these existing entities, including unassigned ones; paginated with offset/limit."),
    ids: z
      .array(id)
      .min(1)
      .max(100)
      .optional()
      .describe(
        "Filter the selected section by IDs; integrals use annotation IDs, overview uses view IDs.",
      ),
    offset: z.number().int().nonnegative().optional(),
    limit: z
      .number()
      .int()
      .min(1)
      .max(100)
      .optional()
      .describe("Records per page, default 20, maximum 100."),
    expected_revision: z
      .string()
      .optional()
      .describe(
        "Optional revision guard, useful when paging or reading related records.",
      ),
  },
  ({ report_id, ...query }) => library.inspect(report_id, query),
  { read: true, resultSchema: inspectionResult },
);
tool(
  "inspect_molecule",
  "Inspect molecule",
  "Retrieve the stored explicit-atom graph with stable atom IDs, groups, stereochemistry and optional geometry. For computation set export_path to a new absolute JSON file; the response stays compact. Atom IDs are scoped to this molecule and are not SMILES indices. Structural input is SMILES/CXSMILES, not an authored graph.",
  {
    ...session,
    molecule_id: id,
    export_path: z.string().optional(),
    expected_revision: z.string().optional(),
  },
  (a) => library.molecule(a.report_id, a.molecule_id, a),
  {
    // Optional export creates a local file, though the report stays unchanged.
    read: false,
    idempotent: false,
    resultSchema: z.object({
      revision: z.string(),
      molecule: moleculeResult.optional(),
      export_path: z.string().optional(),
      molecule_id: id.optional(),
      atom_count: z.number().optional(),
      fingerprint: z.string().optional(),
    }),
  },
);
tool(
  "publish_report",
  "Replace complete report",
  "Atomically replace a report from package_path OR inline report. Preserve report ID and exact SMILES under existing molecule IDs. Prefer targeted tools for small edits.",
  { ...input, ...mutation },
  async (a) =>
    library.mutate(
      a.report_id,
      {
        base_revision: a.expected_revision,
        package: materializedDocument(await readReportInput(a)),
      },
      false,
    ),
  { destructive: true, resultSchema: mutationResult },
);
tool(
  "update_molecules",
  "Add or update molecules",
  "Create molecules from SMILES/CXSMILES; atom IDs and the expanded graph are persisted. For an existing molecule omit smiles to patch labels, explanation, details, groups or geometry while retaining other fields. Each supplied groups or geometry field replaces that field completely. Supplying smiles replaces the complete authored record. Changed structure requires a new molecule ID. Never submit graph or atom tables as structural input. Optional views are upserted in the same transaction. If no molecular view exists, a Molecules tab is automatic. Supply inline molecules and optional views OR data_path containing those fields.",
  {
    ...mutation,
    data_path: dataPath,
    molecules: moleculePayload.shape.molecules.optional(),
    views: z.array(view).optional(),
  },
  async (a) => edit(a, await readUpdate(a, moleculePayload)),
  { destructive: true, resultSchema: mutationResult },
);
tool(
  "update_views",
  "Add or update viewer tabs",
  "Upsert full view records by ID, preserving other tabs. Agent chooses labels, group_path navigation and presentation. Schemes use items, groups and connections with flow, cycle or manual layout; native 2D/3D molecules retain atom selection. Image views display standalone retained images, including rendered PDF pages, with point or region annotations. Optional assets import static SVG/PNG/WebP files into the report in the same transaction. Inline asset file paths must be absolute; data_path file references resolve beside that JSON. Optional view_order reorders all resulting tabs by ID without resending records. Without it, existing positions stay fixed and new views append. Supply views and/or view_order, optionally with assets, OR data_path containing those fields.",
  { ...mutation, data_path: dataPath, ...viewPayload.shape },
  async (a) => {
    const payload = await readUpdate(a, viewPayload);
    if (payload.assets && !a.data_path) requireValue(payload.assets.every(asset => path.isAbsolute(asset.file)), 'Inline asset paths must be absolute');
    if (payload.assets) payload.assets = await resolveAssets(payload.assets, a.data_path ? path.dirname(a.data_path) : process.cwd());
    return edit(a, payload);
  },
  { destructive: true, resultSchema: mutationResult },
);
server.registerTool('render_view', {
  title:'Preview a reaction scheme',
  description:'Render a saved scheme as a self-contained SVG resource with its revision, dimensions and layout warnings. Does not alter the report or open a browser. 3D items use their authored initial orientation; atom interaction remains available in the viewer. Currently supports scheme views only. Set diagnostics_only to true to return revision, dimensions and layout warnings without the SVG resource.',
  inputSchema:{report_id:session.report_id,view_id:id,expected_revision:z.string().optional(),diagnostics_only:z.boolean().default(false)},
  annotations:{readOnlyHint:true,destructiveHint:false,idempotentHint:true,openWorldHint:false},
  outputSchema:z.object({report_id:z.string(),view_id:z.string(),revision:z.string(),width:z.number(),height:z.number(),warnings:z.array(z.string())}),
}, async args => {
  try {
    return await library.access(args.report_id,({pkg})=>{
      requireValue(args.expected_revision===undefined||args.expected_revision===pkg.revision,'Revision conflict; inspect the report again');
      const view=pkg.views.find(v=>v.id===args.view_id);
      requireValue(view?.kind==='scheme','render_view requires an existing scheme view');
      const {svg,...result}=renderSchemeSVG(view,Object.fromEntries(pkg.molecules),pkg.assets);
      const metadata={report_id:args.report_id,view_id:args.view_id,revision:pkg.revision,...result};
      const content=[{type:'text',text:JSON.stringify(metadata)}];
      if(!args.diagnostics_only)content.push({type:'resource',resource:{uri:`specdeck://reports/${args.report_id}/schemes/${args.view_id}/${pkg.revision}.svg`,mimeType:'image/svg+xml',text:svg}});
      return {structuredContent:metadata,content};
    });
  } catch(error) {return {isError:true,content:[{type:'text',text:JSON.stringify(errorDetails(error))}]};}
});
tool(
  "write_annotations",
  "Add or update observations",
  "Upsert full annotation records by ID. Supply a spectral or image anchor, title, compact text and optional explanation, details, atom targets or integral metadata. Retain existing metadata and links when replacing a record. The agent chooses scientific methods; this tool checks representation. Supply annotations OR data_path containing an annotations array; prefer the file for large generated batches.",
  {
    ...mutation,
    data_path: dataPath,
    annotations: z.array(annotation).min(1).optional(),
  },
  async (a) => edit(a, await readUpdate(a, annotationPayload)),
  { destructive: true, resultSchema: mutationResult },
);
tool(
  "write_entities",
  "Link observations through shared entities",
  "Create or revise shared identities when observations refer to the same underlying thing, including NMR resonances and tracked ions. Kinds are open text; entities can remain unassigned. Link with entities:[{entity_id,axis?}]. Include annotations and paired alternatives atomically; each alternative maps entities to non-overlapping atoms or atom groups, with all atoms in each group assigned together. Exact assigns one atom or one whole molecule; collective means all selected atoms contribute; ambiguous means one unresolved candidate atom. No scientific inference runs here.",
  {
    ...mutation,
    data_path: dataPath,
    ...Object.fromEntries(
      Object.entries(evidencePayload.shape).map(([k, v]) => [k, v.optional()]),
    ),
  },
  async (a) => {
    const payload = await readUpdate(a, evidencePayload);
    requireValue(Object.keys(payload).length > 0, "Supply entity evidence");
    return edit(a, payload);
  },
  { destructive: true, resultSchema: mutationResult },
);
tool(
  "add_datasets",
  "Deposit prepared spectral data",
  "Upsert prepared datasets, sources and optional views together. Supply data_path (JSON fragment with datasets, sources and views) OR datasets. File descriptors resolve beside data_path, or beneath base_dir for inline inputs. No vendor decoder or scientific processing runs here.",
  {
    ...mutation,
    data_path: z.string().optional(),
    datasets: z.array(dataset).optional(),
    sources: z.array(record).optional(),
    views: z.array(view).optional(),
    base_dir: z.string().optional(),
  },
  async (a) => {
    requireValue(
      Boolean(a.data_path) !== Boolean(a.datasets),
      "Supply data_path OR datasets",
    );
    let data, base;
    if (a.data_path) {
      requireValue(path.isAbsolute(a.data_path), "data_path must be absolute");
      requireValue(
        a.sources === undefined &&
          a.views === undefined &&
          a.base_dir === undefined,
        "Put sources and views inside the data_path fragment",
      );
      const file = await fs.realpath(a.data_path);
      data = JSON.parse(await fs.readFile(file, "utf8"));
      base = path.dirname(file);
    } else {
      data = { datasets: a.datasets, sources: a.sources, views: a.views };
      requireValue(
        !a.base_dir || path.isAbsolute(a.base_dir),
        "base_dir must be absolute",
      );
      base = a.base_dir ?? process.cwd();
    }
    requireValue(
      Array.isArray(data.datasets) && data.datasets.length,
      "Nonempty datasets required",
    );
    const changes = {
      datasets: await resolveDatasetFiles(data.datasets, base),
    };
    for (const key of ["sources", "views"])
      if (data[key] !== undefined) changes[key] = data[key];
    return edit(a, changes);
  },
  { destructive: true, resultSchema: mutationResult },
);
tool(
  "remove_records",
  "Remove report records",
  "Remove explicitly identified records in one transaction. Rejects dangling references. Use publish_report when replacing dependent records together.",
  {
    ...mutation,
    remove: z.object({
      assets: z.array(id).optional(),
      sources: z.array(id).optional(),
      datasets: z.array(id).optional(),
      molecules: z.array(id).optional(),
      views: z.array(id).optional(),
      annotations: z.array(id).optional(),
      entities: z.array(id).optional(),
      assignment_alternatives: z.array(id).optional(),
    }),
  },
  (a) => edit(a, { remove: a.remove }),
  { destructive: true, resultSchema: mutationResult },
);
registerNativeUI(server);
for (const [name, title] of Object.entries({
  contract: "Array and view contract",
  preparation: "Native preparation and external fallback",
  molecules: "SMILES/CXSMILES, groups and 3D",
  schemes: "Reaction scheme composition and artwork",
  evidence: "Entities and molecular assignments",
  integrals: "Integral overlay methods",
  "science-runtime": "External scientific runtime",
  mcp: "MCP workflow and examples",
})) {
  server.registerResource(
    name,
    "specdeck://docs/" + name,
    { title, mimeType: "text/markdown" },
    async (uri) => ({
      contents: [
        {
          uri: uri.href,
          mimeType: "text/markdown",
          text: await fs.readFile(
            new URL(
              "../skills/specdeck/references/" + name + ".md",
              import.meta.url,
            ),
            "utf8",
          ),
        },
      ],
    }),
  );
}
await server.connect(new StdioServerTransport());
