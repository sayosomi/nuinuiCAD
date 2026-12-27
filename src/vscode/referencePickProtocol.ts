import type { VscodeReferencePickGraphSnapshot } from "./referencePickGraphSnapshot";
import type {
  DslReferencePickSourceAnchor,
  DslReferencePickTarget
} from "@nuinuicad/nui-language";
import {
  formatDslReferencePath,
  parseDslSourceReference,
  parseDslSourceReferenceAt,
  scanDslSource,
  type DslSourceReference
} from "@nuinuicad/nui-language";
import type { ModuleGeometryInterfaceType } from "@nuinuicad/nui-language";
import { isAuthoredDirectPointKey, referencePickReferenceKey, type CanonicalGeometrySourceReference } from "../model/moduleSemanticCandidateBoundary";
import type { ReferencePickOccurrenceSelection } from "../model/referencePickOrderedOccurrences";
import {
  isNumericComputedGeometryProperty,
  sourceNumericGeometryPropertyFromSelectors,
  sourceNumericGeometryPropertySelectors,
  type NumericComputedGeometryProperty
} from "../geometry/numericExpressions";

/**
 * Only source-position facts that are stable across Extension Host and Webview
 * compiler sessions belong in the protocol proof. Semantic source revisions,
 * statement IDs and scope IDs are deliberately local-session facts and are
 * never compared across independent compiler sessions. Graph-backed Pick
 * snapshots carry their own explicit Source/graph provenance.
 */
export type VscodeReferencePickTargetProof = {
  sourceAnchor: Pick<DslReferencePickSourceAnchor, "statementIndex" | "statementRange">;
  copySource?: true;
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: DslReferencePickTarget["role"];
  multiplicity: DslReferencePickTarget["multiplicity"];
  range: DslReferencePickTarget["range"];
  activationRange: DslReferencePickTarget["range"];
  oldText: string;
  activationOldText: string;
  numericProperty: DslReferencePickTarget["numericProperty"] | null;
  syntax?: DslReferencePickTarget["syntax"];
  selectionCount?: DslReferencePickTarget["selectionCount"];
};

export type VscodeReferencePickNumericPropertyDraft = {
  reference: CanonicalGeometrySourceReference;
  property: NumericComputedGeometryProperty;
};

export type VscodeReferencePickNumericCandidate = {
  reference: CanonicalGeometrySourceReference;
  properties: readonly NumericComputedGeometryProperty[];
};

export type VscodeReferencePickStartRequest = {
  type: "referencePickStartRequest";
  requestId: number;
  documentUri: string;
  documentVersion: number;
  /** Legacy Browse messages are recognized only to reject them. */
  mode?: "target-bound" | "browse";
  normalizedSourceOffset: number;
  targetProof: VscodeReferencePickTargetProof | null;
  initialDraftReferences?: readonly CanonicalGeometrySourceReference[];
  initialNumericPropertyDraft?: VscodeReferencePickNumericPropertyDraft;
  /** Restored after native Undo; keep Source active so immediate native Redo is available. */
  preserveSourceFocus?: true;
  graphSnapshot?: VscodeReferencePickGraphSnapshot;
};

export type VscodeReferencePickCancelRequest = {
  type: "referencePickCancelRequest";
  requestId: number;
  documentUri: string;
  documentVersion: number;
};

type VscodeReferencePickResultBase = {
  type: "referencePickResult";
  requestId: number;
  documentUri: string;
  documentVersion: number;
  targetProof: VscodeReferencePickTargetProof | null;
  snapshot?: VscodeReferencePickSnapshotProvenance;
};

export type VscodeReferencePickSnapshotProvenance = {
  sourceRevision: number;
  graphRevision?: number;
  matchesCurrentSource: boolean;
  origin: "current" | "pinned" | "temporary-extract" | "independent-prefix";
};

export type VscodeReferencePickStartedResult = VscodeReferencePickResultBase & {
  status: "started";
  sessionMode?: "target-bound" | "browse";
  candidateReferences: readonly CanonicalGeometrySourceReference[];
  /** Existing authored list members proved without a drawable identity. */
  retainedImmutableReferences?: readonly CanonicalGeometrySourceReference[];
  /** Host graph proof of closed-list occurrence editing; no generic explicit insertion. */
  orderedOccurrences?: {min:number;max?:number};
  numericCandidates?: readonly VscodeReferencePickNumericCandidate[];
  browseReferences?: readonly CanonicalGeometrySourceReference[];
  browseNumericCandidates?: readonly VscodeReferencePickNumericCandidate[];
};

export type VscodeReferencePickConfirmedResult =
  | (VscodeReferencePickResultBase & {
      status: "confirmed";
      resultKind: "geometry";
      references: readonly CanonicalGeometrySourceReference[];
      /** Present for a proved closed ordinary list. Existing row ordinals
       * are revalidated by the Host against the exact original target. */
      occurrences?: readonly ReferencePickOccurrenceSelection[];
    })
  | (VscodeReferencePickResultBase & {
      status: "confirmed";
      resultKind: "numericProperty";
      reference: CanonicalGeometrySourceReference;
      property: NumericComputedGeometryProperty;
    });

export type VscodeReferencePickTerminalResult = VscodeReferencePickResultBase & (
  | { status: "canceled"; dismissedByEscape?: true }
  | { status: "stale" | "rejected" }
);

/** Retired wire variant: accepted by the decoder solely to reject it, never to edit or copy. */
export type VscodeReferencePickExplicitResult = VscodeReferencePickResultBase & {
  status: "explicit-edit" | "copy";
  reference: CanonicalGeometrySourceReference;
  property?: NumericComputedGeometryProperty;
};

export type VscodeReferencePickResult =
  | VscodeReferencePickExplicitResult
  | VscodeReferencePickStartedResult
  | VscodeReferencePickConfirmedResult
  | VscodeReferencePickTerminalResult;

export type VscodeExtensionToReferencePickMessage =
  | VscodeReferencePickStartRequest
  | VscodeReferencePickCancelRequest;

export type VscodeReferencePickToExtensionMessage = VscodeReferencePickResult;

const sameRange = (
  left: { from: number; to: number },
  right: { from: number; to: number }
): boolean => left.from === right.from && left.to === right.to;

const sameStatementRange = (
  left: DslReferencePickSourceAnchor["statementRange"],
  right: DslReferencePickSourceAnchor["statementRange"]
): boolean =>
  left.from === right.from &&
  left.to === right.to &&
  left.startLine === right.startLine &&
  left.endLine === right.endLine;

const validRange = (
  normalizedSource: string,
  range: { from: number; to: number }
): boolean => Number.isInteger(range.from) &&
  Number.isInteger(range.to) &&
  range.from >= 0 &&
  range.to >= range.from &&
  range.to <= normalizedSource.length;

const sameNumericPropertyTarget = (
  left: DslReferencePickTarget["numericProperty"] | null | undefined,
  right: VscodeReferencePickTargetProof["numericProperty"] | null | undefined
): boolean => (left?.kind ?? null) === (right?.kind ?? null);

export const referencePickTargetProofFor = (
  normalizedSource: string,
  target: DslReferencePickTarget
): VscodeReferencePickTargetProof | null => {
  const { from, to } = target.range;
  const activationRange = target.activationRange ?? target.range;
  const numericProperty = target.numericProperty ?? null;
  if (!validRange(normalizedSource, target.range) || !validRange(normalizedSource, activationRange)) return null;
  if (
    target.role === "numericPropertyBase" && !numericProperty
  ) return null;
  return {
    sourceAnchor: {
      statementIndex: target.sourceAnchor.statementIndex,
      statementRange: { ...target.sourceAnchor.statementRange }
    },
    ...(target.copySource ? { copySource: true as const } : {}),
    expectedGeometryInterface: target.expectedGeometryInterface,
    role: target.role,
    multiplicity: target.multiplicity,
    range: { from, to },
    activationRange: { ...activationRange },
    oldText: normalizedSource.slice(from, to),
    activationOldText: normalizedSource.slice(activationRange.from, activationRange.to),
    numericProperty,
    ...(target.syntax ? { syntax: target.syntax } : {}),
    ...(target.selectionCount ? { selectionCount: { ...target.selectionCount } } : {})
  };
};

export const referencePickTargetMatchesProof = (
  normalizedSource: string,
  target: DslReferencePickTarget,
  proof: VscodeReferencePickTargetProof
): boolean => {
  const anchor = target.sourceAnchor;
  const expectedAnchor = proof.sourceAnchor;
  return (
    anchor.statementIndex === expectedAnchor.statementIndex &&
    sameStatementRange(anchor.statementRange, expectedAnchor.statementRange) &&
    target.copySource === proof.copySource &&
    target.expectedGeometryInterface === proof.expectedGeometryInterface &&
    target.role === proof.role &&
    target.multiplicity === proof.multiplicity &&
    sameRange(target.range, proof.range) &&
    sameRange(target.activationRange ?? target.range, proof.activationRange) &&
    normalizedSource.slice(target.range.from, target.range.to) === proof.oldText &&
    normalizedSource.slice(
      (target.activationRange ?? target.range).from,
      (target.activationRange ?? target.range).to
    ) === proof.activationOldText &&
    sameNumericPropertyTarget(target.numericProperty ?? null, proof.numericProperty) &&
    (target.syntax ?? "reference") === (proof.syntax ?? "reference") &&
    target.selectionCount?.min === proof.selectionCount?.min &&
    target.selectionCount?.max === proof.selectionCount?.max
  );
};

export const isValidNumericReferencePickCandidate = (
  candidate: VscodeReferencePickNumericCandidate
): boolean => isCanonicalReferencePickReference(candidate.reference) &&
  candidate.reference.pointKey === undefined &&
  candidate.properties.length > 0 &&
  new Set(candidate.properties).size === candidate.properties.length &&
  candidate.properties.every((property) => isNumericComputedGeometryProperty(property));

export const referencePickSourceForReference = (
  reference: CanonicalGeometrySourceReference
): string => `${reference.base}${reference.occurrenceIndex === undefined ? "" : `[${reference.occurrenceIndex}]`}${reference.pointKey === undefined ? "" : `.${reference.pointKey}`}`;

/** Spell an already-proven selection for both clipboard and explicit Source insertion.
 * Source delimiters do not change the canonical runtime property or selection identity. */
export const referencePickAuthoredText = (
  reference: CanonicalGeometrySourceReference,
  property?: NumericComputedGeometryProperty,
  _stagedAuthoredGeometry?: true
): string => {
  void _stagedAuthoredGeometry;
  const base = reference.authoredMember ? `${reference.authoredMember.receiver}.${reference.authoredMember.name}` : reference.base;
  const body = `${base}${reference.occurrenceIndex === undefined ? "" : `[${reference.occurrenceIndex}]`}`;
  if (reference.pointKey !== undefined) {
    if (!isAuthoredDirectPointKey(reference.pointKey)) throw new Error("Unspellable Source point selector");
    return `${body}#${reference.pointKey}`;
  }
  return property === undefined ? body : body + sourceNumericGeometryPropertySelectors(property)
    .map(selector => typeof selector === "number" ? `[${selector}]` : `#${selector}`).join("");
};

export { referencePickReferenceKey };

/** Source equality distinguishes lexical :: traversal from a public/generated dot
 * member. The separate wire key above remains the published-candidate ID. */
export const referencePickAuthoredReferenceKey = (reference: CanonicalGeometrySourceReference): string =>
  JSON.stringify([referencePickReferenceKey(reference), reference.authoredMember
    ? [reference.authoredMember.receiver, reference.authoredMember.name] : null]);

export const isCanonicalReferencePickReference = (
  reference: CanonicalGeometrySourceReference
): boolean => {
  if (typeof reference.base !== "string" || reference.base.length === 0) return false;
  if (reference.pointKey !== undefined && (typeof reference.pointKey !== "string" || !isAuthoredDirectPointKey(reference.pointKey))) {
    return false;
  }
  const parsed = parseDslSourceReference(referencePickSourceForReference(reference));
  if (parsed.kind !== "valid") return false;
  if (reference.authoredMember !== undefined) {
    const member = reference.authoredMember;
    const { segments, absolute } = parsed.reference.path;
    if (!member || segments.length < 2 || member.name !== segments.at(-1) ||
      member.receiver !== formatDslReferencePath({ absolute, segments: segments.slice(0, -1) })) return false;
  }
  return (
    formatDslReferencePath(parsed.reference.path) === reference.base &&
    (parsed.reference.occurrenceIndex ?? undefined) === (reference.occurrenceIndex === undefined ? undefined : String(reference.occurrenceIndex)) &&
    (parsed.reference.property ?? undefined) === reference.pointKey
  );
};

const referenceFromParsedSource = (
  reference: DslSourceReference
): CanonicalGeometrySourceReference => ({
  base: formatDslReferencePath(reference.path),
  ...(reference.occurrenceIndex === null ? {} : { occurrenceIndex: reference.occurrenceIndex }),
  ...(reference.property === null ? {} : { pointKey: reference.property })
});

const splitAuthoredReference = (reference: DslSourceReference) => {
  const postfix = reference.postfix ?? [];
  const member = postfix[0]?.kind === "member" ? postfix[0] : undefined;
  if (member?.optional) return null;
  const index = postfix[member ? 1 : 0];
  const occurrence = index?.kind === "index" ? index : undefined;
  const selectors = postfix.slice((member ? 1 : 0) + (occurrence ? 1 : 0));
  const receiver = formatDslReferencePath(reference.path);
  const body: CanonicalGeometrySourceReference = {
    base: member ? `${receiver}::${member.name}` : receiver,
    ...(member ? { authoredMember: { receiver, name: member.name } } : {}),
    ...(occurrence ? { occurrenceIndex: occurrence.expression } : {})
  };
  return isCanonicalReferencePickReference(body) ? { body, selectors } : null;
};

const referenceForAuthoredSeed = (reference: DslSourceReference): CanonicalGeometrySourceReference | null => {
  const split = splitAuthoredReference(reference);
  if (!split) return null;
  if (split.selectors.length === 0) return split.body;
  const endpoint = split.selectors[0];
  return split.selectors.length === 1 && endpoint?.kind === "geometry" && !endpoint.optional &&
    (endpoint.name === "start" || endpoint.name === "end" || endpoint.name === "center")
    ? { ...split.body, pointKey: endpoint.name } : null;
};

const parseOneReference = (source: string, authoredRoles?: true): CanonicalGeometrySourceReference | null => {
  if (!authoredRoles) {
    const parsed = parseDslSourceReference(source);
    return parsed.kind === "valid" ? referenceFromParsedSource(parsed.reference) : null;
  }
  const text = source.trim();
  const parsed = parseDslSourceReferenceAt(text, 0, text.length, { rolePostfix: true });
  return parsed.kind === "valid" && parsed.end === text.length ? referenceForAuthoredSeed(parsed.reference) : null;
};

type ReferenceListEntry = {
  reference: CanonicalGeometrySourceReference;
  from: number;
  to: number;
  comma: number | null;
};

const parseReferenceListEntries = (code: string, allowPartial: boolean, authoredRoles?: true): ReferenceListEntry[] | null => {
  const start = code.length - code.trimStart().length;
  const end = code.trimEnd().length;
  if (code[start] !== "[") return null;
  const closed = code[end - 1] === "]";
  if (!closed && !allowPartial) return null;
  let cursor = start + 1;
  const limit = closed ? end - 1 : end;
  const entries: ReferenceListEntry[] = [];
  const skipWhitespace = () => {
    while (cursor < limit && /\s/.test(code[cursor]!)) cursor += 1;
  };
  for (;;) {
    skipWhitespace();
    if (cursor === limit) return entries;
    const from = cursor;
    const parsed = parseDslSourceReferenceAt(code, cursor, limit, { rolePostfix: authoredRoles });
    if (parsed.kind !== "valid") return null;
    cursor = parsed.end;
    skipWhitespace();
    if (cursor === limit && !closed || cursor < limit && code[cursor] !== ",") return null;
    const reference = authoredRoles ? referenceForAuthoredSeed(parsed.reference) : referenceFromParsedSource(parsed.reference);
    if (!reference) return null;
    entries.push({
      reference,
      from,
      to: parsed.end,
      comma: cursor < limit ? cursor : null
    });
    if (cursor < limit) cursor += 1;
  }
};

/** Exact ordered source spellings from a confirmed literal list. Reuse
 * the same canonical reference parser as seeds and Source edits. */
export const referencePickLiteralListSpellings=(text:string,authoredRoles?:true):readonly string[]|null=>{
  const entries=parseReferenceListEntries(text,false,authoredRoles);
  return entries?.length?entries.map(entry=>text.slice(entry.from,entry.to)):null;
};

/** Physical token offsets for a closed ordinary ordered array. The shared
 * lexer masks comments without shifting the offsets used to preserve them. */
export const orderedReferencePickList = (proof: VscodeReferencePickTargetProof, authoredRoles?: true) => {
  const text = proof.oldText;
  if (proof.syntax === "transformationTarget" || proof.multiplicity !== "multiple" ||
      !text.startsWith("[") || !text.endsWith("]")) return null;
  const lexical = scanDslSource(text);
  if (lexical.unterminatedBlockComment) return null;
  const code = lexical.lines.map(line => line.code).join("\n");
  const entries = parseReferenceListEntries(code, false, authoredRoles);
  return entries ? { text, code, entries, hasComments: lexical.lines.some(line => line.comments.length > 0) } : null;
};

export const multilineReferencePickList=(proof:VscodeReferencePickTargetProof,authoredRoles?:true)=>
  proof.oldText.includes("\n")?orderedReferencePickList(proof,authoredRoles):null;

export const referencePickSeedReferences = (
  proof: VscodeReferencePickTargetProof | null,
  authoredRoles?: true
): readonly CanonicalGeometrySourceReference[] | null => {
  if (!proof) return null;
  const text = proof.oldText.trim();
  if (text === "") return [];
  if (text.startsWith("[") && (proof.multiplicity === "multiple" || proof.syntax === "transformationTarget")) {
    const references = proof.multiplicity === "multiple" && proof.syntax !== "transformationTarget" && text.endsWith("]")
      ? orderedReferencePickList(proof, authoredRoles)?.entries.map(entry => entry.reference) ?? null
      : parseReferenceListEntries(proof.oldText, true, authoredRoles)?.map(entry => entry.reference) ?? null;
    // Single-target authoring can also arrive from an incomplete list. Keep
    // its sole valid prefix, but never truncate an ambiguous multi-item seed.
    if (references && proof.multiplicity === "single" && references.length > 1) return null;
    return references;
  }
  const parsed = parseOneReference(proof.oldText, authoredRoles);
  if (parsed) return [parsed];
  if (proof.syntax === "transformationTarget" || text.startsWith("@") || text.startsWith("\"") || text.startsWith("'")) {
    return null;
  }
  return [];
};

/**
 * Seeds the shared numeric-property Pick draft only for a complete
 * `Geometry.property` source operand. Numeric literals and scalar variables
 * intentionally return no Canvas selection seed.
 */
export const referencePickNumericPropertyDraftFor = (
  proof: VscodeReferencePickTargetProof,
  authoredRoles?: true
): VscodeReferencePickNumericPropertyDraft | null => {
  if (proof.role !== "numericPropertyBase" || !proof.numericProperty) return null;
  if (authoredRoles) {
    const text = proof.oldText.trim();
    const parsed = parseDslSourceReferenceAt(text, 0, text.length, { rolePostfix: true });
    const split = parsed.kind === "valid" && parsed.end === text.length ? splitAuthoredReference(parsed.reference) : null;
    if (!split || split.selectors.length === 0) return null;
    const parts = split.selectors.flatMap<string | number>(part => part.kind === "geometry" && !part.optional
      ? [part.name] : part.kind === "index" && /^[1-9]\d*$/.test(part.expression) ? [Number(part.expression)] : []);
    if (parts.length !== split.selectors.length) return null;
    const property = sourceNumericGeometryPropertyFromSelectors(parts);
    return property ? { reference: split.body, property } : null;
  }
  const parsed = parseDslSourceReference(proof.oldText);
  if (
    parsed.kind !== "valid" ||
    parsed.reference.property === null ||
    !isNumericComputedGeometryProperty(parsed.reference.property)
  ) return null;
  return {
    reference: {
      base: formatDslReferencePath(parsed.reference.path),
      ...(parsed.reference.occurrenceIndex === null ? {} : { occurrenceIndex: parsed.reference.occurrenceIndex })
    },
    property: parsed.reference.property
  };
};

export const referencePickReplacementText = (
  multiplicity: DslReferencePickTarget["multiplicity"],
  references: readonly CanonicalGeometrySourceReference[],
  authoredRoles?: true
): string | null => {
  if (!references.every(isCanonicalReferencePickReference)) return null;
  if (multiplicity === "single") {
    return references.length === 1 ? referencePickAuthoredText(references[0]!, undefined, authoredRoles) : null;
  }
  return `[${references.map((reference) => referencePickAuthoredText(reference, undefined, authoredRoles)).join(", ")}]`;
};

export const sameReferencePickTargetProof = (
  left: VscodeReferencePickTargetProof | null,
  right: VscodeReferencePickTargetProof | null
): boolean =>
  (!left || !right) ? left === right :
  left.sourceAnchor.statementIndex === right.sourceAnchor.statementIndex &&
  sameStatementRange(left.sourceAnchor.statementRange, right.sourceAnchor.statementRange) &&
  left.copySource === right.copySource &&
  left.expectedGeometryInterface === right.expectedGeometryInterface &&
  left.role === right.role &&
  left.multiplicity === right.multiplicity &&
  sameRange(left.range, right.range) &&
  sameRange(left.activationRange, right.activationRange) &&
  left.oldText === right.oldText &&
  left.activationOldText === right.activationOldText &&
  sameNumericPropertyTarget(left.numericProperty, right.numericProperty) &&
  (left.syntax ?? "reference") === (right.syntax ?? "reference") &&
  left.selectionCount?.min === right.selectionCount?.min &&
  left.selectionCount?.max === right.selectionCount?.max;
