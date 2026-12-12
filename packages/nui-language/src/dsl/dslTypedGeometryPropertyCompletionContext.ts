// Completion-only recognition for an unfinished `Element.property` inside a
// typed scalar expression. The regular scalar tokenizer rightly reports an
// unfinished property as syntax-invalid, so this narrow pre-check runs before
// callers ask it for the normal literal/reference position.
import { expressionReferenceTokenEndingAt } from "./expressionReferenceToken";
import type { DslSpan } from "./dslTypes";
import { scalarExpressionCompletionContextAt } from "../scalars/scalarExpressionPositionClassifier";
import type { ScalarType } from "../scalars/types";

export type TypedGeometryPropertyCompletionContext = {
  from: number;
  to: number;
  tokenStart: number;
  elementToken: string;
  occurrenceIndex?: string;
  optional?: true;
  authoredGeometryMember?: string;
  authoredGeometryMemberOptional?: true;
  authoredMemberAccess?: true;
  authoredGeometrySelectors?: readonly (string | number)[];
  expectedGeometryEndpoint?: true;
  expectedGeometryEndpointStageMembers?: readonly string[];
};

export const typedGeometryPropertyCompletionContextAt = (
  text: string,
  pos: number,
  expressionSpan: DslSpan,
  expectedType: ScalarType | null,
  authoredGeometry?: true
): TypedGeometryPropertyCompletionContext | null => {
  const reference = expressionReferenceTokenEndingAt(text, pos, { boundaryStart: expressionSpan.start, authoredGeometry });
  if (!reference || reference.kind !== "elementProperty") return null;

  // The prefix before this `Element.` must be an operand position. This
  // prevents completion from masking a missing operator such as `1 AB.`.
  const prefix = scalarExpressionCompletionContextAt(text, reference.tokenStart, expressionSpan, expectedType, authoredGeometry);
  if (!prefix || prefix.kind !== "operand") return null;

  const endpointStageSeparator = prefix.expectedGeometryEndpoint ? reference.query.lastIndexOf(".") : -1;
  const endpointStageMembers = endpointStageSeparator >= 0
    ? reference.query.slice(0, endpointStageSeparator).split(".")
    : undefined;
  const endpointMemberFrom = endpointStageSeparator >= 0
    ? reference.from + endpointStageSeparator + 1
    : reference.from;

  return {
    from: endpointStageMembers ? endpointMemberFrom : reference.from,
    to: endpointStageMembers ? pos : reference.to,
    tokenStart: reference.tokenStart,
    elementToken: reference.elementToken,
    ...(reference.authoredMemberAccess ? { authoredMemberAccess: true as const } : {}),
    ...(reference.authoredGeometryMember ? { authoredGeometryMember: reference.authoredGeometryMember } : {}),
    ...(reference.authoredGeometryMemberOptional ? { authoredGeometryMemberOptional: true as const } : {}),
    ...(reference.authoredGeometrySelectors ? { authoredGeometrySelectors: reference.authoredGeometrySelectors } : {}),
    ...(reference.optional ? { optional: true as const } : {}),
    ...(reference.occurrenceIndex !== undefined ? { occurrenceIndex: reference.occurrenceIndex } : {}),
    ...(prefix.expectedGeometryEndpoint ? { expectedGeometryEndpoint: true as const } : {}),
    ...(endpointStageMembers ? { expectedGeometryEndpointStageMembers: endpointStageMembers } : {})
  };
};
