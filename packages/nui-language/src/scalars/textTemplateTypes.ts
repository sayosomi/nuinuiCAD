import type { ScalarType } from "./types";

/** The interpolation renderer accepts exactly these scalar result types.
 * Source completion and compiler validation use this same authority. */
export const TEXT_TEMPLATE_INTERPOLATION_TYPES = [{kind:"string"},{kind:"number"},{kind:"boolean"}] as const satisfies readonly ScalarType[];
