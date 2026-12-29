import { getBuiltinFunctionDefinition } from "./builtinFunctions";
import { styleReadPropertyType } from "../model/drawingModifierInspection";
// AST/diagnostic types for typed scalar expressions used by declaration
// initializers, `next` RHS values, and conditions. This module defines the
// shared shape only, with no name resolution, typecheck, || evaluation logic
// of its own.
//
// `ScalarSpan` is reused directly from literalScanner.ts rather
// than redefined here - it is already the shared span shape across the
// scalar subsystem.

import type { ScalarSpan } from "./literalScanner";

export type { ScalarSpan };

export type ScalarUnaryOperator = "!" | "-" | "+";

export type ScalarBinaryOperator =
  | "??"
  | "||"
  | "&&"
  | "=="
  | "!="
  | "<"
  | "<="
  | ">"
  | ">="
  | "+"
  | "-"
  | "*"
  | "/"
  | "%"
  | "^";

export interface ScalarNumberLiteralNode {
  readonly kind: "numberLiteral";
  readonly span: ScalarSpan;
  readonly value: number;
}

export interface ScalarStringLiteralNode {
  readonly kind: "stringLiteral";
  readonly span: ScalarSpan;
  readonly value: string;
  /** Source-only occurrence proof for a compiler-folded local nameOf. */
  readonly staticNameReference?: {
    readonly statementId: string;
    readonly nameSpan: ScalarSpan;
    readonly name: string;
  };
}

export interface ScalarBooleanLiteralNode {
  readonly kind: "booleanLiteral";
  readonly span: ScalarSpan;
  readonly value: boolean;
}

/** A first-class absence literal; its type is established by context. */
export interface ScalarNoneLiteralNode {
  readonly kind: "noneLiteral";
  readonly span: ScalarSpan;
}

/**
 * A bare choice token with no expected type available to resolve it against
 * (this parser never branches on type). The typechecker resolves this against
 * the declared/expected choice type; until then it is kept as an explicit
 * "unresolved" node rather than guessed at.
 */
export interface ScalarUnresolvedChoiceLiteralNode {
  readonly kind: "unresolvedChoiceLiteral";
  readonly span: ScalarSpan;
  readonly raw: string;
}

/**
 * A single `@qualifiedName` reference. `span` includes the leading `@`;
 * `nameSpan` covers only the qualified path, since name-span exactness
 * (including Unicode && quoted path segments) is required independently of
 * the sigil.
 */
export interface ScalarReferenceNode {
  readonly kind: "reference";
  readonly span: ScalarSpan;
  readonly nameSpan: ScalarSpan;
  readonly name: string;
  /** Source-only primary `.name`; never a lexical BindingId. Only an admitted
   * call owner enables this syntax and supplies authored-order resolution. */
  readonly localArgumentDotSpan?: ScalarSpan;
}

/** An authored access chain. Semantic analysis, not the syntax parser,
 * determines whether a member, property, or index belongs to its receiver. */
export type ScalarReferenceAccessPostfix =
  | { readonly kind: "member" | "geometry"; readonly optional: boolean; readonly name: string;
      readonly markerRange: ScalarSpan; readonly nameRange: ScalarSpan }
  | { readonly kind: "index"; readonly range: ScalarSpan; readonly index: ScalarExpressionAst };

export interface ScalarReferenceAccessNode {
  readonly kind: "referenceAccess";
  readonly span: ScalarSpan;
  readonly receiver: ScalarExpressionAst;
  readonly postfix: readonly ScalarReferenceAccessPostfix[];
}

/** Authored `.loop.<binder>` is a dedicated occurrence-member prefix. The
 * selector and any following ordinary/geometry accesses are retained as
 * source AST, never reinterpreted as a geometry property or a stage path. */
export type AuthoredLoopMemberAccess = {
  receiver: ScalarReferenceNode;
  ordinal: ScalarExpressionAst | null;
  markerSpan: ScalarSpan;
  binderName: string;
  binderSpan: ScalarSpan;
  suffix: readonly ScalarReferenceAccessPostfix[];
};
export const projectAuthoredLoopMember = (
  node: ScalarReferenceAccessNode
): AuthoredLoopMemberAccess | null => {
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  const ordinal = node.postfix[0]?.kind === "index" ? node.postfix[0] : undefined;
  const offset = ordinal ? 1 : 0;
  const marker = node.postfix[offset];
  const binder = node.postfix[offset + 1];
  if (marker?.kind !== "member" || marker.optional || marker.name !== "loop" ||
      binder?.kind !== "member" || binder.optional) return null;
  return { receiver: node.receiver, ordinal: ordinal?.index ?? null,
    markerSpan: marker.nameRange, binderName: binder.name, binderSpan: binder.nameRange,
    suffix: node.postfix.slice(offset + 2) };
};

/** Project an ordinary member after its semantic receiver has been checked.
 * The carrier is shared with existing scalar field/collection lowering. */
export const projectAuthoredOrdinaryMember = (node: ScalarReferenceAccessNode): ScalarGeometryPropertyReferenceNode | null => {
  const index = node.postfix[0]?.kind === "index" ? node.postfix[0] : undefined;
  const parts = index ? node.postfix.slice(1) : node.postfix;
  const first = parts[0];
  if (first?.kind !== "member" ||
      node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  const members: string[] = [];
  let canIndex = false;
  for (const part of parts) {
    if (part.kind === "member" && !part.optional) {
      members.push(part.name);
      canIndex = true;
    } else if (canIndex && part.kind === "index" && part.index.kind === "numberLiteral" &&
        Number.isSafeInteger(part.index.value) && part.index.value >= 0) {
      members[members.length - 1] += `[${part.index.value}]`;
      canIndex = false;
    } else return null;
  }
  return { kind: "geometryProperty", span: node.span, elementName: node.receiver.name,
    elementNameSpan: node.receiver.nameSpan, property: members.join("."),
    propertySpan: { start: first.nameRange.start, end: node.span.end },
    ...(index ? { occurrenceIndex: index.index, occurrenceIndexSpan: index.index.span, occurrenceRange: index.range } : {}) };
};

/** Project the authored construction-input shape to the existing
 * compiler slot carrier. This changes neither the receiver nor its spans;
 * the slot owner still decides whether the input exists and is accessible. */
export const projectAuthoredConstructionInput = (
  node: Extract<ScalarExpressionAst, { kind: "referenceAccess" }>
): ScalarGeometryPropertyReferenceNode | null => {
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  const index = node.postfix[0]?.kind === "index" ? node.postfix[0] : undefined;
  if (node.postfix.length !== (index ? 3 : 2)) return null;
  const input = node.postfix[index ? 1 : 0];
  const argument = node.postfix[index ? 2 : 1];
  if (input?.kind !== "geometry" || input.optional || input.name !== "input" ||
      argument?.kind !== "geometry" || argument.optional) return null;
  return {
    kind: "geometryProperty", span: node.span, elementName: node.receiver.name, elementNameSpan: node.receiver.nameSpan,
    property: `input.${argument.name}`, propertySpan: { start: input.nameRange.start, end: argument.nameRange.end },
    ...(index ? { occurrenceIndex: index.index, occurrenceIndexSpan: index.index.span, occurrenceRange: index.range } : {})
  };
};

/** Syntactic projection only: collection ownership and index typing stay
 * with the existing collection semantic resolver. */
export const projectAuthoredCollectionIndex = (node: ScalarReferenceAccessNode): ScalarCollectionIndexNode | null => {
  const [postfix] = node.postfix;
  if (node.postfix.length !== 1 || postfix?.kind !== "index" ||
      node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  return { kind: "collectionIndex", span: node.span, name: node.receiver.name,
    nameSpan: node.receiver.nameSpan, index: postfix.index };
};

/** The scalar Module-export route must prove both authored member segments
 * before the existing collection index carrier can be lowered. */
export const projectAuthoredPublicCollectionIndex = (node: ScalarReferenceAccessNode): ScalarCollectionIndexNode | null => {
  const [first, second] = node.postfix;
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  if (node.postfix.length !== 2 || first?.kind !== "member" || first.optional || second?.kind !== "index") return null;
  return {
    kind: "collectionIndex", span: node.span, name: `${node.receiver.name}.${first.name}`,
    nameSpan: { start: node.receiver.nameSpan.start, end: first.nameRange.end }, index: second.index,
    authoredMember: { receiver: { name: node.receiver.name, nameSpan: node.receiver.nameSpan },
      member: { name: first.name, nameRange: first.nameRange } }
  };
};

/** Receiver/field projection only; the caller owns the actual public
 * collection and nominal field proof. Keep the dynamic index and its span. */
export const projectAuthoredPublicRecordCollectionField = (node: ScalarReferenceAccessNode) => {
  const [member, index, field] = node.postfix;
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan ||
      member?.kind !== "member" || member.optional || index?.kind !== "index" ||
      field?.kind !== "member" || field.optional) return null;
  const ordinary = projectAuthoredOrdinaryMember({ ...node, postfix: node.postfix.slice(2) });
  return ordinary && {
    member,
    field: { ...ordinary, elementName: `${node.receiver.name}.${member.name}`,
      elementNameSpan: { start: node.receiver.nameSpan.start, end: member.nameRange.end },
      occurrenceIndex: index.index, occurrenceIndexSpan: index.index.span, occurrenceRange: index.range }
  };
};

/** Preserve the two indices and their owning field independently. The
 * existing record-field resolver still proves the collection and nominal slot. */
export const projectAuthoredRecordFieldCollectionIndex = (
  node: ScalarReferenceAccessNode
): ScalarRecordFieldCollectionIndexNode | null => {
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  // A public collection receiver has a member followed by an outer
  // index and another nominal field/index pair. Ordinary singleton-record
  // member paths retain the receiver rather than consuming their first field.
  const leading = node.postfix[0];
  const member = leading?.kind === "member" && !leading.optional &&
    node.postfix[1]?.kind === "index" && node.postfix.length >= 4 ? leading : undefined;
  const selectors = member ? node.postfix.slice(1) : node.postfix;
  const outer = selectors[0]?.kind === "index" ? selectors[0] : undefined;
  const inner = selectors.at(-1);
  const fields = selectors.slice(outer ? 1 : 0, -1);
  // Constant single-field ordinals have a canonical nominal-field route.
  if (inner?.kind !== "index" || fields.length === 0 ||
      (!outer && inner.index.kind === "numberLiteral") ||
      !fields.every((part): part is Exclude<ScalarReferenceAccessPostfix, { kind: "index" }> =>
        part.kind === "member" && !part.optional)) return null;
  const start = fields[0]!.nameRange.start;
  const end = fields.at(-1)!.nameRange.end;
  return { kind: "recordFieldCollectionIndex", span: node.span, index: inner.index, indexRange: inner.range,
    receiver: { kind: "geometryProperty", span: { start: node.span.start, end },
      elementName: member ? `${node.receiver.name}.${member.name}` : node.receiver.name,
      elementNameSpan: member ? { start: node.receiver.nameSpan.start, end: member.nameRange.end } : node.receiver.nameSpan,
      ...(member ? { authoredCollectionMember: { receiver: { name: node.receiver.name, nameSpan: node.receiver.nameSpan }, member: { name: member.name, nameRange: member.nameRange } } } : {}),
      property: fields.map(field => field.name).join("."), propertySpan: { start, end },
      ...(outer ? { occurrenceIndex: outer.index, occurrenceIndexSpan: outer.index.span, occurrenceRange: outer.range } : {}) } };
};

/** Syntactic projection only; callers must prove the indexed geometry receiver. */
export const projectAuthoredIndexedGeometryProperty = (node: ScalarReferenceAccessNode): ScalarGeometryPropertyReferenceNode | null => {
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  const leading = node.postfix[0];
  const member = leading?.kind === "member" && !leading.optional ? leading : undefined;
  const selectors = member ? node.postfix.slice(1) : node.postfix;
  const [index, property, axis] = selectors;
  if (index?.kind !== "index" || property?.kind !== "geometry" || property.optional) return null;
  const endpoint = selectors.length === 3 && axis?.kind === "geometry" && !axis.optional &&
    (property.name === "start" || property.name === "end") && (axis.name === "x" || axis.name === "y");
  const styleRead = selectors.length === 3 && property.name === "style" && axis?.kind === "geometry" &&
    !axis.optional && styleReadPropertyType(`style.${axis.name}`) !== null;
  if (selectors.length !== 2 && !endpoint && !styleRead) return null;
  const { name, nameSpan } = node.receiver;
  return {
    kind: "geometryProperty", span: node.span, elementName: member ? `${name}.${member.name}` : name,
    elementNameSpan: member ? { start: nameSpan.start, end: member.nameRange.end } : nameSpan,
    property: endpoint || styleRead ? `${property.name}.${axis.name}` : property.name,
    propertySpan: { start: property.nameRange.start, end: endpoint || styleRead ? axis.nameRange.end : property.nameRange.end },
    authoredIndexed: true, occurrenceIndex: index.index, occurrenceIndexSpan: index.index.span, occurrenceRange: index.range,
    ...(member ? { authoredCollectionMember: { receiver: { name, nameSpan }, member: { name: member.name, nameRange: member.nameRange } } } : {})
  };
};

export const matchesAuthoredIndexedGeometryProperty = (
  authored: ScalarGeometryPropertyReferenceNode, resolved: { property: string; pointKey?: string }
): boolean => authored.property === (resolved.pointKey ? `${resolved.pointKey}.${resolved.property}` : resolved.property);

/** Project the syntax of a built-in endpoint operand without deciding its owner.
 * Endpoint metadata still comes from the shared argument semantic resolver. */
export const projectAuthoredBuiltinEndpoint = (
  node: ScalarReferenceAccessNode, allowCenter = false
): ScalarGeometryPropertyReferenceNode | null => {
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan) return null;
  const last = node.postfix.at(-1);
  if (last?.kind === "geometry" && !last.optional && (last.name === "start" || last.name === "end" || allowCenter && last.name === "center")) {
    const prefix = node.postfix.slice(0, -1);
    const end = prefix.at(-1);
    if (end?.kind === "member" && !end.optional) {
      const source = { ...node, span: { start: node.span.start, end: end.nameRange.end }, postfix: prefix };
      const ordinary = projectAuthoredOrdinaryMember(source);
      const selected = ordinary?.occurrenceIndex ? ordinary : projectAuthoredPublicRecordCollectionField(source)?.field;
      if (selected?.occurrenceIndex) return { ...selected, span: node.span,
        property: `${selected.property}.${last.name}`, propertySpan: { start: selected.propertySpan.start, end: last.nameRange.end },
        endpointReceiverSpan: { start: node.span.start, end: last.markerRange.start } };
    }
  }
  const member = node.postfix[0]?.kind === "member" && !node.postfix[0].optional ? node.postfix[0] : null;
  const indexPart = node.postfix[member ? 1 : 0];
  const indexed = indexPart?.kind === "index" ? indexPart : null;
  const endpointIndex = Number(Boolean(member)) + Number(Boolean(indexed));
  const endpoint = node.postfix[endpointIndex];
  if (node.postfix.length !== endpointIndex + 1 || endpoint?.kind !== "geometry" || endpoint.optional ||
      (endpoint.name !== "start" && endpoint.name !== "end" && !(allowCenter && !indexed && endpoint.name === "center"))) return null;
  return {
    kind: "geometryProperty", span: node.span,
    elementName: member ? `${node.receiver.name}.${member.name}` : node.receiver.name,
    elementNameSpan: member ? { start: node.receiver.nameSpan.start, end: member.nameRange.end } : node.receiver.nameSpan,
    property: endpoint.name, propertySpan: endpoint.nameRange,
    endpointReceiverSpan: { start: node.span.start, end: endpoint.markerRange.start },
    ...(indexed ? { occurrenceIndex: indexed.index, occurrenceIndexSpan: indexed.index.span, occurrenceRange: indexed.range } : {})
  };
};

/** A geometry-typed builtin argument can carry a direct member name. The
 * receiver and export still have to be proven by geometry argument resolution. */
export const projectAuthoredBuiltinGeometryMember = (node: ScalarReferenceAccessNode): ScalarReferenceNode | ScalarGeometryPropertyReferenceNode | null => {
  const ordinary = projectAuthoredOrdinaryMember(node);
  const selected = ordinary?.occurrenceIndex ? ordinary : projectAuthoredPublicRecordCollectionField(node)?.field;
  if (selected?.occurrenceIndex) return selected;
  const member = node.postfix[0];
  if (node.receiver.kind !== "reference" || node.receiver.localArgumentDotSpan ||
      node.postfix.length !== 1 || member?.kind !== "member" || member.optional) return null;
  return { kind: "reference", name: `${node.receiver.name}.${member.name}`,
    nameSpan: { start: node.receiver.nameSpan.start, end: member.nameRange.end }, span: node.span };
};

/** A first-class zero-based lookup into a declared one-dimensional collection. */
export interface ScalarCollectionIndexNode {
  readonly kind: "collectionIndex";
  readonly span: ScalarSpan;
  readonly nameSpan: ScalarSpan;
  readonly name: string;
  readonly authoredMember?: {
    readonly receiver: { readonly name: string; readonly nameSpan: ScalarSpan };
    readonly member: { readonly name: string; readonly nameRange: ScalarSpan };
  };
  readonly index: ScalarExpressionAst;
}

/** A nui 1 `@Element.property` reference.  Resolution to a stable element
 * identity happens with the compiled document, not in the syntax parser. */
/** Shared syntactic role projection; a loop-shaped access must first be
 * offered to the lexical occurrence owner before choosing a nominal field. */
export const projectAuthoredBuiltinOperand = (
  expression: ScalarReferenceAccessNode,
  expected: import("./builtinFunctions").BuiltinParameterType | undefined
): ScalarExpressionAst | null => {
  const isEndpoint = typeof expected === "object" && expected?.kind === "geometryEndpoint";
  const projected = isEndpoint || expected === "point" ? projectAuthoredBuiltinEndpoint(expression, expected === "point") : null;
  const indexed = expected === "point" || expected === "line" || expected === "path"
    ? projectAuthoredCollectionIndex(expression) : null;
  const member = expected === "point" || expected === "line" || expected === "path"
    ? projectAuthoredBuiltinGeometryMember(expression) : null;
  return projected ?? indexed ?? member;
};

export interface ScalarGeometryPropertyReferenceNode {
  readonly authoredStyle?: true;
  readonly kind: "geometryProperty";
  readonly authoredIndexed?: true;
  readonly authoredCollectionMember?: ScalarCollectionIndexNode["authoredMember"];
  readonly span: ScalarSpan;
  readonly elementNameSpan: ScalarSpan;
  readonly propertySpan: ScalarSpan;
  readonly elementName: string;
  readonly property: string;
  /** Present for `@Name[index].property`; the index remains an ordinary
   * scalar expression and is typechecked by the shared expression path. */
  readonly occurrenceIndex?: ScalarExpressionAst;
  readonly occurrenceIndexSpan?: ScalarSpan;
  readonly occurrenceRange?: ScalarSpan;
  /** For a measurement endpoint, the path-producing operand excludes the
   * terminal #start/#end. The full span still owns the measurement slot. */
  readonly endpointReceiverSpan?: ScalarSpan;
}

/** A second collection index applied to a field on an indexed nominal record.
 * The parser keeps the record occurrence access intact; semantic lowering
 * resolves the field identity and turns this into the existing collection
 * index representation. */
export interface ScalarRecordFieldCollectionIndexNode {
  readonly kind: "recordFieldCollectionIndex";
  readonly span: ScalarSpan;
  readonly receiver: ScalarGeometryPropertyReferenceNode;
  readonly index: ScalarExpressionAst;
  /** Bracket range, including both `[` and `]`. */
  readonly indexRange: ScalarSpan;
}

/** A first-class optional member/property access (`receiver?.member`). */
export interface ScalarOptionalMemberExpressionNode {
  readonly kind: "optionalMember";
  readonly span: ScalarSpan;
  readonly receiver: ScalarExpressionAst;
  readonly operatorSpan: ScalarSpan;
  readonly memberSpan: ScalarSpan;
  readonly member: string;
}

/** Project a guarded scalar read to its existing runtime carrier. Endpoint
 * axes are one read of the selected point on the original, guarded geometry;
 * both authored guards are required. The source AST retains both ranges. */
export const projectAuthoredGuardedScalarAccess = (
  node: ScalarReferenceAccessNode
): { access: ScalarOptionalMemberExpressionNode; role: "member" | "geometry";
  endpoint?: { name: "start" | "end"; axis: "x" | "y" };
  recordGeometry?: { field: string; fieldSpan: ScalarSpan; property: string };
  requiredMemberTail?: readonly string[] } | null => {
  const [first, second] = node.postfix;
  if (node.postfix.length === 2 && first?.kind === "member" && !first.optional &&
      second?.kind === "geometry" && second.optional && node.receiver.kind === "reference" &&
      !node.receiver.localArgumentDotSpan) {
    return { role: second.kind, access: {
      kind: "optionalMember", span: node.span,
      receiver: {
        kind: "geometryProperty", span: { start: node.receiver.span.start, end: first.nameRange.end },
        elementName: node.receiver.name, elementNameSpan: node.receiver.nameSpan,
        property: first.name, propertySpan: first.nameRange
      },
      operatorSpan: second.markerRange, memberSpan: second.nameRange, member: second.name
    } };
  }
  // A Record access has an ordinary prefix followed by guarded members.
  // The first guard checks the selected prefix's type; every subsequent
  // member consumes the optional lift of its predecessor. Do not fold an
  // ordinary dot into that guarded suffix.
  const firstGuardIndex = node.postfix.findIndex(part => part.kind !== "index" && part.optional);
  const prefix = node.postfix.slice(0, firstGuardIndex);
  const guarded = node.postfix.slice(firstGuardIndex);
  const firstGuard = guarded[0];
  const lastGuard = guarded.at(-1);
  if (firstGuardIndex >= 0 && firstGuard?.kind === "member" && lastGuard?.kind === "member" &&
      guarded.every((part): part is Exclude<ScalarReferenceAccessPostfix, { kind: "index" }> =>
        part.kind === "member" && part.optional)) {
    if (!prefix.length) {
      let receiver = node.receiver;
      while (receiver.kind === "group") receiver = receiver.expression;
      return { role: "member", access: {
        kind: "optionalMember", span: node.span,
        receiver: receiver === node.receiver ? receiver : { ...receiver, span: node.receiver.span },
        operatorSpan: firstGuard.markerRange,
        memberSpan: { start: firstGuard.nameRange.start, end: lastGuard.nameRange.end },
        member: guarded.map(part => part.name).join(".")
      } };
    }
    const last = prefix.at(-1)!;
    const end = last.kind === "index" ? last.range.end : last.nameRange.end;
    const prefixNode = { ...node, span: { start: node.span.start, end }, postfix: prefix };
    // Keep a candidate instance-public first member separate from the
    // required field tail. Only semantic resolution can prove that owner.
    if (prefix.length >= 2 && first?.kind === "member" &&
        prefix.every((part): part is Exclude<ScalarReferenceAccessPostfix, { kind: "index" }> =>
          part.kind === "member" && !part.optional) &&
        node.receiver.kind === "reference" && !node.receiver.localArgumentDotSpan) {
      return { role: "member", requiredMemberTail: prefix.slice(1).map(part => part.name), access: {
        kind: "optionalMember", span: node.span,
        receiver: {
          kind: "geometryProperty", span: prefixNode.span,
          elementName: node.receiver.name, elementNameSpan: node.receiver.nameSpan,
          property: first.name, propertySpan: first.nameRange
        },
        operatorSpan: firstGuard.markerRange,
        memberSpan: { start: firstGuard.nameRange.start, end: lastGuard.nameRange.end },
        member: guarded.map(part => part.name).join(".")
      } };
    }
    const receiver = projectAuthoredOrdinaryMember(prefixNode) ?? projectAuthoredCollectionIndex(prefixNode);
    if (receiver) return { role: "member", access: {
      kind: "optionalMember", span: node.span, receiver,
      operatorSpan: firstGuard.markerRange,
      memberSpan: { start: firstGuard.nameRange.start, end: lastGuard.nameRange.end },
      member: guarded.map(part => part.name).join(".")
    } };
  }
  if (!first || first.kind === "index" || !first.optional) return null;
  // Grouping does not pick a different optional receiver. Keep the original
  // authored receiver extent while leaving the canonical name/selector spans intact.
  let receiver = node.receiver;
  while (receiver.kind === "group") receiver = receiver.expression;
  const access: ScalarOptionalMemberExpressionNode = {
    kind: "optionalMember", span: node.span,
    receiver: receiver === node.receiver ? receiver : { ...receiver, span: node.receiver.span },
    operatorSpan: first.markerRange, memberSpan: first.nameRange, member: first.name
  };
  if (node.postfix.length === 1) return { access, role: first.kind };
  if (node.postfix.length === 2 && first.kind === "geometry" && (first.name === "start" || first.name === "end") &&
      second?.kind === "geometry" && second.optional && (second.name === "x" || second.name === "y")) {
    return {
      access: { ...access, memberSpan: { start: first.nameRange.start, end: second.nameRange.end }, member: `${first.name}.${second.name}` },
      role: "geometry", endpoint: { name: first.name, axis: second.name }
    };
  }
  if (node.postfix.length === 2 && first.kind === "member" && second?.kind === "geometry" && second.optional) {
    return {
      access: { ...access, memberSpan: { start: first.nameRange.start, end: second.nameRange.end }, member: `${first.name}.${second.name}` },
      role: "geometry", recordGeometry: { field: first.name, fieldSpan: first.nameRange, property: second.name }
    };
  }
  return null;
};

export interface ScalarUnaryExpressionNode {
  readonly kind: "unary";
  readonly span: ScalarSpan;
  readonly operator: ScalarUnaryOperator;
  readonly operand: ScalarExpressionAst;
}

export interface ScalarBinaryExpressionNode {
  readonly kind: "binary";
  readonly span: ScalarSpan;
  readonly operator: ScalarBinaryOperator;
  readonly left: ScalarExpressionAst;
  readonly right: ScalarExpressionAst;
}

/** `span` includes both parenthesis characters. */
export interface ScalarGroupExpressionNode {
  readonly kind: "group";
  readonly span: ScalarSpan;
  readonly expression: ScalarExpressionAst;
}

export type ScalarCallArgumentNode =
  | {
      readonly kind: "positional";
      readonly span: ScalarSpan;
      readonly expression: ScalarExpressionAst;
    }
  | {
      readonly kind: "named";
      readonly span: ScalarSpan;
      readonly nameSpan: ScalarSpan;
      readonly name: string;
      readonly expression: ScalarExpressionAst;
    };

/** A named function call. Semantic function resolution is a later phase. */
export interface ScalarCallExpressionNode {
  readonly kind: "call";
  /** Span from the function name through the closing parenthesis. */
  readonly span: ScalarSpan;
  /** Span covering only the bare function name. */
  readonly nameSpan: ScalarSpan;
  readonly name: string;
  readonly args: readonly ScalarCallArgumentNode[];
}

/** A value-producing scalar `if (condition) { then } else { otherwise }`.
 * `elseBranch === null` is the authored omitted-else form; semantic checking
 * may legalize it only in an optional result context. */
export interface ScalarValueIfExpressionNode {
  readonly kind: "valueIf";
  readonly span: ScalarSpan;
  readonly condition: ScalarExpressionAst;
  readonly thenBranch: ScalarExpressionAst;
  readonly elseBranch: ScalarExpressionAst | null;
}

export interface ScalarValueMatchArmNode {
  readonly label: string;
  readonly labelSpan: ScalarSpan;
  readonly choiceMarker?: true;
  /** Present only for the optional `some <binder> =>` arm form. */
  readonly binder?: string;
  readonly binderSpan?: ScalarSpan;
  readonly expression: ScalarExpressionAst;
}

/** A value-producing exhaustive choice match. */
export interface ScalarValueMatchExpressionNode {
  readonly kind: "valueMatch";
  readonly span: ScalarSpan;
  readonly scrutinee: ScalarExpressionAst;
  readonly arms: readonly ScalarValueMatchArmNode[];
}

/** Parsed only in a geometry-value context: not a general tuple or scalar operator. */
export interface PointOffsetExpressionNode {
  readonly kind: "pointOffset";
  readonly span: ScalarSpan;
  readonly operator: "+" | "-";
  readonly from: ScalarExpressionAst;
  readonly dx: ScalarExpressionAst;
  readonly dy: ScalarExpressionAst;
}

export type ScalarExpressionAst =
  | ScalarNumberLiteralNode
  | ScalarStringLiteralNode
  | ScalarBooleanLiteralNode
  | ScalarNoneLiteralNode
  | ScalarUnresolvedChoiceLiteralNode
  | ScalarReferenceNode
  | ScalarReferenceAccessNode
  | ScalarCollectionIndexNode
  | ScalarGeometryPropertyReferenceNode
  | ScalarRecordFieldCollectionIndexNode
  | ScalarOptionalMemberExpressionNode
  | ScalarUnaryExpressionNode
  | ScalarBinaryExpressionNode
  | PointOffsetExpressionNode
  | ScalarGroupExpressionNode
  | ScalarCallExpressionNode
  | ScalarValueIfExpressionNode
  | ScalarValueMatchExpressionNode;

/** All immediate expression operands, including authored postfix selectors.
 * This is syntactic traversal only; callers still own lexical scope,
 * projection and lazy/control-flow rules. */
export const scalarExpressionChildren = (node: ScalarExpressionAst): readonly ScalarExpressionAst[] => {
  switch (node.kind) {
    case "referenceAccess": return [node.receiver, ...node.postfix.flatMap(part => part.kind === "index" ? [part.index] : [])];
    case "geometryProperty": return node.occurrenceIndex ? [node.occurrenceIndex] : [];
    case "collectionIndex": return [node.index];
    case "recordFieldCollectionIndex": return [...(node.receiver.occurrenceIndex ? [node.receiver.occurrenceIndex] : []), node.index];
    case "optionalMember": return [node.receiver];
    case "unary": return [node.operand];
    case "binary": return [node.left, node.right];
    case "pointOffset": return [node.from, node.dx, node.dy];
    case "group": return [node.expression];
    case "call": return node.args.map(argument => argument.expression);
    case "valueIf": return [node.condition, node.thenBranch, ...(node.elseBranch ? [node.elseBranch] : [])];
    case "valueMatch": return [node.scrutinee, ...node.arms.map(arm => arm.expression)];
    case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "noneLiteral":
    case "unresolvedChoiceLiteral": case "reference": return [];
  }
};

/** Complete deferred builtin operand roles after the canonical lexical
 * occurrence proof. The ordinary Record route retains its original role
 * whenever no generated binder owns that source access. */
export const projectDeferredBuiltinLoopOperands = (
  ast: ScalarExpressionAst,
  loopMembers: ReadonlyMap<number,unknown>
): ScalarExpressionAst => {
  let changed=false;
  const visit=(node:ScalarExpressionAst):ScalarExpressionAst=>{
    switch(node.kind){
      case "referenceAccess":return {...node,receiver:visit(node.receiver),postfix:node.postfix.map(part=>part.kind==="index"?{...part,index:visit(part.index)}:part)};
      case "geometryProperty":return node.occurrenceIndex?{...node,occurrenceIndex:visit(node.occurrenceIndex)}:node;
      case "collectionIndex":return {...node,index:visit(node.index)};
      case "recordFieldCollectionIndex":return {...node,receiver:node.receiver.occurrenceIndex?{...node.receiver,occurrenceIndex:visit(node.receiver.occurrenceIndex)}:node.receiver,index:visit(node.index)};
      case "optionalMember":return {...node,receiver:visit(node.receiver)};
      case "unary":return {...node,operand:visit(node.operand)};
      case "binary":return {...node,left:visit(node.left),right:visit(node.right)};
      case "pointOffset":return {...node,from:visit(node.from),dx:visit(node.dx),dy:visit(node.dy)};
      case "group":return {...node,expression:visit(node.expression)};
      case "valueIf":return {...node,condition:visit(node.condition),thenBranch:visit(node.thenBranch),elseBranch:node.elseBranch?visit(node.elseBranch):null};
      case "valueMatch":return {...node,scrutinee:visit(node.scrutinee),arms:node.arms.map(arm=>({...arm,expression:visit(arm.expression)}))};
      case "call":{
        const signature=getBuiltinFunctionDefinition(node.name)?.signatures.find(candidate=>candidate.callingStyle==="named"?
          node.args.every(arg=>arg.kind==="named"):candidate.parameters.length===node.args.length&&node.args.every(arg=>arg.kind==="positional"));
        return {...node,args:node.args.map((arg,index)=>{
          let expression=arg.expression;
          if(expression.kind==="referenceAccess"&&projectAuthoredLoopMember(expression)&&!loopMembers.has(expression.span.start)){
            const expected=signature?.callingStyle==="named"&&arg.kind==="named"?
              signature.parameters.find(parameter=>parameter.name===arg.name)?.type:signature?.parameters[index]?.type;
            const projected=projectAuthoredBuiltinOperand(expression,expected);
            if(projected){expression=projected;changed=true;}
          }
          return {...arg,expression:visit(expression)};
        })};
      }
      default:return node;
    }
  };
  const projected=visit(ast);
  return changed?projected:ast;
};

export type ScalarExpressionIssueCode =
  | "reserved-module-identifier"
  | "unexpected-token"
  | "invalid-number-literal-options"
  | "local-argument-nested-call"
  | "missing-operand"
  | "unterminated-group"
  | "unterminated-index"
  | "empty-index"
  | "trailing-token"
  | "expression-depth-exceeded"
  | "chained-comparison-not-supported"
  | "unterminated-string"
  | "physical-newline-in-string"
  | "invalid-string-escape"
  | "geometry-property-in-typed-expression"
  | "value-if-missing-else"
  | "value-if-malformed-condition"
  | "value-if-malformed-branch"
  | "value-match-malformed"
  | "value-match-missing-scrutinee"
  | "value-match-malformed-arm"
  | "value-match-missing-arrow"
  | "value-match-missing-closing-brace";

export interface ScalarExpressionDiagnostic {
  readonly message: string;
  readonly span: ScalarSpan;
  readonly code: ScalarExpressionIssueCode;
}

/**
 * Strictly exclusive success/failure contract:
 * - success: `ast` is non-null, `diagnostics` is empty.
 * - failure: `ast` is `null`, `diagnostics` has exactly one entry.
 *
 * There is no partial/leading-AST-plus-diagnostic case. Partial ASTs &&
 * error recovery are out of scope for this parser; a future task can design
 * that explicitly if it turns out to be needed (e.g. for editor tooling).
 */
export interface ScalarExpressionParseResult {
  readonly ast: ScalarExpressionAst | null;
  readonly diagnostics: readonly ScalarExpressionDiagnostic[];
}
