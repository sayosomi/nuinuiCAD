import type {
  DslReferencePickMultiplicity,
  DslReferencePickRole,
  DslReferencePickNumericPropertyTarget
} from "@nuinuicad/nui-language";
import type { NumericComputedGeometryProperty } from "../geometry/numericExpressions";
import type { ModuleGeometryInterfaceType } from "@nuinuicad/nui-language";
import type { ElementId } from "../types/geometry";
import { referencePickReferenceKey as referencePickDraftKey, type CanonicalGeometrySourceReference } from "./moduleSemanticCandidateBoundary";
import {
  referencePickNumericSubgeometryKey,
  type ReferencePickNumericSubgeometry
} from "./referencePickCandidates";

import {
  moveReferencePickOccurrence, referencePickOccurrenceReferences,
  removeReferencePickOccurrence, seedReferencePickOccurrenceDraft, toggleReferencePickOccurrence,
  type ReferencePickOccurrenceRow, type ReferencePickOccurrenceDraft
} from "./referencePickOrderedOccurrences";

export type ReferencePickSessionStatus = "active" | "confirmed" | "canceled";

export type ReferencePickHover = {
  candidateElementId: ElementId;
  reference: CanonicalGeometrySourceReference;
  /** Interaction-only identity for numeric subgeometry; never enters Source. */
  numericSubgeometry?: ReferencePickNumericSubgeometry;
};

export type ReferencePickNumericPropertyDraft = {
  candidateElementId: ElementId;
  reference: CanonicalGeometrySourceReference;
  property: NumericComputedGeometryProperty;
};

export type ReferencePickNumericPropertySession = {
  target: DslReferencePickNumericPropertyTarget;
  stage: "geometrySelection" | "propertySelection" | "draft";
  selectedGeometry: ReferencePickHover | null;
  properties: readonly NumericComputedGeometryProperty[];
  draft: ReferencePickNumericPropertyDraft | null;
};

export type ReferencePickSession = {
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: DslReferencePickRole;
  multiplicity: DslReferencePickMultiplicity;
  selectionCount?: { min: number; max?: number };
  hover: ReferencePickHover | null;
  /** Row owner. draftReferences is only the compatibility/wire projection. */
  occurrenceDraft: ReferencePickOccurrenceDraft;
  readonly draftReferences: readonly CanonicalGeometrySourceReference[];
  numericProperty: ReferencePickNumericPropertySession | null;
  status: ReferencePickSessionStatus;
};

export type StartReferencePickSessionInput = {
  expectedGeometryInterface: ModuleGeometryInterfaceType;
  role: DslReferencePickRole;
  multiplicity: DslReferencePickMultiplicity;
  selectionCount?: { min: number; max?: number };
  numericProperty?: DslReferencePickNumericPropertyTarget;
  seedReferences?: readonly CanonicalGeometrySourceReference[];
  /** Enabled only for a proven ordered source list. */
  preserveSeedOccurrences?: boolean;
  seedSpellings?: readonly string[];
};

export { referencePickDraftKey };

export const referencePickHoverKey = (hover: ReferencePickHover) => JSON.stringify([
  hover.candidateElementId,
  referencePickDraftKey(hover.reference),
  hover.numericSubgeometry ? referencePickNumericSubgeometryKey(hover.numericSubgeometry) : null
]);

export const sameReferencePickHover = (
  left: ReferencePickHover | null,
  right: ReferencePickHover | null
): boolean => {
  if (!left || !right) return left === right;
  return referencePickHoverKey(left) === referencePickHoverKey(right);
};

/** Keep the serialized reference array a projection of one row owner. */
const withOccurrenceDraft = (
  session: Omit<ReferencePickSession,"occurrenceDraft"|"draftReferences">,
  occurrenceDraft: ReferencePickOccurrenceDraft
): ReferencePickSession => {
  const projected=referencePickOccurrenceReferences(occurrenceDraft);
  return { ...session, occurrenceDraft, get draftReferences() { return projected; } };
};

export const referencePickDraftRows = (session: ReferencePickSession) => session.occurrenceDraft.rows;
export const referencePickDraftProjectionIsCurrent = (session: ReferencePickSession): boolean => {
  const draft=session.occurrenceDraft;
  if(!draft||!Array.isArray(draft.rows)||!Array.isArray(session.draftReferences)||
    !Number.isSafeInteger(draft.nextNewRow)||draft.nextNewRow<0||draft.rows.length!==session.draftReferences.length)return false;
  const rowKeys=new Set<string>(),ordinals=new Set<number>();
  const originalKeys=new Set<string>(),newKeys=new Set<string>();
  return draft.rows.every((row,index)=>{
    const other=session.draftReferences[index];
    if(!row||typeof row.rowKey!=="string"||rowKeys.has(row.rowKey)||!row.reference||
      typeof row.reference.base!=="string"||!other||typeof other.base!=="string"||
      (row.authoredText!==undefined&&typeof row.authoredText!=="string"))return false;
    const key=referencePickDraftKey(row.reference);
    if(key!==referencePickDraftKey(other)||row.reference.authoredMember?.receiver!==other.authoredMember?.receiver||
      row.reference.authoredMember?.name!==other.authoredMember?.name)return false;
    rowKeys.add(row.rowKey);
    if(row.sourceOrdinal===null){
      const sequence=/^new:(0|[1-9]\d*)$/.exec(row.rowKey);
      if(!sequence||!Number.isSafeInteger(Number(sequence[1]))||Number(sequence[1])>=draft.nextNewRow||originalKeys.has(key)||newKeys.has(key))return false;
      newKeys.add(key);
      return true;
    }
    if(!Number.isSafeInteger(row.sourceOrdinal)||row.sourceOrdinal<0||row.rowKey!==`seed:${row.sourceOrdinal}`||ordinals.has(row.sourceOrdinal)||newKeys.has(key))return false;
    ordinals.add(row.sourceOrdinal);
    originalKeys.add(key);
    return true;
  });
};

export const filterReferencePickDraftRows = (
  session: ReferencePickSession,
  keep: (reference: CanonicalGeometrySourceReference, row: ReferencePickOccurrenceRow) => boolean
): ReferencePickSession => {
  const rows = session.occurrenceDraft.rows.filter(row => keep(row.reference,row));
  return rows.length === session.occurrenceDraft.rows.length
    ? session : withOccurrenceDraft(session, { ...session.occurrenceDraft, rows });
};

const rowKeyFor = (session: ReferencePickSession, key: string): string | null => {
  const rows = session.occurrenceDraft.rows;
  if (rows.some(row => row.rowKey === key)) return key;
  // Legacy unique-reference callers can be adapted without guessing a
  // duplicate row. Explicit ordered-list controls use the row key.
  const matches = rows.filter(row => referencePickDraftKey(row.reference) === key);
  return matches.length === 1 ? matches[0]!.rowKey : null;
};

export const startReferencePickSession = ({
  expectedGeometryInterface,
  role,
  multiplicity,
  selectionCount,
  numericProperty,
  seedReferences = [],
  preserveSeedOccurrences=false,
  seedSpellings
}: StartReferencePickSessionInput): ReferencePickSession => {
  return withOccurrenceDraft({
    expectedGeometryInterface,
    role,
    multiplicity,
    ...(selectionCount ? { selectionCount } : {}),
    hover: null,
    numericProperty: numericProperty
      ? {
          target: numericProperty,
          stage: "geometrySelection",
          selectedGeometry: null,
          properties: [],
          draft: null
        }
      : null,
    status: "active"
  }, seedReferencePickOccurrenceDraft(multiplicity === "single" ? seedReferences.slice(0,1) : seedReferences,
    multiplicity === "multiple" && preserveSeedOccurrences, seedSpellings));
};

export const setReferencePickHover = (
  session: ReferencePickSession,
  hover: ReferencePickHover | null
): ReferencePickSession => session.status !== "active"
  ? session
  : { ...session, hover };

const numericPropertySessionFor = (
  session: ReferencePickSession
): ReferencePickNumericPropertySession | null =>
  session.role === "numericPropertyBase" ? session.numericProperty : null;

export const selectReferencePickNumericGeometry = (
  session: ReferencePickSession,
  selection: ReferencePickHover,
  properties: readonly NumericComputedGeometryProperty[]
): ReferencePickSession => {
  const numeric = numericPropertySessionFor(session);
  if (session.status !== "active" || !numeric) return session;
  return {
    ...session,
    hover: selection,
    numericProperty: {
      ...numeric,
      stage: "propertySelection",
      selectedGeometry: selection,
      properties,
      draft: null
    }
  };
};

export const selectReferencePickNumericProperty = (
  session: ReferencePickSession,
  property: NumericComputedGeometryProperty
): ReferencePickSession => {
  const numeric = numericPropertySessionFor(session);
  if (
    session.status !== "active" ||
    !numeric ||
    numeric.stage !== "propertySelection" ||
    !numeric.selectedGeometry ||
    !numeric.properties.includes(property)
  ) return session;
  return {
    ...session,
    numericProperty: {
      ...numeric,
      stage: "draft",
      draft: {
        candidateElementId: numeric.selectedGeometry.candidateElementId,
        reference: numeric.selectedGeometry.reference,
        property
      }
    }
  };
};

export const seedReferencePickNumericPropertyDraft = (
  session: ReferencePickSession,
  selection: ReferencePickNumericPropertyDraft,
  properties: readonly NumericComputedGeometryProperty[]
): ReferencePickSession => {
  const numeric = numericPropertySessionFor(session);
  if (
    session.status !== "active" ||
    !numeric ||
    !properties.includes(selection.property)
  ) return session;
  const hover: ReferencePickHover = {
    candidateElementId: selection.candidateElementId,
    reference: selection.reference
  };
  return {
    ...session,
    hover,
    numericProperty: {
      ...numeric,
      stage: "draft",
      selectedGeometry: hover,
      properties,
      draft: selection
    }
  };
};

export const selectReferencePickDraft = (
  session: ReferencePickSession,
  selection: ReferencePickHover | null
): ReferencePickSession => {
  if (session.status !== "active") return session;
  if (session.role === "numericPropertyBase") {
    const numeric = numericPropertySessionFor(session);
    if (!selection) {
      return numeric
        ? {
            ...session,
            hover: null,
            numericProperty: {
              ...numeric,
              stage: "geometrySelection",
              selectedGeometry: null,
              properties: [],
              draft: null
            }
          }
        : session;
    }
    return selectReferencePickNumericGeometry(session, selection, []);
  }
  if (!selection) return session;
  const reference = selection.reference;
  if (session.multiplicity === "single") {
    return withOccurrenceDraft({ ...session, hover: selection },
      toggleReferencePickOccurrence({ ...session.occurrenceDraft, rows: [] }, reference));
  }
  const draft=toggleReferencePickOccurrence(session.occurrenceDraft,reference);
  return withOccurrenceDraft({ ...session, hover: selection },draft);
};

/** Move a single original or newly selected row, not a geometry identity. */
export const moveReferencePickDraft = (
  session: ReferencePickSession,
  referenceKey: string,
  toIndex: number
): ReferencePickSession => {
  if (session.status!=="active"||session.multiplicity!=="multiple")return session;
  const key=rowKeyFor(session,referenceKey);
  if(key===null)return session;
  const draft=moveReferencePickOccurrence(session.occurrenceDraft,key,toIndex);
  return draft===session.occurrenceDraft?session:withOccurrenceDraft(session,draft);
};

/** Remove a single original or newly selected row. */
export const removeReferencePickDraft = (
  session: ReferencePickSession,
  referenceKey: string
): ReferencePickSession => {
  if(session.status!=="active"||session.multiplicity!=="multiple")return session;
  const key=rowKeyFor(session,referenceKey);
  if(key===null)return session;
  const draft=removeReferencePickOccurrence(session.occurrenceDraft,key);
  return draft===session.occurrenceDraft?session:withOccurrenceDraft(session,draft);
};

export const confirmReferencePickSession = (
  session: ReferencePickSession
): ReferencePickSession => {
  if (session.status !== "active" || !referencePickDraftProjectionIsCurrent(session)) return session;
  if (session.role === "numericPropertyBase") {
    return session.numericProperty?.draft
      ? { ...session, hover: null, status: "confirmed" }
      : session;
  }
  if (session.multiplicity === "single" && session.draftReferences.length !== 1) return session;
  if (session.selectionCount && (
    session.draftReferences.length < session.selectionCount.min ||
    (session.selectionCount.max !== undefined && session.draftReferences.length > session.selectionCount.max)
  )) return session;
  return { ...session, hover: null, status: "confirmed" };
};

export const cancelReferencePickSession = (
  session: ReferencePickSession
): ReferencePickSession => session.status !== "active"
  ? session
  : { ...session, hover: null, status: "canceled" };

export const confirmedReferencePickResult = (
  session: ReferencePickSession
): readonly CanonicalGeometrySourceReference[] | null =>
  session.status === "confirmed" && session.role !== "numericPropertyBase" &&
  referencePickDraftProjectionIsCurrent(session) ? referencePickOccurrenceReferences(session.occurrenceDraft) : null;

export const confirmedReferencePickNumericResult = (
  session: ReferencePickSession
): ReferencePickNumericPropertyDraft | null =>
  session.status === "confirmed" && session.role === "numericPropertyBase"
    ? session.numericProperty?.draft ?? null
    : null;
