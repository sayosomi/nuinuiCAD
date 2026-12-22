import { parseDslSourceReference } from "./dslReferenceTokens";
import { scanUnassignedScalarGeometryCall } from "./dslScalarGeometryUnassignedCall";
import { authoredNumericLiteralParts } from "./dslNumericLiteralMetadata";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import { createCadElement } from "../model/elementFactory";
import { dslValueTypeForParameterDefinition, findParameterDefinition } from "../parameters/parameterDefinitions";
import { constructionFor, isGeometryDeclarationCategory } from "./dslConstructions";
import { MISSING_ATTRIBUTE_VALUE_CODE } from "./dslArgScanner";
import { transformCopyDeclarationArguments } from "./dslExtractParser";
import { parseBezierKnots } from "./dslBezierKnots";
import { splitDslTopLevelSpans } from "./dslParameterSpanScanner";
import type { DslPhysicalSpan } from "./logicalStatementSourceMap";
import type { DslAttribute, DslDiagnostic, DslSpan, DslStatement, DslStructuredReferenceMarker, ParseDslResult } from "./dslTypes";

export const UNASSIGNED_GEOMETRY_REFERENCE_TOKEN = "<?>";

// A private label has separate typed slots for its placement and measurement.
export const isPrivateTextLabel = (statement: Extract<DslStatement, { kind: "element" }>) =>
  !statement.exported && !statement.extractPart && statement.category === "text" &&
  statement.construction === "label" && statement.type === "text";

const isTextAnchor = (statement: Extract<DslStatement, { kind: "element" }>, key: string) =>
  isPrivateTextLabel(statement) && key === "anchor";

const ordinaryArgument = (statement: Extract<DslStatement, { kind: "element" }>, key: string) =>
  !statement.extractPart && statement.type &&
    (isGeometryDeclarationCategory(statement.category) || isTextAnchor(statement, key))
    ? constructionFor(statement.category, statement.construction)?.args.find(candidate =>
        candidate.arg === key && !candidate.positional) : undefined;

export const unassignedReferenceForOrdinaryArgument = (
  statement: Extract<DslStatement, { kind: "element" }>,
  attribute: DslAttribute
): DslAttribute["unassignedReference"] => {
  if (attribute.value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN || !statement.type) return undefined;
  const argument = ordinaryArgument(statement, attribute.key);
  if (!argument || argument.special) return undefined;
  const template = createCadElement(statement.type, [], { createId: () => "unassigned-reference-parameter-schema" });
  const parameter = findParameterDefinition(template, argument.parameterKey ?? argument.arg);
  if (parameter?.kind !== "reference" && parameter?.kind !== "lineReference" &&
      parameter?.kind !== "lineEndpointReference") return undefined;
  const parameterType = dslValueTypeForParameterDefinition(parameter);
  const valueType = isTextAnchor(statement, attribute.key) && parameter.kind === "reference" &&
    parameterType?.kind === "optional" && parameterType.valueType.kind === "point"
    ? parameterType.valueType : parameterType;
  if (valueType?.kind !== "point" && valueType?.kind !== "line" && valueType?.kind !== "path") return undefined;
  return {
    kind: "unassignedReference",
    geometryInterface: valueType.kind,
    role: parameter.kind === "lineEndpointReference" ? "endpoint" : "geometry"
  };
};

type StructuredEntry = { entry: DslSpan; point: DslSpan; field?: "point" };

const structuredOperand = (statement: Extract<DslStatement, { kind: "element" }>, attr: DslAttribute) => {
  if (!statement.type || attr.value[0] !== "[" || attr.value.at(-1) !== "]") return null;
  const argument = ordinaryArgument(statement, attr.key);
  if (!argument) return null;
  if (statement.type === "bezierCurve" && argument.special === "intermediates") {
    const parsed = parseBezierKnots(attr.value, { start: 0, end: attr.value.length });
    if (parsed.diagnostics.length) return null;
    const entries: StructuredEntry[] = [];
    for (const knot of parsed.knots) {
      const point = knot.args.find(arg => arg.key === "point");
      if (!point) return null;
      entries.push({ entry: knot.span, point: point.valueSpan, field: "point" });
    }
    return { geometryInterface: "point" as const, entries };
  }
  if (argument.special && argument.special !== "points") return null;
  const template = createCadElement(statement.type, [], { createId: () => "unassigned-reference-parameter-schema" });
  const parameter = findParameterDefinition(template, argument.parameterKey ?? argument.arg);
  if (parameter?.kind !== "pointReferenceList" && parameter?.kind !== "lineReferenceList") return null;
  const valueType = dslValueTypeForParameterDefinition(parameter);
  if (valueType?.kind !== "array" ||
      (valueType.elementType.kind !== "point" && valueType.elementType.kind !== "path" && valueType.elementType.kind !== "line")) return null;
  const entries: StructuredEntry[] = [];
  const spans = splitDslTopLevelSpans(attr.value, { start: 1, end: attr.value.length - 1 }, ",");
  for (const [index, entry] of spans.entries()) {
    if (entry.start === entry.end) {
      if (index === spans.length - 1) continue;
      return null;
    }
    entries.push({ entry, point: entry });
  }
  return { geometryInterface: valueType.elementType.kind, entries };
};

/** Whole-axis typed marker. The other axis is an ordinary finite literal.
 * The retained operand's authored identity is proved later in the saved graph. */
export const coordinateDraftMarkerFor = (
  statement: Extract<DslStatement, { kind: "element" }>, attr: DslAttribute,
  owner: "file" | "example", project: (span: DslSpan) => DslPhysicalSpan | null
): DslStructuredReferenceMarker | undefined => {
  const axis = attr.key;
  if (axis !== "x" && axis !== "y") return;
  const opposite = axis === "x" ? "y" : "x";
  const coordinateReceiverProperty = owner === "example"
    ? attr.value === `${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#x` ? "x" :
      attr.value === `${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#y` ? "y" : undefined
    : undefined;
  if (!statement.nameSpan || statement.exported || statement.extractPart || !statement.type ||
      statement.category !== "point" || statement.construction !== "coordinate" ||
      statement.attrs.filter(argument => argument.key === axis).length !== 1 ||
      statement.attrs.some(argument => argument !== attr && argument.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN))) return;
  const fixed = statement.attrs.filter(argument => argument.key === opposite);
  const literal = fixed.length === 1 ? authoredNumericLiteralParts(fixed[0]!.value) : null;
  if (!literal || !Number.isFinite(Number(literal.raw))) return;
  const distance = /^distance\s*\(/u.test(attr.value);
  const operands = distance ? scanUnassignedScalarGeometryCall(attr.value, "distance") :
    owner === "example" && !coordinateReceiverProperty && /^angle\s*\(/u.test(attr.value)
      ? scanUnassignedScalarGeometryCall(attr.value) : null;
  const holes = operands?.filter(operand => operand.arg.value === UNASSIGNED_GEOMETRY_REFERENCE_TOKEN);
  const measureHole = holes?.length === 1 && operands?.every(operand => {
    if (operand.geometryInterface !== "point") return false;
    if (operand === holes[0]) return true;
    // Qualification is spelling only. The saved graph must still prove the
    // ordinary point and its exact innermost authored owner before admission.
    const parsed = parseDslSourceReference(operand.arg.value);
    return parsed.kind === "valid" && !parsed.reference.path.moduleBody && parsed.reference.property === null &&
      parsed.reference.occurrenceIndex === null && !parsed.reference.postfix?.length;
  }) ? holes[0] : undefined;
  if (!coordinateReceiverProperty && !measureHole) return;
  const start = attr.valueStart + (measureHole?.arg.valueSpan.start ?? 0);
  const span = { start, end: start + UNASSIGNED_GEOMETRY_REFERENCE_TOKEN.length };
  const physicalSpan = project(span);
  if (!physicalSpan || physicalSpan.segments.length !== 1) return;
  return measureHole ? { index: measureHole.ordinal, field: distance ? "coordinateDistance" : "coordinateAngle",
    geometryInterface: "point", span, physicalSpan } :
    { index: 0, field: "coordinateReceiver", coordinateReceiverProperty, geometryInterface: "point", span, physicalSpan };
};

export const structuredReferenceMarkersFor = (
  statement: Extract<DslStatement, { kind: "element" }>, attr: DslAttribute,
  project: (span: DslSpan) => DslPhysicalSpan | null
): readonly DslStructuredReferenceMarker[] | undefined => {
  if (!attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)) return undefined;
  if (isPrivateTextLabel(statement) && attr.key === "text") {
    const scan = scanLabelTextTemplate(attr.value, { start: 0, end: attr.value.length });
    if (!scan || scan.kind === "error" || scan.concatenated) return undefined;
    const markers: DslStructuredReferenceMarker[] = [];
    for (const [index, segment] of scan.segments.entries()) {
      if (segment.kind !== "hole" || segment.stringOperand) continue;
      const content = attr.value.slice(segment.contentSpan.start, segment.contentSpan.end);
      if (content !== `${UNASSIGNED_GEOMETRY_REFERENCE_TOKEN}#length`) continue;
      const start = attr.valueStart + segment.contentSpan.start;
      const span = { start, end: start + UNASSIGNED_GEOMETRY_REFERENCE_TOKEN.length };
      const physicalSpan = project(span);
      if (!physicalSpan || physicalSpan.segments.length !== 1) return undefined;
      markers.push({ index, field: "lengthReceiver", geometryInterface: "path", span, physicalSpan });
    }
    return markers.length ? markers : undefined;
  }
  const operand = structuredOperand(statement, attr);
  if (!operand) return undefined;
  const markers: DslStructuredReferenceMarker[] = [];
  for (const [index, entry] of operand.entries.entries()) {
    if (attr.value.slice(entry.point.start, entry.point.end) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) continue;
    const span = { start: attr.valueStart + entry.point.start, end: attr.valueStart + entry.point.end };
    const physicalSpan = project(span);
    if (!physicalSpan || physicalSpan.segments.length !== 1) return undefined;
    markers.push({ index, field: entry.field, geometryInterface: operand.geometryInterface, span, physicalSpan });
  }
  return markers.length ? markers : undefined;
};



type TransformCopyUnassignedSlot = {
  label: string;
  logicalSpan: DslSpan;
  physicalSpan: DslPhysicalSpan;
  range: { from: number; to: number };
  geometryInterface: "point" | "path";
  role: "geometry";
  structuredSlot?: { index: number; field: "source"; name: string };
};

const transformCopyPointArgumentNames = transformCopyDeclarationArguments.flatMap(argument =>
  "type" in argument && argument.type === "point" ? [argument.name] : []);
const transformCopyPointArgumentKeys = new Set<string>(transformCopyPointArgumentNames);

/** The lexical publishing scope shared by ordinary and generated authored slots. */
export const authoredReferenceSlotOwnerFor = (statements: readonly DslStatement[], statement: DslStatement) => {
  let enclosing = statement.enclosing;
  while (enclosing) {
    const owner = statements[enclosing.statementIndex];
    if (owner?.kind === "moduleDefinition" && !owner.enclosing) {
      return { kind: "module" as const, definitionIndex: enclosing.statementIndex };
    }
    if (owner?.kind === "example" && !owner.enclosing) return { kind: "example" as const, exampleIndex: enclosing.statementIndex };
    if (owner?.kind !== "group") return null;
    enclosing = owner.enclosing;
  }
  return { kind: "file" as const };
};

export const transformCopyHeadFor = (authored: ParseDslResult, index: number) => {
  const statement = authored.statements[index];
  if (statement?.kind !== "extract" || statement.declaration !== "transformCopy" ||
      !authoredReferenceSlotOwnerFor(authored.statements, statement)) return null;
  const names = new Set(statement.parts.map(part => part.name));
  if (!statement.parts.length || names.size !== statement.parts.length ||
      statement.parts.some(part => part.kind !== "source" || !part.nameSpan) ||
      transformCopyPointArgumentNames.some(key => statement.attrs.filter(attribute => attribute.key === key).length > 1)) return null;
  return statement;
};

/** The initial Example envelope uses existing ordinary geometry slot schema.
 * A second hole in the same statement is not an admissible draft. */
export const exampleOrdinaryUnassignedArgument = (
  statement: Extract<DslStatement, { kind: "element" }>
) => {
  if (statement.exported || statement.extractPart) return undefined;
  const key = statement.category === "line" && statement.construction === "segment" ? "start"
    : statement.category === "point" && statement.construction === "offset" ? "from" : null;
  if (!key) return undefined;
  const holes = statement.attrs.filter(attr => attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN));
  const attribute = holes.length === 1 && holes[0]?.key === key ? holes[0] : undefined;
  return attribute && unassignedReferenceForOrdinaryArgument(statement, attribute) ? attribute : undefined;
};

/** Only the Source-only copy head owns these point slots and named part values. */
export const transformCopyUnassignedSlotsFor = (
  authored: ParseDslResult, index: number
): TransformCopyUnassignedSlot[] => {
  const statement = transformCopyHeadFor(authored, index);
  if (!statement) return [];
  const targets: TransformCopyUnassignedSlot[] = [];
  const collect = (label: string, value: string, logicalSpan: TransformCopyUnassignedSlot["logicalSpan"],
    physicalSpan: DslPhysicalSpan | null | undefined,
    geometryInterface: TransformCopyUnassignedSlot["geometryInterface"], structuredSlot?: TransformCopyUnassignedSlot["structuredSlot"]) => {
    if (value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return true;
    const range = physicalSpan?.segments[0];
    if (!range || physicalSpan.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
        authored.sourceMap.source.slice(range.from, range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return false;
    targets.push({ label, logicalSpan, physicalSpan, range, geometryInterface, role: "geometry", ...(structuredSlot ? { structuredSlot } : {}) });
    return true;
  };
  for (const attribute of statement.attrs) {
    if (!transformCopyPointArgumentKeys.has(attribute.key)) continue;
    if (!collect(attribute.key, attribute.value, { start: attribute.valueStart, end: attribute.valueEnd },
      attribute.physicalSpan, "point")) return [];
  }
  for (const [ordinal, part] of statement.parts.entries()) {
    if (part.kind !== "source" || !collect("parts", part.source, part.sourceSpan, part.sourcePhysicalSpan,
      "path", { index: ordinal, field: "source", name: part.name })) return [];
  }
  const scope = authoredReferenceSlotOwnerFor(authored.statements, statement);
  if (scope?.kind === "example" &&
      (targets.length !== 1 || !targets[0]?.structuredSlot ||
       statement.attrs.some(attr => attr.key !== "parts" && attr.value.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN)) ||
       statement.parts.some((part, index) => part.kind === "source" &&
         part.source.includes(UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) && targets[0]?.structuredSlot?.index !== index))) return [];
  return targets;
};

type ExtractUnassignedSlot = Omit<TransformCopyUnassignedSlot, "structuredSlot"> & {
  structuredSlot?: { index: number; field: "left" | "right"; name: string };
};

/** Exact named source and interval fields of a scoped authored Extract head.
 * The authoring projection separately proves generated member ownership. */
export const extractUnassignedSlotsFor = (authored: ParseDslResult, index: number): ExtractUnassignedSlot[] => {
  const head = authored.statements[index];
  const owner = head && authoredReferenceSlotOwnerFor(authored.statements, head);
  if (head?.kind !== "extract" || head.declaration !== "extract" || !owner || owner.kind === "example" ||
      !head.parts.length ||
      head.parts.some(part => part.kind !== "interval" || !part.nameSpan) ||
      new Set(head.parts.map(part => part.name)).size !== head.parts.length) return [];
  const source = head.attrs.filter(attribute => attribute.key === "source");
  if (source.length !== 1) return [];
  const slots: ExtractUnassignedSlot[] = [];
  const collect = (label: string, value: string, logicalSpan: DslSpan, physicalSpan: DslPhysicalSpan | null | undefined,
    geometryInterface: ExtractUnassignedSlot["geometryInterface"], structuredSlot?: ExtractUnassignedSlot["structuredSlot"]) => {
    if (value !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return true;
    const range = physicalSpan?.segments[0];
    if (!range || physicalSpan?.sourceRevision !== authored.sourceRevision || physicalSpan.segments.length !== 1 ||
        authored.sourceMap.source.slice(range.from,range.to) !== UNASSIGNED_GEOMETRY_REFERENCE_TOKEN) return false;
    slots.push({ label, logicalSpan, physicalSpan, range, geometryInterface, role:"geometry",
      ...(structuredSlot ? { structuredSlot } : {}) });
    return true;
  };
  const shared = source[0]!;
  if (!collect("source",shared.value,{start:shared.valueStart,end:shared.valueEnd},shared.physicalSpan,"path")) return [];
  for (const [ordinal, part] of head.parts.entries()) {
    if (part.kind !== "interval") return [];
    if (!collect("parts",part.left,part.leftSpan,part.leftPhysicalSpan,"point",{index:ordinal,field:"left",name:part.name}) ||
        !collect("parts",part.right,part.rightSpan,part.rightPhysicalSpan,"point",{index:ordinal,field:"right",name:part.name})) return [];
  }
  return slots;
};

export const UNASSIGNED_GEOMETRY_REFERENCE_CODE = "unassigned-geometry-reference";

/**
 * The declaration/binding pass may see incomplete values, but this is never
 * an execution artifact. Preserve the parsed current Source for publishing
 * locations and issue a distinct marker diagnostic from its exact span.
 */
export const unassignedReferenceBindingInput = (authored: ParseDslResult) => {
  if (!authored.unassignedReferenceStatementIndexes?.length) return null;
  const seeds: number[] = [];
  const diagnostics: DslDiagnostic[] = [];
  const statements = [...authored.statements];
  for (const statementIndex of authored.unassignedReferenceStatementIndexes) {
    const statement = authored.statements[statementIndex];
    if (!statement?.attrs.some(attr => attr.unassignedReference || attr.structuredReferenceMarkers?.length)) continue;
    seeds.push(statementIndex);
    const removedPayload = new Set<string>();
    const attrs = statement.attrs.flatMap<DslAttribute>(attr => {
      const markers = attr.structuredReferenceMarkers;
      if (!markers?.length && !attr.unassignedReference) return [attr];
      const publish = (logicalSpan: DslSpan, physicalSpan: DslPhysicalSpan | undefined) => diagnostics.push({
        severity: "error",
        code: UNASSIGNED_GEOMETRY_REFERENCE_CODE,
        message: `引数「${attr.key}」の参照が未指定です。`,
        line: statement.line,
        column: 1,
        statementIndex,
        logicalSpan,
        physicalSpan,
        exactSpanOnly: true,
        presentation: { key: `diagnostic.${UNASSIGNED_GEOMETRY_REFERENCE_CODE}`, parameters: { parameter: attr.key } }
      });
      if (!markers?.length) {
        publish({ start: attr.valueStart, end: attr.valueEnd }, attr.physicalSpan);
        return [{ ...attr, unassignedReference: undefined, value: "" }];
      }
      for (const marker of markers) publish(marker.span, marker.physicalSpan);
      if (statement.kind !== "element") return [];
      if (markers.some(marker => marker.field === "lengthReceiver" || marker.field === "coordinateReceiver" || marker.field === "coordinateAngle" || marker.field === "coordinateDistance")) { removedPayload.add(attr.key); return []; }
      const operand = structuredOperand(statement, attr);
      const hidden = new Set(markers.map(marker => marker.index));
      const retained = operand?.entries.filter((_, index) => !hidden.has(index)) ?? [];
      if (markers.some(marker => marker.field)) {
        // Keep old knot spans visible to the actual numeric/geometry semantic
        // passes. The transient element omits only marked knot geometry.
        return [{ ...attr, omitStructuredReferenceMarkersInBinding: true }];
      }
      if (!retained.length) {
        // This is an analysis-only statement with existing authored identity,
        // never a runtime fallback. Discarding its authored input is performed
        // after recognizing the whole explicit marker carrier.
        removedPayload.add(attr.key);
        return [];
      }
      // Leave the original indexes of all retained argument bytes unchanged.
      const value = attr.value.split("");
      value.fill(" ", 1, value.length - 1);
      for (const [index, { entry }] of retained.entries()) {
        for (let offset = entry.start; offset < entry.end; offset++) value[offset] = attr.value[offset]!;
        if (index + 1 < retained.length) {
          const delimiter = attr.value.indexOf(",", entry.end);
          if (delimiter < entry.end || delimiter >= retained[index + 1]!.entry.start) return [];
          value[delimiter] = ",";
        }
      }
      return [{ ...attr, value: value.join(""), omitStructuredReferenceMarkersInBinding: true }];
    });
    const payloadSpans = removedPayload.size ? Object.fromEntries(
      Object.entries(statement.payloadSpans).filter(([key]) => !removedPayload.has(key))) : statement.payloadSpans;
    statements[statementIndex] = { ...statement, attrs, payloadSpans };

  }
  if (!seeds.length) return null;
  return {
    seeds,
    diagnostics,
    parsed: { ...authored, unassignedReferenceStatementIndexes: undefined, statements, diagnostics: [
      ...authored.diagnostics,
      ...diagnostics.map(diagnostic => ({ ...diagnostic, code: MISSING_ATTRIBUTE_VALUE_CODE }))
    ] } satisfies ParseDslResult
  };
};
