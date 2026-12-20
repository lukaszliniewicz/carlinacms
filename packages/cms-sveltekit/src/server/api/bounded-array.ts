import { z } from 'zod';

/**
 * An array schema that refuses an over-long array before it parses a single
 * element, with its own length guard rather than relying on the order zod
 * happens to check in. zod 4.6 checks `max` first as well; earlier versions
 * parsed every element and cost one issue per element. The advertised JSON
 * Schema is the plain array's, `maxItems` and an object's `required`
 * included, in both input and output mode.
 */
export function boundedArray<T extends z.ZodType>(
  element: T,
  max: number,
  options: { readonly min?: number } = {}
) {
  const unbounded = z.array(element);
  const array = (
    options.min === undefined ? unbounded : unbounded.min(options.min)
  ).max(max);
  const lengthGuard = z.transform((value: z.input<typeof array>, context) => {
    if (Array.isArray(value) && value.length > max) {
      context.issues.push({
        code: 'too_big',
        origin: 'array',
        maximum: max,
        inclusive: true,
        input: value
      });
      return z.NEVER;
    }
    return value;
  });
  // zod marks a transform's input optional at runtime, which would drop the
  // key from an object's advertised `required` list. A missing value still
  // reaches the array, which refuses it, so the key stays required.
  lengthGuard._zod.optin = undefined;
  return z.pipe(lengthGuard, array);
}
