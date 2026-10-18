import {z} from 'zod';
import {isDetails, detailsError} from './details-value.mjs';

// Nested content is arbitrary JSON, not a recursive scientific schema. Keep the
// advertised schema compact and enforce JSON integrity with the runtime validator.
export const details = z.unknown().refine(isDetails, detailsError)
  .meta({type:['object', 'array', 'string', 'number', 'boolean']})
  .describe('Optional supporting scientific context as freeform JSON: objects, arrays, strings, numbers or booleans. Prefer an object with a `summary` string recording context for future analysis; other keys are unrestricted. Nested null is allowed; omit for no details. Stored and inspectable, not displayed.');
