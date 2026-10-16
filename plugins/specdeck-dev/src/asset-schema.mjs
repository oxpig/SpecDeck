import {z} from 'zod';

// One retained-asset input contract for image views and reaction schemes.
export const assetInput = z.object({
  id:z.string().regex(/^(?!\.{1,2}$)[\w.-]+$/),
  file:z.string().min(1),
  provenance:z.object({
    path:z.string().min(1),
    page:z.number().int().positive().optional(),
    note:z.string().min(1).optional(),
  }).strict().optional().describe('Optional original source path, 1-based PDF page and crop/conversion note. Reference only; the original file is not copied.'),
}).strict();
