import { NUMERIC_COMPUTED_GEOMETRY_PROPERTIES, isNumericComputedGeometryProperty } from "../geometry/numericGeometryProperties";
import { describe, expect, it } from "vitest";
import { allConstructionSpecs } from "./dslConstructions";
import { createCadElement } from "../model/elementFactory";
import { getParameterDefinitions } from "../parameters/parameterDefinitions";
import { BUILTIN_FUNCTION_DEFINITIONS } from "../scalars/builtinFunctions";
import { geometryConstructionReferenceInventory, geometryReferenceRoleForBuiltinParameter, geometryReferenceRoleForParameter, geometryReferenceRoleForValueType, type DslGeometryReferenceRole } from "./dslGeometryReferenceRole";
import { generatedReferenceRoleDescriptorsFor } from "./dslGeneratedReferenceSource";
import { generatedDeclarationKinds } from "./dslExtractDeclarationSchema";
import { compileDslDocument } from "./dslDocument";
import { parseDslSnapshot } from "./dslParser";
import { scalarGeometryCallOperandSlot, scanMeasurementGeometryOperands, geometryMeasurementSourcesInStatement, scanWholeGeometryMeasurement } from "./dslScalarGeometryCall";
import { parseScalarExpression } from "../scalars/expressionParser";
import { exactPhysicalSpan } from "./dslDiagnosticSpan";
import { queryDslReferencePickTarget, wholeMeasurementSourceOwnerFor } from "./dslReferencePickQuery";

type InventoryRole = {
  id: string;
  role: DslGeometryReferenceRole | null;
  structure: string | null;
};
type Disposition = "ordinary-static-construction-proof" | "structured-shared-source" | "stage-shared-source-and-receipt" | "generated-head-shared-proof" |
  "builtin-static-measurement" | "non-geometry-identity";

type LedgerRow = InventoryRole & { disposition: Disposition; reason: string };

const role = (
  expectedGeometryInterface: DslGeometryReferenceRole["expectedGeometryInterface"],
  kind: DslGeometryReferenceRole["role"] = "geometry",
  multiplicity: DslGeometryReferenceRole["multiplicity"] = "single",
  optional = false
): DslGeometryReferenceRole => ({ expectedGeometryInterface, role: kind, multiplicity, optional });

/** This independent ledger records the present migration boundary, not
 * full runtime coverage. A new registry role or changed interface must be
 * deliberately classified. It cannot inherit a passing row implicitly. */
const rows = (
  ids: string[], type: DslGeometryReferenceRole | null, disposition: Disposition,
  reason: string, structure: string | null = null
): LedgerRow[] => ids.map(id => ({ id, role: type, disposition, reason, structure }));

const ordinary = "Single construction roles share typed/physical source ownership and native before/after publication proof for occupied arguments, markers and occupied arguments of the same withheld construction in static file/Group/Example/Module scope, including saved imports, unrelated materialized instances and the complete current Module occurrence roster, including nested static Example call paths and formal occurrences; occupied ordinary and numeric slots admit related and unrelated static transformation recipes using the same exact affected stage closure; stable conditional/iteration control uses independently checked generated occurrence schedules. Single- and multiple-marker completion, including independent ordinary construction owners and mixed structured members/Text property receivers, use exact retained/released publications. Candidates in shared Example calls must have exact visible occurrences. Existing optional anchors must be present; mutation inputs derive from canonical consumer policy and their old/new dependency closure. Static direct recipe headers make their target roster an atomic withheld closure, with canonical stage identities, exact release and retained readers (single/multiple target, independent marker order). Occupied and marker edits under stable condition/iteration schedules use exact generated template ownership, independent native frame, retained occurrence roster and source proof; changes to iteration/branch schedule, dynamic Module call sites, zero-iteration withheld templates, dynamic recipe omission, composite/mixed measurement drafts and remaining dynamic Text scopes still require separate proof.";
const structured = "Array members share typed source spans, ordinal and exact marker checks with completed spelling. File and direct Example Module holes check native retention and release across materialized calls, including mirror previews. Completed file/static Group/Example/direct same-file Module whole lists and individual knot leaves now use the same native edit proof, with exact affected and retained publications across all materialized calls. Nested static Module calls use the same exact authored path intersection and publication proof. Stable control is verified for ordinary construction slots. Cross-kernel arithmetic discrepancies require a separately recompiled exact native frame, with exact retained publication; dynamic structured member releases and non-graph scopes require separate proof.";
const stage = "Transformation header and named argument roles derive from the same mutation/construction registry and ParameterDefinition as ordinary source slots. Draft and occupied operands share canonical physical slot and statement identity. Completed static file/Group/Example/same-file Module headers, including Edge/Extend endpoint leaves, Move/MirrorMove multi-target addition/removal and Reverse, use the common occupied Source edit and native retained/affected publication receipt. Every actual recipe, operand, dependency plan, related stage roster and unrelated retained row is checked before writing. Direct root public Module endpoints use the compiler’s shared public owner resolution and exact native stage proof, including re-Pick. Completed named Move/MirrorMove/Extend operands admit computed independent points and curve/path targets through the shared native frame receipt across saved and import-free occurrences. Exact literal-line measurement witnesses remain mandatory when the discrepancy is only derived line metrics: rejection for observed metrics, inconsistent captures and forged witnesses cannot fall through to a graph replay. Nested public/dynamic target operands, indexed/collection stage headers and dynamic recipe schedules remain proof-limited; static multi-target release from ordinary construction markers uses the common withheld closure.";
const generatedHead = "Extract and transformCopy use the authored head's typed physical leaf in empty, marker and occupied state; generated member IDs are separately proved by head, ordinal and name. Static file/Example/Module admission uses the exact parser head and member ordinal roster, including nested calls, multiple visible occurrences and saved dependencies. Native draft retained/release and occupied affected/retained receipts share compiler-owned member-value seeds and full authored census even for a partial head. A copy source accepts point and path via its existing wire capability; endpoint/dynamic/collection extensions and unsupported Example Extract are not implied.";
const wholeMeasurement = "Static numeric const and parameter measurements share canonical AST slots, exact source/occurrence and stage/selector identity, actual tuple feasibility and native prewrite verification. Scalar bindings/versioned declarations and lowered numeric receiver publications retain their distinct real runtime witnesses. Saved or import-free file/Example and static nested same-file Module parameter drafts support all operand orders for every geometry-only numeric builtin (including joined path endpoints, tangentAngle, lineDistance and lineAngle explicit endpoint selectors), partial occupied re-Pick, shared occurrence agreement, formal isolation and required release publication; whole receiver construction independently proves unselected fields. Existing graph-backed occupied coordinate x/y and Bézier angle receivers remain proved. Other parameter publications, concurrent call markers, collections, external operand identity, dynamic measurement occurrences and remaining Text/structured/mixed legacy reader closures are not implied.";

const ledger: readonly LedgerRow[] = [
  ...rows([
    "point.offset.from", "point.polar.from", "point.between.start", "point.between.end",
    "point.tangentOffset.base", "line.segment.start", "line.segment.end", "line.polar.start",
    "curve.bezier.start", "curve.bezier.end", "arc.arc.center", "arc.through.point1",
    "arc.through.point2", "arc.through.point3"
  ], role("point"), "ordinary-static-construction-proof", ordinary),
  ...rows(["point.onLine.from"],role("point","endpoint"),"ordinary-static-construction-proof",ordinary),
  ...rows(["point.intersection.line1","point.intersection.line2","point.tangentOffset.line","point.bezierExtremePoint.source",
    "point.bezierBulgePoint.source","line.commonTangent.first","line.commonTangent.second"],
    role("path"),"ordinary-static-construction-proof",ordinary),
  ...rows(["point.from.source","line.split.at","line.mirrorCopy.axis1","line.mirrorCopy.axis2","image.image.origin"],
    role("point"),"ordinary-static-construction-proof",ordinary),
  ...rows(["arc.corner.end1","arc.corner.end2"],role("point","endpoint"),"ordinary-static-construction-proof",ordinary),
  ...rows(["line.split.source","path.from.source"],role("path"),"ordinary-static-construction-proof",ordinary),
  ...rows(["line.from.source"],role("line"),"ordinary-static-construction-proof",ordinary),
  ...rows(["text.label.anchor"], role("point", "geometry", "single", true),
    "ordinary-static-construction-proof",ordinary+" Optional placement is not an occupied point when the anchor is absent. Literal and admitted length-measured Text anchors share the generic nested static occurrence proof; the dedicated shared anchor route is removed."),
  ...rows(["line.offset.sources", "line.join.paths", "line.mirrorCopy.baseLines"],
    role("path", "geometry", "multiple"), "structured-shared-source", structured),
  ...rows(["line.polyline.points"], role("point", "geometry", "multiple"),
    "structured-shared-source", structured, "points"),
  ...rows(["curve.bezier.intermediates"], null,
    "structured-shared-source", "The nested point shares structured source with completed knot spelling. Direct occupied Pick requires the matching point leaf and physical argument spans. File and direct Example Module holes and completed static file/Group/Example/direct Module leaves check native retention and actual knot identities across materialized calls. Numeric handles remain separate.", "intermediates"),
  ...rows([
    "transformation.extend.to", "transformation.move.from", "transformation.move.to",
    "transformation.mirrorMove.axis1", "transformation.mirrorMove.axis2", "mutation.extend.to",
    "mutation.move.from", "mutation.move.to", "mutation.mirrorMove.axis1", "mutation.mirrorMove.axis2"
  ], role("point"), "stage-shared-source-and-receipt", stage),
  ...rows(["mutation.edge.end1", "mutation.edge.end2", "mutation.extend.end"],
    role("point", "endpoint"), "stage-shared-source-and-receipt", stage),
  ...rows(["mutation.move.targets", "mutation.mirrorMove.targets"],
    role("path", "geometry", "multiple"), "stage-shared-source-and-receipt", stage),
  ...rows(["mutation.reverse.target"], role("path"), "stage-shared-source-and-receipt", stage),
  ...rows(["generated.extract.source"], role("path"), "generated-head-shared-proof", generatedHead),
  ...rows(["generated.extract.parts.left","generated.extract.parts.right"], role("point"), "generated-head-shared-proof", generatedHead, "interval"),
  ...rows(["generated.transformCopy.startPoint"], role("point"), "generated-head-shared-proof", generatedHead),
  ...rows(["generated.transformCopy.endPoint"], role("point", "geometry", "single", true), "generated-head-shared-proof", generatedHead),
  ...rows(["generated.transformCopy.parts.source"], role("path"), "generated-head-shared-proof", generatedHead, "copySource:point|path"),
  ...rows([
    "builtin.distance.0.0", "builtin.distance.0.1", "builtin.angle.0.0", "builtin.angle.0.1",
    "builtin.pathDistance.0.1", "builtin.pathDistance.0.2"
  ], role("point"), "builtin-static-measurement", wholeMeasurement),
  ...rows(["builtin.pathDistance.0.0"], role("path"), "builtin-static-measurement", wholeMeasurement),
  ...rows(["builtin.tangentAngle.0.1", "builtin.lineDistance.0.0"],role("point"),"builtin-static-measurement",wholeMeasurement),
  ...rows(["builtin.tangentAngle.0.0"], role("path"), "builtin-static-measurement", wholeMeasurement),
  ...rows(["builtin.lineDistance.0.1"], role("line"), "builtin-static-measurement", wholeMeasurement),
  ...rows(["builtin.lineAngle.0.0", "builtin.lineAngle.0.1"], role("point","endpoint"),
    "builtin-static-measurement", wholeMeasurement+" Both operand paths and their explicit start/end selectors are independently bound to the checked builtin.", "geometryEndpoint"),
  ...rows(["builtin.nameOf.0.0", "builtin.sourceName.0.0"], null,
    "non-geometry-identity", "Identity read can name a non-geometry value; not a geometry-typed Pick argument.", "namedReference")
];

const registryInventory = (): InventoryRole[] => [
  ...allConstructionSpecs().flatMap(spec => {
    const parameters = getParameterDefinitions(createCadElement(spec.elementType, [], { createId: () => "reference-role-schema" }));
    return spec.args.flatMap(arg => {
      const type = geometryReferenceRoleForParameter(parameters.find(p => p.key === (arg.parameterKey ?? arg.arg)));
      return type || arg.special ? [{
        id: [spec.category, spec.construction, arg.arg].join("."), role: type, structure: arg.special ?? null
      }] : [];
    });
  }),
  ...generatedDeclarationKinds.flatMap(declaration =>
    generatedReferenceRoleDescriptorsFor(declaration).map(descriptor => ({
      id: ["generated", declaration, descriptor.label, ...(descriptor.field ? [descriptor.field] : [])].join("."),
      role: descriptor.role,
      structure: descriptor.copySource ? `copySource:${descriptor.interfaces.join("|")}` : descriptor.field ? "interval" : null
    }))),
  ...BUILTIN_FUNCTION_DEFINITIONS.flatMap(fn => fn.signatures.flatMap((signature, signatureIndex) =>
    signature.parameters.flatMap((parameter, ordinal) => {
      const type = geometryReferenceRoleForBuiltinParameter(parameter.type);
      const structure = typeof parameter.type !== "string" &&
        (parameter.type.kind === "geometryEndpoint" || parameter.type.kind === "namedReference")
        ? parameter.type.kind : null;
      return type || structure ? [{
        id: ["builtin", fn.name, signatureIndex, ordinal].join("."), role: type, structure
      }] : [];
    })))
];

const verifyLedger = (generated: readonly InventoryRole[], registered: readonly LedgerRow[]) => {
  for (const [name, collection] of [["registry", generated], ["ledger", registered]] as const) {
    if (new Set(collection.map(row => row.id)).size !== collection.length) throw new Error(`duplicate ${name} role`);
  }
  const entries = new Map(registered.map(row => [row.id, row]));
  const inventory = new Set(generated.map(row => row.id));
  for (const row of generated) {
    const entry = entries.get(row.id);
    if (!entry) throw new Error(`missing role disposition: ${row.id}`);
    if (!entry.reason.trim()) throw new Error(`missing role proof disposition: ${row.id}`);
    if (JSON.stringify(entry.role) !== JSON.stringify(row.role) || entry.structure !== row.structure) {
      throw new Error(`changed reference role: ${row.id}`);
    }
  }
  for (const row of registered) if (!inventory.has(row.id)) throw new Error(`unknown role: ${row.id}`);
};

/** Numeric property choice owns a different role from a point/path
 * reference. List canonical vocabulary explicitly so future property
 * additions cannot silently inherit the legacy execution disposition. */
const numericPropertyLedger={
  length:"Text length marker shares typed property leaf and native construction release; occupied static typed binding, parameter and Text leaf use the common native receipt. Static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited.",
  startAngleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  endAngleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "startPoint.x":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "startPoint.y":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "endPoint.x":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "endPoint.y":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  radius:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  sweepAngleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  startRadiusAngleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  endRadiusAngleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "centerPoint.x":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "centerPoint.y":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  startHandleLength:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  endHandleLength:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  x:"occupied static typed binding, parameter and Text leaf use common native receipt; coordinate marker still requires shared property proof",
  y:"occupied static typed binding, parameter and Text leaf use common native receipt; coordinate marker still requires shared property proof",
  "originPoint.x":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "originPoint.y":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  widthMm:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  heightMm:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  scale:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  angleDeg:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  naturalWidthPx:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  naturalHeightPx:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  sourceDpi:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  targetPixelsPerMm:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "anchorPoint.x":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  "anchorPoint.y":"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited",
  fontSize:"occupied static typed binding, parameter and Text leaf use common native receipt; static recipe scopes use the same affected closure; dynamic/indexed combinations remain proof-limited"
};

describe("canonical geometry-reference role coverage", () => {
  it("projects every geometry-only numeric builtin from its registry signature",()=>{
    for(const definition of BUILTIN_FUNCTION_DEFINITIONS)for(const signature of definition.signatures){
      const roles=signature.parameters.map(parameter=>geometryReferenceRoleForBuiltinParameter(parameter.type));
      if(signature.returnType.kind!=="number"||!roles.length||roles.some(role=>!role))continue;
      const args=signature.callingStyle==="named"?signature.parameters.map(parameter=>parameter.name+":<?>"):roles.map(()=> "<?>");
      const call=scanWholeGeometryMeasurement(definition.name+"("+args.join(",")+")");
      expect(call?.operands.map(operand=>({type:operand.geometryInterface,role:operand.role}))).toEqual(roles.map(role=>({type:role!.expectedGeometryInterface,role:role!.role})));
    }
  });
  it("classifies each canonical numeric property separately from geometry arguments",()=>{
    expect(Object.keys(numericPropertyLedger).sort()).toEqual([...NUMERIC_COMPUTED_GEOMETRY_PROPERTIES].sort());
    for(const reason of Object.values(numericPropertyLedger))expect(reason.trim()).not.toBe("");
    for(const member of ["x","y","incomingHandleAngleDeg","incomingHandleLength","outgoingHandleAngleDeg","outgoingHandleLength"]){
      // Dynamic knot member index and final property are one selector chain.
      expect(isNumericComputedGeometryProperty(`intermediatePoints[1].${member}`)).toBe(true);
    }
  });
  it("classifies every construction and builtin registry role with an explicit disposition", () => {
    verifyLedger(registryInventory(), ledger);
  });

  it("classifies Module single and array geometry input roles independently of the authored parameter name",()=>{
    for(const kind of ["point","line","path"] as const){
      const single={kind};
      const array={kind:"array" as const,elementType:single};
      expect(geometryReferenceRoleForValueType(single)).toEqual(role(kind));
      expect(geometryReferenceRoleForValueType(array)).toEqual(role(kind,"geometry","multiple"));
      expect(geometryReferenceRoleForValueType({kind:"optional",valueType:single})).toEqual(role(kind,"geometry","single",true));
      expect(geometryReferenceRoleForValueType({kind:"optional",valueType:array})).toEqual(role(kind,"geometry","multiple",true));
    }
    expect(geometryReferenceRoleForValueType({kind:"number"})).toBeNull();
    expect(geometryReferenceRoleForValueType({kind:"array",elementType:{kind:"number"}})).toBeNull();
  });

  it("requires explicit runtime proof disposition for every ordinary single reference role",()=>{
    const single=geometryConstructionReferenceInventory().filter(item=>!item.structure&&item.role?.multiplicity==="single").map(item=>item.id);
    expect(ledger.filter(item=>item.disposition==="ordinary-static-construction-proof").map(item=>item.id).sort()).toEqual(single.sort());
  });

  it("rejects omitted, duplicated, changed, and unknown dispositions or new unclassified registry roles", () => {
    const generated = registryInventory(), first = ledger[0]!;
    const future = { id: "builtin.future.0.0", role: role("point"), structure: null };
    expect(() => verifyLedger(generated, ledger.slice(1))).toThrow(`missing role disposition: ${first.id}`);
    expect(() => verifyLedger(generated, [...ledger, first])).toThrow("duplicate ledger role");
    expect(() => verifyLedger([...generated, generated[0]!], ledger)).toThrow("duplicate registry role");
    expect(() => verifyLedger(generated, [{ ...first, role: role("line") }, ...ledger.slice(1)])).toThrow("changed reference role");
    expect(() => verifyLedger(generated, [...ledger, { ...first, id: "unknown" }])).toThrow("unknown role: unknown");
    expect(() => verifyLedger([...generated, future], ledger)).toThrow("missing role disposition: builtin.future.0.0");
  });

  it.each([
    ["point Q = offset(from: A, dx: 1, dy: 0)", "from", "A"],
    ["point Q = offset(from: <?>, dx: 1, dy: 0)", "from", "<?>"],
    ["line Q = segment(start: A, end: B)", "start", "A"],
    ["line Q = segment(start: <?>, end: B)", "start", "<?>"],
    ["line R = segment(start: A, end: B)\nline Q = from(source: R)", "source", "R"],
    ["line R = segment(start: A, end: B)\nline Q = from(source: <?>)", "source", "<?>"]
  ])("uses the exact compiled physical owner of %s", (declaration, key, text) => {
    const source = ["nui 1", "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)", declaration].join("\n");
    const snapshot = { normalizedSource: source, sourceRevision: 17 };
    const parsed = parseDslSnapshot(snapshot, true);
    const ids = new Map(parsed.statements.map((_, index) => [index, `role-proof:${index}`]));
    const compiled = compileDslDocument(source, {
      preparsed: parsed, assignedStatementIds: ids, stagedRootScalarReferenceRoles: true
    });
    const index = compiled.statements.findIndex(s => s.kind === "element" && s.name === "Q");
    const statement = compiled.statements[index];
    if (statement?.kind !== "element") throw new Error("missing owner");
    const attributes = statement.attrs.filter(arg => arg.key === key);
    expect(attributes).toHaveLength(1);
    const attr = attributes[0]!;
    const physical = exactPhysicalSpan(compiled.spans, statement, { start: attr.valueStart, end: attr.valueEnd });
    expect(physical?.sourceRevision).toBe(17);
    expect(physical?.segments).toHaveLength(1);
    const range = physical!.segments[0]!;
    expect(source.slice(range.from, range.to)).toBe(text);
    const target = queryDslReferencePickTarget({ source: snapshot, position: range.from,
      semantic: { compiled, sourceRevision: 17 } });
    expect(target?.range).toEqual(range);
    expect(target?.sourceAnchor).toMatchObject({ statementIndex: index, statementId: ids.get(index), sourceRevision: 17 });
    expect(target?.expectedGeometryInterface).toBe(key === "source" ? "line" : "point");
  });
});

describe("canonical measurement source slots", () => {
  const forms = ["private", "alias", "direct"] as const;
  const states = [
    ["angle(A, B)", ["A", "B"], ["point", "point"]],
    ["angle(<?>, B)", ["<?>", "B"], ["point", "point"]],
    ["angle(<?>, <?>)", ["<?>", "<?>"], ["point", "point"]],
    ["pathDistance(path: G::Rail, point1: G::Rail#start, point2: B)", ["G::Rail", "G::Rail#start", "B"], ["path", "point", "point"]],
    ["pathDistance(path: <?>, point1: G::Rail#start, point2: <?>)", ["<?>", "G::Rail#start", "<?>"], ["path", "point", "point"]],
    ["pathDistance(path: <?>, point1: <?>, point2: <?>)", ["<?>", "<?>", "<?>"], ["path", "point", "point"]]
  ] as const;
  it.each(forms.flatMap(form => states.map(([expression, values, types]) => ({ form, expression, values, types }))))(
    "$form: $expression", ({ form, expression, values, types }) => {
      const declaration = `const Measure: number = ${expression}`;
      const source = ["nui 1", "module Shape() {",
        "point A=coordinate(x:0,y:0)", "point B=coordinate(x:10,y:0)",
        "namespace G {", "line Rail=segment(start:A,end:B)", "}",
        ...(form === "direct" ? [`export { ${declaration} }`] :
          [declaration, ...(form === "alias" ? ["export { Measure }"] : [])]), "}"].join("\n");
      const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 24 }, true);
      const statement = parsed.statements.find(item => item.kind === "typedDeclaration" && item.name === "Measure");
      if (statement?.kind !== "typedDeclaration" || !statement.payloadSpans.initializer) throw new Error("missing compiler substatement");
      expect(Boolean(statement.directModuleExportConst)).toBe(form === "direct");
      const operands = scanMeasurementGeometryOperands(statement.initializer);
      expect(operands).toHaveLength(values.length);
      const ids = new Map(parsed.statements.map((_, index) => [index, `measurement-source:${index}`]));
      const compiled = compileDslDocument(source, { preparsed: parsed, assignedStatementIds: ids, stagedRootScalarReferenceRoles: true });
      const ownerIndex = parsed.statements.indexOf(statement);
      const receipt = wholeMeasurementSourceOwnerFor(compiled, ownerIndex);
      expect(receipt?.sourceAnchor).toMatchObject({ statementIndex: ownerIndex, statementId: ids.get(ownerIndex),
        sourceRevision: 24, statementRange: { from: statement.documentRange.from, to: statement.documentRange.to } });
      expect(receipt?.slots.map(slot => ({ source: slot.source, role: slot.target.expectedGeometryInterface, state: slot.state }))).toEqual(
        values.map((value, ordinal) => ({ source: value, role: types[ordinal], state: value === "<?>" ? "hole" : "occupied" })));
      for (const slot of receipt!.slots) expect(source.slice(slot.target.range.from, slot.target.range.to)).toBe(slot.source);
      for (const operand of operands!) {
        const slot = scalarGeometryCallOperandSlot(parsed, statement, statement.payloadSpans.initializer, statement.initializer, operand);
        expect(slot?.geometryInterface).toBe(types[operand.ordinal]);
        expect(slot?.physicalSpan.sourceRevision).toBe(24);
        expect(slot && source.slice(slot.range.from, slot.range.to)).toBe(values[operand.ordinal]);
        // The exact same spelling in another owner/revision cannot prove a slot.
        expect(scalarGeometryCallOperandSlot(parsed, { ...statement, sourceRevision: 23 }, statement.payloadSpans.initializer,
          statement.initializer, operand)).toBeNull();
        expect(scalarGeometryCallOperandSlot(parsed, statement, { ...statement.payloadSpans.initializer,
          start: statement.payloadSpans.initializer.start - 1 }, statement.initializer, operand)).toBeNull();
      }
    });
});

describe("canonical nested numeric measurement Source sites",()=>{
  it.each(["angle(<?>, B)+15","angle(A, B)+15","(angle(A, <?>)+angle(B, A))"] as const)(
    "projects Bézier field from actual expression AST: %s",expression=>{
      const source=["nui 1","module Shape() {","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)",
        `curve Rail=bezier(start:A,end:B,startAngle:${expression},startLength:3,endAngle:0,endLength:2)`,"}"].join("\n");
      const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:42},true);
      const statement=parsed.statements.find(item=>item.kind==="element"&&item.name==="Rail");
      if(!statement)throw Error("missing canonical curve");
      const calls=geometryMeasurementSourcesInStatement(parsed,statement);
      expect(calls).toHaveLength(expression.includes("+angle")?2:1);
      for(const call of calls){
        expect(call.site).toMatchObject({kind:"parameter",parameterKey:"startHandleAngleDeg",label:"startAngle"});
        expect(call.slots.map(slot=>slot.geometryInterface)).toEqual(["point","point"]);
        expect(call.slots.map(slot=>source.slice(slot.range.from,slot.range.to))).toEqual(call.slots.map(slot=>slot.source));
        expect(call.dynamic).toBe(false);
        expect(call.slots.every(slot=>slot.physicalSpan.sourceRevision===42)).toBe(true);
      }
      // The ordinary formal parser never accepts the Source marker.
      if(expression.includes("<?>"))expect(parseScalarExpression(expression,{start:0,end:expression.length}).ast).toBeNull();
    });
  it("keeps named path operands and other nested scalar roles separate",()=>{
    const source=["nui 1","point A=coordinate(x:0,y:0)","point B=coordinate(x:10,y:0)","line Rail=segment(start:A,end:B)",
      "point C=coordinate(x:pathDistance(point2:<?>,path:Rail,point1:Rail#start)+distance(A,B),y:2)"].join("\n");
    const parsed=parseDslSnapshot({normalizedSource:source,sourceRevision:43},true);
    const statement=parsed.statements.find(item=>item.kind==="element"&&item.name==="C");
    if(!statement)throw Error("missing coordinate");
    const calls=geometryMeasurementSourcesInStatement(parsed,statement);
    expect(calls.map(call=>({builtin:call.builtin,slots:call.slots.map(slot=>[slot.ordinal,slot.source,slot.geometryInterface])}))).toEqual([
      {builtin:"pathDistance",slots:[[2,"<?>","point"],[0,"Rail","path"],[1,"Rail#start","point"]]},
      {builtin:"distance",slots:[[0,"A","point"],[1,"B","point"]]}
    ]);
    expect(calls.flatMap(call=>call.slots).every(slot=>source.slice(slot.range.from,slot.range.to)===slot.source)).toBe(true);
  });
});
