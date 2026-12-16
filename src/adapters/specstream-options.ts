import { z } from 'zod';
import { decimalUsdFromNumber } from '../core/budget.js';

/** The catalog `speed` option: SpecStream's Search API tier. */
export const SpecStreamSearchOptionsSchema = z.strictObject({
  speed: z.enum(['default', 'fast']).optional(),
});

export type SpecStreamSearchOptions = z.infer<
  typeof SpecStreamSearchOptionsSchema
>;

/** The catalog `report_depth` option: the research report's fixed-price depth. */
export const SpecStreamResearchOptionsSchema = z.strictObject({
  depth: z.enum(['quick', 'standard', 'deep']).optional(),
});

export type SpecStreamResearchOptions = z.infer<
  typeof SpecStreamResearchOptionsSchema
>;

/** A finite non-negative USD price as reported and its exact decimal. */
export function specStreamUsage(
  value: unknown,
): { costUsd: number; costUsdDecimal: string } | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0)
    return undefined;
  // The shortest round-trip decimal is the number SpecStream wrote: 0.005.
  return { costUsd: value, costUsdDecimal: decimalUsdFromNumber(value) };
}

export function safeHttpUrl(value: unknown): value is string {
  if (typeof value !== 'string' || !value) return false;
  try {
    const parsed = new URL(value);
    return (
      (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
      !parsed.username &&
      !parsed.password
    );
  } catch {
    return false;
  }
}
