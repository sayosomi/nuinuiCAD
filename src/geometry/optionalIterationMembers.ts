import type { OptionalGeometryIterationSource } from "@nuinuicad/nui-language";

/** Keep none and unavailable distinct through frame preparation. Required
 * geometry consumers receive only the present target at binder installation. */
export const optionalIterationMemberAt = (source: OptionalGeometryIterationSource, index: number) =>
  source.members[index];
