import { preservesGeometrySetSelections } from "./geometrySetSelection";
import type { LastGoodDslDocument } from "../document/canonicalDocument";
import { compileAuthoredSourceOperationCandidate } from "../document/sourceAuthoredOperationCandidate";
import type { ScalarExpressionAst } from "../scalars/expressionAst";
import { parseScalarExpression } from "../scalars/expressionParser";
import type { TypedScalarExpression } from "../scalars/typedExpressionAst";
import { moduleScalarExportBindingIdentityFor } from "../scalars/moduleScalarRuntime";
import type { TypedDependencyEdge } from "../scalars/typedDependencyGraph";
import { constructionFor } from "./dslConstructions";
import { parseDslCallStatement } from "./dslCallParser";
import { exactAuthoredValuePhysicalSpan,exactPhysicalSpan } from "./dslDiagnosticSpan";
import { sourceTypedElementSites } from "./dslSourceTypedSites";
import type { CompiledDslDocument } from "./dslDocument";
import { queryDslAuthoredStatementAtCaret } from "./dslNavigationQuery";
import { moduleSourceTargetForDeferredGeometry } from "./moduleSemanticEditor";
import { authoredLogicalStatementEnvelopeAtIndex,authoredRuntimeSourceOccurrences,authoredStatementIdentityAt,sourceAndCompiledMatch,sourceOwnerForRuntimeElementId } from "./sourceOwnership";
import { sourceOperationGraphRootForSnapshot } from "../document/sourceOperationAuthority";
import { createCadElement } from "../model/elementFactory";
import { pointAnchorForElement } from "../model/pointAnchors";
import { geometryValueOccurrenceKey } from "../model/geometryValueOccurrence";
import { getBuiltinFunctionDefinition } from "../scalars/builtinFunctions";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import type { DslSpan, DslStatement } from "./dslTypes";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { ModuleGeometryPropertySourceTarget, ModuleGeometrySourceTarget, ModuleGeometryReferenceSite, ModuleScalarExpressionSite } from "./moduleSemanticTypes";

export type CoordinateOffsetDirection = "to-offset" | "to-coordinate" | "to-polar";
type Axis = "x" | "y";
type PointStatement = Extract<DslStatement, { kind: "element" }>;
export type CoordinateOffsetEdit = { from: number; to: number; expectedText: string; newText: string };
type IndexedPoint = { kind: "collection" | "iteration"; expression: TypedScalarExpression; template?: string; path: readonly string[] };
type PointBase = { index: number | null; key: string; spelling: string; target: SourceTarget; indexed?: IndexedPoint; runtimeAnchor?: { id: string; path: readonly string[] }; runtimeValueAnchor?: string };
type Term = { sign: "+" | "-"; text: string; wrapped: boolean; syntax: ScalarExpressionAst | null; identities: readonly string[] };
type Argument = { key: DslSpan; value: DslSpan };
type PointCall = {
  construction: "coordinate" | "offset" | "polar"; nameSpan: DslSpan | null; args: Map<string, Argument>;
  listing?: true;
  compiled: LastGoodDslDocument; logical: string; statement: PointStatement; index: number; id: string;
  moduleDefinitionId: string | null;
  scalar: readonly ModuleScalarExpressionSite[];
  geometry: readonly ModuleGeometryReferenceSite[];
};

export type CoordinateOffsetConversionPlan = {
  before: LastGoodDslDocument; candidate: LastGoodDslDocument;
  statementIndex: number; statementId: string; edits: readonly CoordinateOffsetEdit[];
  affectedStatementIndices: ReadonlySet<number>;
  pointPolar?: { x:number;y:number;distance:number;angle:number;from?:"xy"|"polar";baseIntroduced?:true };
};
export type CoordinateOffsetProposal = { status: "planned"; plan: CoordinateOffsetConversionPlan }
  | { status: "not-relative-coordinate" }
  | { status: "rejected"; reason: "stale" | "no-point" | "selection" | "unsupported" | "base" | "proof" };

const reject = (reason: Extract<CoordinateOffsetProposal, { status: "rejected" }>["reason"]) =>
  ({ status: "rejected", reason } as const);
const inside = (outer: DslSpan, inner: DslSpan) => inner.start >= outer.start && inner.end <= outer.end;
const equalSpans = (left: DslSpan, right: DslSpan) => left.start === right.start && left.end === right.end;
const stage = (path?: readonly string[]) => path ?? ["final"];
const comparable = (value: unknown): string => JSON.stringify(value, (key, item) => {
  // Expression token positions move; the resolved owners, slot keys, and AST
  // node roles are retained. Physical splice coverage is proved separately.
  if (key === "span" || key.endsWith("Span") || key === "occurrenceRange") return undefined;
  if (typeof item === "number" && Object.is(item, -0)) return { negativeZero: true };
  if (item instanceof Map) return [...item];
  return item && typeof item === "object" && !Array.isArray(item)
    ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item;
});
const unwrap = (ast: ScalarExpressionAst): ScalarExpressionAst => ast.kind === "group" ? unwrap(ast.expression) : ast;

const referenceRoles = (compiled: CompiledDslDocument) =>
  (compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis)?.stagedRootScalarReferenceRoles;
const acceptsPointSpelling = (call: PointCall, spelling: string): boolean => {
  const parsed = parseDslSourceReference(spelling);
  return referenceRoles(call.compiled)
    ? !!parseDslAuthoredGeometryOperandReference(spelling) || (parsed.kind === "valid" && !parsed.reference.property)
    : parsed.kind === "valid";
};
export const constantPointNumericAst = (ast: ScalarExpressionAst): boolean => {
  switch (ast.kind) {
    case "numberLiteral":
      return Number.isFinite(ast.value);
    case "pointOffset":
    case "noneLiteral":
      return false;
    case "unary":
      return (ast.operator === "+" || ast.operator === "-") && constantPointNumericAst(ast.operand);
    case "binary":
      return ["+", "-", "*", "/", "%", "^"].includes(ast.operator) &&
        constantPointNumericAst(ast.left) && constantPointNumericAst(ast.right);
    case "group":
      return constantPointNumericAst(ast.expression);
    case "valueIf":
      return false;
    case "valueMatch":
      return false;
    case "optionalMember":
      return false;
    case "call": {
      const definition = getBuiltinFunctionDefinition(ast.name);
      if (!definition || !definition.signatures.every((signature) =>
        signature.returnType.kind === "number" &&
        signature.parameters.every((parameter) => typeof parameter.type !== "string" && parameter.type.kind === "number")
      )) return false;
      return ast.args.every((argument) => argument.kind === "positional" || argument.kind === "named") &&
        ast.args.every((argument) => constantPointNumericAst(argument.expression));
    }
    case "stringLiteral":
    case "booleanLiteral":
    case "unresolvedChoiceLiteral":
    case "reference":
    case "referenceAccess":
    case "geometryProperty":
    case "collectionIndex":
    case "recordFieldCollectionIndex":
      return false;
  }
};


const expression = (call: PointCall, key: string) => {
  const arg = call.args.get(key);
  if (!arg) return null;
  if(call.listing){
    const input=constructionFor("point",call.construction)?.args.find(arg=>arg.arg===key);
    const parameterKey=input?.parameterKey??input?.arg;
    const sites=call.scalar.filter(site=>site.parameterKey===parameterKey);
    const ast=sites.length===1?sites[0]?.expression.ast:null;
    return ast&&inside(arg.value,ast.span)?ast:null;
  }
  const r = parseScalarExpression(call.logical, arg.value, { allowOpaqueNamedCalls: true, rolePostfix: referenceRoles(call.compiled) });
  return r.ast && !r.diagnostics.length ? r.ast : null;
};

// Numeric indices already have compiler-owned binding IDs. Grouping
// and spelling can vary without changing that typed expression's identity.
const typedIndexKey = (node: TypedScalarExpression): unknown => {
  switch (node.kind) {
    case "group": return typedIndexKey(node.expression);
    case "reference": return ["reference", node.bindingId, node.type];
    case "numberLiteral": return ["numberLiteral", node.value, node.type];
    case "unary": return ["unary", node.operator, typedIndexKey(node.operand), node.type];
    case "binary": return ["binary", node.operator, typedIndexKey(node.left), typedIndexKey(node.right), node.type];
    default: return node;
  }
};


const functionCall = (compiled: LastGoodDslDocument, index: number,listing=false): PointCall | null => {
  const source={normalizedSource:compiled.spans.sourceMap.source,sourceRevision:compiled.spans.sourceMap.sourceRevision};
  const envelope=authoredLogicalStatementEnvelopeAtIndex(source,compiled,index);
  const statement=compiled.statements[index];
  const identity=authoredStatementIdentityAt(compiled,index);
  const id=identity.status==="ready"?identity.statementId:null;
  const logical=envelope?.logical.logicalText;
  if (!id || !logical || compiled.statementMap.statementIndexByStatementId?.get(id)!==index ||
      statement?.kind !== "element" || statement.category !== "point" || !statement.name ||
      statement.extractPart || statement.opensBlock) return null;
  if(listing){
    const construction=statement.construction;
    if(construction!=="coordinate"&&construction!=="offset"&&construction!=="polar")return null;
    const args=new Map<string,Argument>();
    for(const attr of statement.attrs){
      if(args.has(attr.key))return null;
      const key={start:attr.keyStart,end:attr.keyStart+attr.key.length},value={start:attr.valueStart,end:attr.valueEnd};
      if(logical.slice(key.start,key.end)!==attr.key||logical.slice(value.start,value.end)!==attr.value||
        !exactAuthoredValuePhysicalSpan(compiled.spans,statement,value,attr.value,attr.physicalSpan))return null;
      args.set(attr.key,{key,value});
    }
    const sites=sourceTypedElementSites(compiled,id);
    if(sites.status!=="ready")return null;
    // The listing path has no editable construction span. It uses only
    // already published compiler-owned typed sites and authored attributes.
    return {construction,nameSpan:null,args,compiled,logical,statement,index,id,listing:true,
      moduleDefinitionId:sites.moduleDefinitionId,scalar:sites.scalar,geometry:sites.geometry};
  }
  const begin = statement.keywordSpan.start;
  const parsed = parseDslCallStatement(logical.slice(begin));
  const call = parsed.statement;
  if (!call || parsed.diagnostics.length || !call.constructionSpan ||call.construction!==statement.construction||
      (call.construction !== "coordinate" && call.construction !== "offset" && call.construction !== "polar")) return null;
  const adjust = ({ start, end }: DslSpan) => ({ start: start + begin, end: end + begin });
  const args = new Map<string, Argument>();
  for (const arg of call.args) {
    if (!arg.key || !arg.keySpan || args.has(arg.key)) return null;
    const owner=statement.attrs.filter(attr=>attr.key===arg.key);
    const key=adjust(arg.keySpan),value=adjust(arg.valueSpan);
    if(owner.length!==1||owner[0]!.keyStart!==key.start||owner[0]!.valueStart!==value.start||
      owner[0]!.valueEnd!==value.end||owner[0]!.value!==logical.slice(value.start,value.end)||
      !exactAuthoredValuePhysicalSpan(compiled.spans,statement,value,owner[0]!.value,owner[0]!.physicalSpan))return null;
    args.set(arg.key, { key, value });
  }
  const sites=sourceTypedElementSites(compiled,id);
  if(sites.status!=="ready")return null;
  return { construction: call.construction, nameSpan: adjust(call.constructionSpan), args, compiled, logical, statement, index, id,
    moduleDefinitionId:sites.moduleDefinitionId,scalar:sites.scalar,geometry:sites.geometry };
};

type SourceTarget = ModuleGeometryPropertySourceTarget | ModuleGeometrySourceTarget;
const sourcePointKey = (target: SourceTarget): string | null => {
  if ("pointKey" in target && target.pointKey) return target.pointKey;
  // Some source geometry queries keep the endpoint together with the
  // canonical property. The geometry reference resolves it as a point key.
  if (target.kind === "sourceGeometryProperty" || target.kind === "parameterProperty" ||
      target.kind === "deferredModuleExportProperty") {
    return /^(start|end|center)(?:Point)?\.[xy]$/.exec(target.property)?.[1] ?? null;
  }
  return null;
};
/** Cheap eligibility common to the listed inverse and the plan. The
 * planner still proves authored spelling, exact target and runtime identity. */
const supportsCoordinateBase = (target: SourceTarget, moduleDefinitionId: string | null): boolean => {
  const slot = sourcePointKey(target);
  switch (target.kind) {
    case "sourceGeometry": case "sourceGeometryProperty":
      return target.category === "point" || !!slot;
    case "parameter": case "parameterProperty":
      return (target.geometryKind === "point" || !!slot) && target.definitionStatementId === moduleDefinitionId;
    case "geometryValue": case "geometryValueProperty":
      return target.declaredInterfaceType === "point" && !slot;
    case "deferredModuleExport": case "deferredModuleExportProperty":
      return true;
    case "forGroupOccurrence": case "forGroupOccurrenceProperty":
    case "collectionIndex": case "geometryCollectionIndexProperty":
      return !moduleDefinitionId && !slot;
    default:
      return false;
  }
};

const geometryKey = (call: PointCall, target: SourceTarget, spelling: string, axis?: Axis): Pick<PointBase, "key" | "index" | "indexed" | "runtimeAnchor" | "runtimeValueAnchor"> | null => {
  if (!supportsCoordinateBase(target, call.moduleDefinitionId)) return null;
  const slot = sourcePointKey(target);
  const path = "stagePath" in target ? stage(target.stagePath) : stage();
  switch (target.kind) {
    case "sourceGeometryProperty": case "sourceGeometry": {
      const id = call.compiled.statementMap.elementIdByStatementIndex.get(target.statementIndex);
      return { index: target.statementIndex, ...(id ? { runtimeAnchor: { id, path } } : {}),
        key: comparable(["source", target.identity ?? target.statementId, slot, path]) };
    }
    case "parameterProperty": case "parameter": {
      const analysis = call.compiled.moduleSemanticAnalysis ?? call.compiled.sourceSemanticAnalysis;
      const definition = analysis?.definitionsByStatementId.get(target.definitionStatementId);
      const parameter = definition?.parameters[target.parameterIndex];
      if (!definition || !parameter || parameter.parameterIndex !== target.parameterIndex ||
          (target.definitionIdentity && comparable(definition.identity) !== comparable(target.definitionIdentity))) return null;
      // Some property sites are emitted unqualified; compare their actual
      // enclosing definition's canonical document + statement identity.
      return { index: null, key: comparable(["parameter", definition.identity ?? definition.statementId,
        parameter.parameterIndex, slot, path]) };
    }
    case "geometryValueProperty": case "geometryValue": {
      const parsed = parseDslSourceReference(spelling);
      const namespace = call.compiled.sourceLexicalNamespace;
      const analysis = call.compiled.moduleSemanticAnalysis ?? call.compiled.sourceSemanticAnalysis;
      if (parsed.kind !== "valid" || !namespace || !analysis) return null;
      const lexical = resolveSourceLexicalPath(namespace, call.index, parsed.reference.path);
      if (lexical.kind !== "resolved") return null;
      const authored = analysis.geometryValuesByStatementId.get(lexical.declaration.statementId);
      if (!authored || authored.declaredInterfaceType !== "point") return null;
      // Scalar lowering may report the backing point. Accept it only by
      // walking this exact immutable declaration's compiler-proven aliases.
      let backing = authored;
      const seen = new Set<string>();
      while (backing.statementId !== target.statementId) {
        if (target.kind !== "geometryValueProperty" || seen.has(backing.statementId)) return null;
        seen.add(backing.statementId);
        const alias = backing.initializer;
        if (alias?.resolution !== "resolved" || alias.target?.kind !== "geometryValue") return null;
        const next = analysis.geometryValuesByStatementId.get(alias.target.statementId);
        if (!next || next.declaredInterfaceType !== "point") return null;
        backing = next;
      }
      return { index: authored.statementIndex, key: comparable(["value", authored.identity ?? authored.statementId,
        authored.ownerModuleDefinitionStatementId, path]) };
    }
    case "deferredModuleExportProperty": case "deferredModuleExport": {
      const member = moduleSourceTargetForDeferredGeometry(call.compiled, target);
      if (!member) return null;
      const runtime = call.compiled.moduleGeometryRuntime?.resolveBuiltinTarget(
        { ...target, kind: "deferredModuleExport", expectedGeometryKind: "point",
          ...(slot ? { pointKey: slot } : {}) }, [], "point");
      if (runtime?.geometryType !== "point" || (runtime.kind !== "drawable" && runtime.kind !== "geometryValue") ||
          (runtime.pointKey ?? null) !== slot) return null;
      const runtimeAnchor = runtime.kind === "drawable" ? { id: runtime.elementId, path: stage(runtime.stagePath) } : undefined;
      return { index: target.instanceStatementIndex, ...(runtimeAnchor ? { runtimeAnchor } : {}),
        ...(runtime.kind === "geometryValue" ? { runtimeValueAnchor: geometryValueOccurrenceKey(runtime.occurrence) } : {}),
        key: comparable(["export", target.instanceIdentity ?? target.instanceStatementId, member, slot, runtime]) };
    }
    case "forGroupOccurrenceProperty": case "forGroupOccurrence":
    case "geometryCollectionIndexProperty": case "collectionIndex": {
      const id = call.compiled.statementMap.elementIdByStatementIndex.get(call.index);
      if (!id) return null;
      const collection = target.kind === "geometryCollectionIndexProperty" || target.kind === "collectionIndex";
      const owner = collection ? target.collectionValueId : target.statementId;
      let index: TypedScalarExpression | null | undefined;
      if (axis) {
        const typed = call.compiled.numericBindings?.get(`${call.index}:${axis}`)?.typedExpression;
        if (!typed) return null;
        const ungroup = (node: TypedScalarExpression): TypedScalarExpression =>
          node.kind === "group" ? ungroup(node.expression) : node;
        const top = ungroup(typed);
        const base = top.kind === "binary" && (top.operator === "+" || top.operator === "-") ? ungroup(top.left) : top;
        if (base.kind !== "geometryProperty" || base.property !== axis) return null;
        if (collection) {
          const property = base.geometryCollectionPropertyArgument?.target;
          if (property?.kind !== "geometryCollectionIndex" || property.collectionValueId !== owner ||
              property.geometryType !== "point") return null;
          index = property.index;
        } else {
          if (base.forGroupOccurrenceTemplateElementId !== owner) return null;
          index = base.forGroupOccurrenceIndex;
        }
      } else {
        const input = call.compiled.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(id)?.get("fromPoint");
        if (!input || !("kind" in input)) return null;
        if (collection) {
          if (input.kind !== "collectionIndex" || input.collectionValueId !== owner) return null;
        } else if (input.kind !== "forGroupOccurrence" || input.templateElementId !== owner || input.geometryType !== "point") return null;
        index = input.index;
      }
      if (!index || index.type?.kind !== "number") return null;
      const indexed: IndexedPoint = { kind: collection ? "collection" : "iteration", expression: index, path,
        ...(collection ? {} : { template: owner }) };
      return { index: collection ? null : target.statementIndex, indexed,
        key: comparable([indexed.kind, owner, typedIndexKey(index), path]) };
    }
    default: return null;
  }
};

const pointBaseOfAxis = (call: PointCall, key: Axis, left: ScalarExpressionAst): PointBase | null => {
  const authored = referenceRoles(call.compiled);
  if (left.kind !== (authored ? "referenceAccess" : "geometryProperty")) return null;
  const matches = call.scalar.filter(site => site.parameterKey === key).flatMap(site =>
    site.expression.geometryProperties.filter(property => equalSpans(property.span, left.span)));
  const property = matches[0];
  if (matches.length !== 1 || !property?.target || (property.resolution !== "resolved" && property.resolution !== "deferred") ||
      property.type?.kind !== "number") return null;
  const written = call.logical.slice(left.span.start, left.span.end);
  const pointKey = sourcePointKey(property.target);
  let spelling: string;
  if (left.kind === "referenceAccess") {
    const axis = left.postfix.at(-1);
    if (axis?.kind !== "geometry" || axis.optional || axis.name !== key) return null;
    spelling = call.logical.slice(left.span.start, axis.markerRange.start).trimEnd();
    if (pointKey === "center" && spelling.endsWith("#centerPoint")) spelling = spelling.slice(0, -"Point".length);
    const point = parseDslAuthoredGeometryOperandReference(spelling);
    if ((point?.property ?? null) !== pointKey) return null;
  } else {
    if (!written.endsWith("." + key)) return null;
    spelling = written.slice(0, -2);
    if (pointKey === "start" || pointKey === "end" || pointKey === "center") {
      if (!spelling.endsWith("." + pointKey + "Point")) return null;
      spelling = spelling.slice(0, -"Point".length);
    } else if (pointKey) return null;
  }
  const target = geometryKey(call, property.target, spelling, key);
  return target && acceptsPointSpelling(call, spelling) ? { ...target, spelling, target: property.target } : null;
};

const termIdentities = (call: PointCall, key: string, span: DslSpan) => {
  const sites = call.scalar.filter(site => site.parameterKey === key);
  if (sites.length > 1) return null;
  const site = sites[0];
  if (!site) return [];
  const typed = site.expression;
  if (typed.type?.kind !== "number" || typed.localArgumentOccurrences?.size) return null;
  const references = [...typed.references, ...typed.geometryProperties].filter(reference => inside(span, reference.span));
  if (references.some(reference => !reference.target || !["resolved", "deferred"].includes(reference.resolution))) return null;
  return references.map(reference => comparable(reference.target)).sort();
};

const termFor = (call: PointCall, key: string, ast: ScalarExpressionAst, sign: "+" | "-"): Term | null => {
  const identities = termIdentities(call, key, ast.span);
  if (!identities) return null;
  return { sign, text: call.logical.slice(ast.span.start, ast.span.end), wrapped: ast.kind === "group",
    syntax: unwrap(ast), identities };
};
export const pointConversionNumericDefault=(construction:PointCall["construction"],key:string):number|undefined=>{
  const spec=constructionFor("point",construction),arg=spec?.args.find(arg=>arg.arg===key);
  if(!spec||!arg||arg.required)return undefined;
  // The compiler creates the same canonical element seed before binding
  // authored inputs. Use that default, not a guessed evaluated coordinate.
  const seed=createCadElement(spec.elementType,[],{createId:()=> "point-conversion-default"});
  const value=(seed as unknown as Record<string,unknown>)[arg.parameterKey??arg.arg];
  return typeof value==="number"&&Number.isFinite(value)?value:undefined;
};

const implicitPointNumericArgument=(call:PointCall,key:string)=>call.args.has(key)?undefined:pointConversionNumericDefault(call.construction,key);

const offsetTerm = (call: PointCall, key: string, ast: ScalarExpressionAst | null): Term | null => {
  if (!ast){
    const value=implicitPointNumericArgument(call,key);
    return value===undefined?null:literalTerm(value);
  }
  // A leading, directly attached offset minus becomes the coordinate's
  // outer subtraction. Never strip a second minus or a group in its operand.
  return ast.kind === "unary" && ast.operator === "-" &&
    call.logical.slice(ast.span.start, ast.operand.span.start) === "-"
    ? termFor(call, key, ast.operand, "-") : termFor(call, key, ast, "+");
};
const bareAxisZero: Term = { sign: "+", text: "0", wrapped: false, syntax: null, identities: [] };

// Copying an axis differs from adding +0 at -0. Only admit the bare-axis
// spelling when the compiler-resolved ordinary root point is a literal
// coordinate with no transformation route. Runtime agreement today does
// not prove the sign for a live scalar, parameter, or materialized anchor.
const bareAxisCanAddZero = (call: PointCall, base: PointBase, axis: Axis): boolean => {
  const doc = call.compiled;
  if (base.target.kind !== "sourceGeometryProperty" || base.index === null || sourcePointKey(base.target) ||
      call.moduleDefinitionId || !base.runtimeAnchor || comparable(base.runtimeAnchor.path) !== comparable(stage())) return false;
  const context = doc.moduleRuntimeContext;
  const identity = base.target.identity;
  if (context && (!context.valid || !context.graph.valid ||
      context.graph.rootSource.normalizedSource !== doc.spans.sourceMap.source ||
      context.graph.rootSource.sourceRevision !== doc.spans.sourceMap.sourceRevision)) return false;
  if (identity && (identity.documentId !== context?.rootDocumentId ||
      identity.localIdentity !== base.target.statementId)) return false;

  const anchorId = base.runtimeAnchor.id;
  const selectedOwner = sourceOwnerForRuntimeElementId(doc, anchorId);
  if (selectedOwner?.kind !== "ordinary" || selectedOwner.sourceStatementIndex !== base.index ||
      selectedOwner.sourceStatementId !== base.target.statementId ||
      doc.document.elements.find(element => element.id === anchorId)?.type !== "freePoint") return false;
  // Inspect the selected owner in authored and materialized recipes, not the
  // presence of unrelated imports, Module declarations, or transformations.
  if ([doc.transformationRecipes, doc.runtimeTransformationRecipes, doc.document.transformationRecipes].some(recipes =>
    recipes?.some(recipe => recipe.targets.some(target => target.ownerId === anchorId)))) return false;
  const owner = functionCall(doc, base.index,call.listing);
  if (!owner || owner.statement.enclosing || owner.construction !== "coordinate") return false;
  if(!owner.args.has(axis)){
    const value=implicitPointNumericArgument(owner,axis);
    return value!==undefined&&!Object.is(value,-0);
  }
  const ast = expression(owner, axis);
  const literal = ast && unwrap(ast);
  return literal?.kind === "numberLiteral" && Number.isFinite(literal.value) && !Object.is(literal.value, -0);
};

const axisOfCoordinate = (call: PointCall, key: Axis) => {
  const parsed = expression(call, key);
  if (!parsed) return null;
  const ast = unwrap(parsed);
  const hasDelta = ast.kind === "binary" && (ast.operator === "+" || ast.operator === "-");
  const base = pointBaseOfAxis(call, key, hasDelta ? unwrap(ast.left) : ast);
  const term = hasDelta ? termFor(call, key, ast.right, ast.operator as "+" | "-") :
    base && bareAxisCanAddZero(call, base, key) ? bareAxisZero : null;
  return base && term ? { base, term } : null;
};

const offsetReference = (geometry: readonly ModuleGeometryReferenceSite[]) => {
  const sites = geometry.filter(entry => entry.parameterKey === "fromPoint" && !entry.runtimeOnly);
  const ref = sites[0]?.reference;
  return sites.length === 1 && ref?.target && ["resolved", "deferred"].includes(ref.resolution)
    ? { reference: ref, target: ref.target } : null;
};

const offsetBase = (call: PointCall) => {
  const input = offsetReference(call.geometry);
  const arg = call.args.get("from");
  if (!input || !arg) return null;
  const { target } = input;
  const spelling = call.logical.slice(arg.value.start, arg.value.end);
  const part = geometryKey(call, target, spelling);
  if (!part || !acceptsPointSpelling(call, spelling)) return null;
  const pointKey = "pointKey" in target ? target.pointKey : undefined;
  const authored = referenceRoles(call.compiled);
  const authoredPointKey = authored ? parseDslAuthoredGeometryOperandReference(spelling)?.property ?? null : null;
  const axisSpelling = authored
    ? authoredPointKey !== (pointKey ?? null) ? null : pointKey === "center" ? spelling + "Point" : spelling
    : pointKey && ["start", "end", "center"].includes(pointKey) && spelling.endsWith("." + pointKey)
      ? spelling + "Point" : pointKey ? null : spelling;
  return axisSpelling?{base:{...part,spelling,target},axisSpelling}:null;
};

const offsetInputs = (call:PointCall)=>{
  const base=offsetBase(call);
  if(!base)return null;
  const dx = expression(call, "dx");
  const dy = expression(call, "dy");
  const x = offsetTerm(call, "dx", dx);
  const y = offsetTerm(call, "dy", dy);
  return x&&y?{...base,x,y}:null;
};

const sameTerm = (a: Term, b: Term): boolean => {
  const key = (term: Term) => {
    const node = term.syntax;
    if (node === null || (node.kind === "numberLiteral" && Object.is(node.value, 0) &&
        term.sign === "+" && !term.identities.length && term.text === "0")) return null;
    return term.sign === "+" && node.kind === "unary" && node.operator === "-"
      ? ["-", comparable(unwrap(node.operand)), term.identities]
      : [term.sign, comparable(node), term.identities];
  };
  return comparable(key(a)) === comparable(key(b));
};

const needsGroup = (term: Term, operator: "negate" | "axis") => {
  if (term.wrapped || !term.syntax) return false;
  const node = term.syntax;
  if (node.kind === "valueIf" || node.kind === "valueMatch") return true;
  if (node.kind !== "binary") return operator === "negate" && node.kind === "unary";
  return operator === "negate" || !["*", "/", "%", "^"].includes(node.operator);
};
const formattedTerm = (term: Term, operator: "negate" | "axis") =>
  needsGroup(term, operator) ? "(" + term.text + ")" : term.text;
const signed = (term: Term) => term.sign === "+" ? term.text : "-" + formattedTerm(term, "negate");
const withAxis = (base: string, axis: Axis, term: Term, marker: "." | "#"): string => term.syntax === null
  ? base + marker + axis
  : base + marker + axis + (term.sign === "+" ? " + " : " - ") + formattedTerm(term, "axis");

const editsFor = (
  source: SourceSnapshot, compiled: LastGoodDslDocument, call: PointCall,
  relative: {base:Pick<PointBase,"spelling">;x:Term;y:Term;axisSpelling?:string},destination:PointCall["construction"],polar?:NonNullable<CoordinateOffsetConversionPlan["pointPolar"]>
): CoordinateOffsetEdit[] | null => {
  const text = source.normalizedSource;
  const edits: CoordinateOffsetEdit[] = [];
  const add = (span: DslSpan, newText: string | ((from: number) => string)): boolean => {
    const physical = exactPhysicalSpan(compiled.spans, call.statement, span);
    const piece = physical?.segments.length === 1 && physical.sourceRevision === source.sourceRevision
      ? physical.segments[0] : null;
    const expectedText = call.logical.slice(span.start, span.end);
    if (!piece || text.slice(piece.from, piece.to) !== expectedText || !expectedText) return false;
    edits.push({ from: piece.from, to: piece.to, expectedText,
      newText: typeof newText === "string" ? newText : newText(piece.from) });
    return true;
  };
  const coordinate=call.construction==="coordinate",axisSpelling=relative.axisSpelling;
  if(!call.nameSpan||!add(call.nameSpan,destination))return null;
  const valueFor=(axis:Axis)=>destination==="polar"&&polar?formatPolarConversionNumber(axis==="x"?polar.angle:polar.distance):signed(relative[axis]);
  const keyFor=(axis:Axis)=>destination==="polar"?(axis==="x"?"angle":"distance"):destination==="offset"?"d"+axis:axis;
  const sourceKey=(axis:Axis)=>coordinate?axis:call.construction==="polar"?(axis==="x"?"angle":"distance"):"d"+axis;
  if (coordinate) {
    const axes=["x","y"] as const;
    const existing=axes.flatMap(axis=>{
      const arg=call.args.get(axis);return arg?[{axis,arg}]:[];
    }).sort((a,b)=>a.arg.key.start-b.arg.key.start);
    const missing=axes.filter(axis=>!call.args.has(axis)).map(axis=>keyFor(axis)+": "+valueFor(axis));
    const baseArgument="from: "+relative.base.spelling;
    if(!existing.length){
      let open=call.nameSpan.end;
      while(/\s/.test(call.logical[open]??""))open++;
      if(call.logical[open]!=="("||!add({start:open,end:open+1},
        "("+[baseArgument,...missing].join(", ")+(call.args.size?", ":"")))return null;
    }else{
      for(const [index,{axis,arg}] of existing.entries()){
        const keyPiece=exactPhysicalSpan(compiled.spans,call.statement,arg.key)?.segments;
        if(keyPiece?.length!==1)return null;
        const start=keyPiece[0]!.from,prefix=text.slice(text.lastIndexOf("\n",start-1)+1,start);
        const multiline=/^[ \t]+$/.test(prefix),separator=multiline?",\n"+prefix:", ";
        const inserted=index===0?[baseArgument,...(multiline?missing:[])].join(separator)+separator:"";
        // A trailing line comment still annotates the rewritten input.
        if(!add(arg.key,inserted+keyFor(axis))||
          !add(arg.value,valueFor(axis)+(!multiline&&index===existing.length-1&&missing.length?separator+missing.join(separator):"")))return null;
      }
    }
  } else if(destination!=="coordinate"){
    const missing:string[]=[];
    for(const axis of ["x","y"] as const){
      const arg=call.args.get(sourceKey(axis));
      if(!arg)missing.push(keyFor(axis)+": "+valueFor(axis));
      else if(!add(arg.key,keyFor(axis))||!add(arg.value,valueFor(axis)))return null;
    }
    if(missing.length){
      const from=call.args.get("from");
      const keyPiece=from&&exactPhysicalSpan(compiled.spans,call.statement,from.key)?.segments;
      if(!from||keyPiece?.length!==1||from.value.end<=from.value.start)return null;
      const keyStart=keyPiece[0]!.from,prefix=text.slice(text.lastIndexOf("\n",keyStart-1)+1,keyStart);
      const multiline=/^[ \t]+$/.test(prefix),separator=multiline?",\n"+prefix:", ";
      const final={start:from.value.end-1,end:from.value.end};
      if(multiline){
        if(!add(from.key,missing.join(separator)+separator+"from"))return null;
      }else if(!add(final,call.logical.slice(final.start,final.end)+separator+missing.join(separator)))return null;
    }
  } else {
    const from = call.args.get("from");
    if (!from || !axisSpelling) return null;
    const missing: string[] = [];
    for (const axis of ["x", "y"] as const) {
      const arg=call.args.get(sourceKey(axis));
      const value = withAxis(axisSpelling, axis, relative[axis], referenceRoles(compiled) ? "#" : ".");
      if (!arg) missing.push(axis + ": " + value);
      else if (!add(arg.key, axis) || !add(arg.value, value)) return null;
    }
    const full = { start: from.key.start, end: from.value.end };
    if (missing.length) {
      if (!add(full, missing.join(", "))) return null;
    } else {
      const following = call.logical.slice(full.end).match(/^\s*,/);
      const before = call.logical.slice(0, full.start).match(/,\s*$/);
      const separator = following
        ? full.end + following[0].length - 1 : before ? before.index : undefined;
      // Remove only the authoritatively adjacent comma. Whitespace and comments
      // outside the removed slot are not reformatted.
      if (separator === undefined || !add(full, "") ||
          !add({ start: separator, end: separator + 1 }, "")) return null;
    }
  }
  edits.sort((a, b) => a.from - b.from);
  return edits.every((edit, index) => index === 0 || edits[index - 1]!.to <= edit.from) ? edits : null;
};

const rewrite = (text: string, edits: readonly CoordinateOffsetEdit[]) =>
  edits.reduceRight((source, edit) => source.slice(0, edit.from) + edit.newText + source.slice(edit.to), text);

const projectRange = (from: number, to: number, edits: readonly CoordinateOffsetEdit[]) => {
  let delta = 0;
  for (const edit of edits) {
    if (edit.from >= to) break;
    if (edit.to > from) return null;
    delta += edit.newText.length - edit.expectedText.length;
  }
  return { from: from + delta, to: to + delta };
};

const isLastGood = (compiled: CompiledDslDocument | null): compiled is LastGoodDslDocument =>
  !!compiled?.document && !!compiled.statementMap?.statementIdByStatementIndex && compiled.majorVersion === 1;

// A scalar export seed and its local declaration share a runtime binding.
// Compare both owners, accepting only the compiler's two exact catalog forms.
const scalarExportEndpointKey = (compiled: LastGoodDslDocument) => {
  const analysis = compiled.moduleSemanticAnalysis;
  const context = compiled.moduleRuntimeContext;
  const owners = new Map<string, { local: [string, number]; published: [string, number] }>();
  for (const instance of analysis?.instances ?? []) {
    if (instance.callerModuleDefinitionStatementId !== null || !instance.callee) continue;
    const definition = context?.definitionFor(instance.callee.definitionIdentity)
      ?? analysis?.definitionsByStatementId.get(instance.callee.definitionStatementId);
    if (!definition) continue;
    const path = context?.runtimePathForInstance([], instance) ?? [instance.statementId];
    for (const member of definition.exports) {
      if (member.kind !== "scalar") continue;
      const identity=moduleScalarExportBindingIdentityFor(path,definition,member);
      if(!identity)continue;
      const parameter=identity.parameterIndex===undefined?undefined:definition.parameters.find(item=>item.parameterIndex===identity.parameterIndex);
      owners.set(identity.bindingId, {
        local: parameter?[parameter.name,instance.statementIndex]:[member.name, member.exportedStatementIndex],
        published: [`${instance.name}::${member.name}`, instance.statementIndex]
      });
    }
  }
  return (endpoint: TypedDependencyEdge["to"]) => {
    if (endpoint.kind !== "binding") return endpoint;
    const owner = owners.get(endpoint.id);
    const binding = compiled.bindingAnalysis?.catalog.bindingsById.get(endpoint.id);
    if (!owner || binding?.name !== endpoint.name || binding.statementIndex !== endpoint.statementIndex ||
        ![owner.local, owner.published].some(([name, index]) => name === endpoint.name && index === endpoint.statementIndex))
      return endpoint;
    return { kind: endpoint.kind, id: endpoint.id, ...owner };
  };
};

const graphShape = (compiled: LastGoodDslDocument, owner: number, counterpart: number, coordinate: boolean, runtimeAnchor?: { id: string; path: readonly string[] }) => {
  const graph = compiled.typedDependencyGraph;
  if (!graph || graph.cycles.length) return null;
  const endpointKey = scalarExportEndpointKey(compiled);
  const removed: TypedDependencyEdge[] = [];
  const kept: string[] = [];
  for (const edge of graph.edges) {
    if (edge.from.kind === "element" && edge.from.statementIndex === owner &&
        edge.to.kind === "geometry-stage" && (runtimeAnchor ? edge.to.ownerId === runtimeAnchor.id &&
          comparable(edge.to.stagePath) === comparable(runtimeAnchor.path) :
          edge.to.statementIndex === counterpart && edge.to.stagePath.join(".") === "final") &&
        (edge.kind === "geometry-property" || (!coordinate && edge.kind === "geometry")) &&
        !edge.reason && (edge.requiredness ?? "required") === "required" && !edge.activation) {
      removed.push(edge);
    } else {
      kept.push(comparable({ kind: edge.kind, from: endpointKey(edge.from), to: endpointKey(edge.to), reason: edge.reason,
        requiredness: edge.requiredness ?? "required", activation: edge.activation }));
    }
  }
  // Scalar property reads of the two axes can canonicalize to one identical
  // geometry-stage edge. The source semantic proof still requires both axes.
  // A retained delta can itself read this base. Its independently checked
  // scalar AST and resolved references prove that exact role even if the
  // graph deduplicates it with an axis property edge.
  return removed.some(edge => edge.kind === (coordinate ? "geometry-property" : "geometry"))
    ? { kept: kept.sort(), removed: [...new Set(removed.map(edge => comparable([edge.from, edge.to])))] } : null;
};

// Materialized graph endpoints belong to the execution rows, whose indices
// differ from authored Source indices. Compare instance-specific endpoint
// pairs, not same-spelled declarations or points at equal coordinates.
const graphForModulePoint = (document: LastGoodDslDocument, call: PointCall, base: PointBase) => {
  const graph = document.typedDependencyGraph;
  if (graph?.cycles.length) return null;
  if (base.target.kind !== "sourceGeometryProperty" && base.target.kind !== "sourceGeometry" &&
      base.target.kind !== "parameterProperty" && base.target.kind !== "parameter" &&
      base.target.kind !== "geometryValueProperty" && base.target.kind !== "geometryValue") return null;
  const rows = document.moduleMaterialization?.executionStatements ?? [];
  const targets = rows.filter(row => row.sourceStatementId === call.id && row.instancePath.length > 0);
  if (targets.length && !graph) return null;
  const pairs = new Map<string, { id: string; path: readonly string[] }>();
  const valuePairs = new Map<string, string>();
  if (base.target.kind === "sourceGeometryProperty" || base.target.kind === "sourceGeometry") {
    const declaredId = base.target.statementId;
    for (const target of targets) {
      const anchor = rows.filter(row => row.sourceStatementId === declaredId &&
        comparable(row.runtimeInstancePath ?? row.instancePath) === comparable(target.runtimeInstancePath ?? target.instancePath));
      if (anchor.length !== 1) return null;
      pairs.set(target.runtimeElementId, { id: anchor[0]!.runtimeElementId, path:
        "stagePath" in base.target ? stage(base.target.stagePath) : stage() });
    }
  } else if (base.target.kind === "parameterProperty" || base.target.kind === "parameter") {
    const slot = sourcePointKey(base.target);
    for (const target of targets) {
      // Runtime endpoints prove the graph only; the Source proof remains the
      // exact parameter slot and is never replaced with the caller's point.
      const runtime = document.moduleGeometryRuntime?.resolveBuiltinTarget({
        ...base.target, kind: "parameter", ...(slot ? { pointKey: slot } : {})
      }, target.runtimeInstancePath ?? target.instancePath, "point");
      if (runtime?.kind === "drawable") {
        if ((runtime.pointKey ?? null) !== slot) return null;
        pairs.set(target.runtimeElementId, { id: runtime.elementId, path: stage(runtime.stagePath) });
      } else if (runtime?.kind === "geometryValue") {
        if ((runtime.pointKey ?? null) !== slot) return null;
        valuePairs.set(target.runtimeElementId, geometryValueOccurrenceKey(runtime.occurrence));
      }
    }
  } else {
    // A Module-local value alias lowers to its exact backing occurrence.
    // Walk compiler-resolved alias links, not the current coordinates.
    const analysis = document.moduleSemanticAnalysis;
    let value = analysis?.geometryValuesByStatementId.get(base.target.statementId);
    const seen = new Set<string>();
    while (value?.initializer?.target?.kind === "geometryValue" && value.initializer.resolution === "resolved") {
      if (seen.has(value.statementId)) return null;
      seen.add(value.statementId);
      value = analysis?.geometryValuesByStatementId.get(value.initializer.target.statementId);
    }
    if (!value) return null;
    for (const target of targets) {
      const runtime = document.moduleGeometryRuntime?.resolveBuiltinTarget({
        kind: "geometryValue", statementId: value.statementId, statementIndex: value.statementIndex,
        declaredInterfaceType: value.declaredInterfaceType, backingTarget: value.backingTarget,
        ownerModuleDefinitionStatementId: value.ownerModuleDefinitionStatementId,
        ownerModuleDefinitionStatementIndex: value.ownerModuleDefinitionStatementIndex,
        ...(value.identity ? {identity:value.identity} : {})
      }, target.runtimeInstancePath ?? target.instancePath, "point");
      if (runtime?.kind === "geometryValue") {
        valuePairs.set(target.runtimeElementId, geometryValueOccurrenceKey(runtime.occurrence));
      } else if (runtime?.kind === "drawable") {
        pairs.set(target.runtimeElementId, {id:runtime.elementId,path:stage(runtime.stagePath)});
      } else return null;
    }
  }
  const seen = new Set<string>();
  const edges = (graph?.edges ?? []).map(edge => {
    const exactOwner = pairs.get(edge.from.id);
    const selectedProperty = exactOwner !== undefined && edge.from.kind === "element" &&
      edge.to.kind === "geometry-stage" && edge.to.ownerId === exactOwner.id &&
      comparable(edge.to.stagePath) === comparable(exactOwner.path) &&
      (edge.kind === "geometry-property" || (call.construction !== "coordinate" && edge.kind === "geometry")) &&
      !edge.reason && !edge.activation && (edge.requiredness ?? "required") === "required";
    const selectedValue = edge.from.kind === "element" && edge.to.kind === "geometry-value" &&
      valuePairs.get(edge.from.id) === edge.to.id &&
      edge.kind === (call.construction === "coordinate" ? "geometry-property" : "geometry") &&
      !edge.reason && !edge.activation && (edge.requiredness ?? "required") === "required";
    if (selectedProperty || selectedValue) seen.add(edge.from.id);
    return comparable({ kind: selectedProperty || selectedValue ? "proved-coordinate-anchor" : edge.kind,
      from: edge.from, to: edge.to, reason: edge.reason, requiredness: edge.requiredness ?? "required", activation: edge.activation });
  }).sort();
  return seen.size === pairs.size + valuePairs.size ? { targets: targets.map(row => row.runtimeElementId).sort(), edges } : null;
};

const indexedGraphShape = (call: PointCall, base: IndexedPoint) => {
  const graph = call.compiled.typedDependencyGraph;
  const owner = call.compiled.statementMap.elementIdByStatementIndex.get(call.index);
  if (!graph || graph.cycles.length || !owner) return null;
  const bindings = new Set<string>();
  const visit = (node: TypedScalarExpression): boolean => {
    switch (node.kind) {
      case "numberLiteral": return true;
      case "reference": if (!node.bindingId) return false; bindings.add(node.bindingId); return true;
      case "group": return visit(node.expression);
      case "unary": return visit(node.operand);
      case "binary": return visit(node.left) && visit(node.right);
      default: return false;
    }
  };
  if (!visit(base.expression)) return null;
  const seen = new Set<string>();
  let iterationEdge = false;
  const retained: string[] = [];
  for (const edge of graph.edges) {
    if (edge.from.kind === "element" && edge.from.id === owner &&
        !edge.activation && !edge.reason && (edge.requiredness ?? "required") === "required") {
      // Both indexed forms retain an explicit read of the compiler-resolved
      // index binding. Coordinate axes may lower to numeric reads while the
      // equivalent geometry input lowers to an initializer. Accept only the
      // exact binding identities already proved by the source index AST.
      if(edge.to.kind==="binding"&&bindings.has(edge.to.id)&&
        (call.construction==="coordinate"?(edge.kind==="numeric-expression"||
          (base.kind==="collection"&&edge.kind==="initializer")):edge.kind==="initializer")){
        if(call.construction!=="coordinate"||edge.kind==="numeric-expression")seen.add(edge.to.id);
        continue;
      }
      if (call.construction !== "coordinate" && base.kind === "iteration" && edge.kind === "geometry" &&
          edge.to.kind === "geometry-stage" && edge.to.ownerId === base.template &&
          comparable(edge.to.stagePath) === comparable(base.path)) {
        iterationEdge = true;
        continue;
      }
    }
    retained.push(comparable({ kind: edge.kind, from: edge.from, to: edge.to, reason: edge.reason,
      requiredness: edge.requiredness ?? "required", activation: edge.activation }));
  }
  if (seen.size !== bindings.size) return null;
  if (call.construction !== "coordinate" && base.kind === "iteration" && !iterationEdge) return null;
  return retained.sort();
};

const affectedClosure = (document: LastGoodDslDocument, target: number) => {
  const affected = new Set([target]);
  const edges = document.typedDependencyGraph?.edges ?? [];
  for (;;) {
    const count = affected.size;
    for (const edge of edges) if (affected.has(edge.to.statementIndex)) affected.add(edge.from.statementIndex);
    if (affected.size === count) return affected;
  }
};

const diagnosticKeys = (document: LastGoodDslDocument, affected: ReadonlySet<number>, edits: readonly CoordinateOffsetEdit[]) => {
  const keys: string[] = [];
  for (const item of [...document.diagnostics, ...document.bindingIssueDiagnostics ?? []]) {
    if (!item.physicalSpan?.segments.length) return null;
    const segments = item.physicalSpan.segments;
    const owners = document.statements.flatMap((statement, index) =>
      segments.every(seg => statement.physicalSpan.segments.some(site => site.from <= seg.from && site.to >= seg.to)) ? [index] : []);
    if (owners.length !== 1 || affected.has(owners[0]!)) return null;
    const ranges = segments.map(seg => projectRange(seg.from, seg.to, edits));
    if (ranges.some(range => range === null)) return null;
    keys.push(comparable([owners[0], ranges, item.code, item.severity, item.message, item.presentation, item.bindingId, item.elementId]));
  }
  return keys.sort();
};

const outputKeys = (document: LastGoodDslDocument, edits: readonly CoordinateOffsetEdit[]) => {
  const project = <T extends { layers: { sourceSpan?: { start: number; end: number } }[] }>(rows: readonly T[]) => rows.map(row => ({
    ...row, layers: row.layers.map(layer => {
      if (!layer.sourceSpan) return layer;
      const range = projectRange(layer.sourceSpan.start, layer.sourceSpan.end, edits);
      return { ...layer, sourceSpan: range && { start: range.from, end: range.to } };
    })
  }));
  return JSON.stringify([document.document.layouts, project(document.document.printOutputs), project(document.document.svgOutputs),
    [...document.layoutIdsByStatementIndex ?? []], [...document.outputIdsByStatementIndex ?? []]]);
};

const hasRetiredInputConsumer = (document: LastGoodDslDocument, intervals: readonly { from: number; to: number }[]) =>
  !!intervals.length && [...document.numericConstructionInputReferences?.values() ?? []].some(ref => intervals.some(range =>
    range.from === ref.declarationRange.from && range.to === ref.declarationRange.to));

const usesRetiredInputs = (document: LastGoodDslDocument, call: PointCall,
  names = call.construction === "coordinate" ? ["x", "y"] : call.construction==="polar"?["angle","distance","from"]:["dx", "dy", "from"]) =>
  hasRetiredInputConsumer(document, names.flatMap(key => {
    const arg = call.args.get(key);
    return arg ? exactPhysicalSpan(document.spans, call.statement, arg.key)?.segments ?? [] : [];
  }));

const retiredPointInputs=(call:PointCall,destination:PointCall["construction"])=>{
  const names=call.construction!=="coordinate"&&destination!=="coordinate"?
    call.construction==="polar"?["angle","distance"]:["dx","dy"]:undefined;
  return usesRetiredInputs(call.compiled,call,names);
};

const moduleInterfaceKey = (compiled: LastGoodDslDocument) => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  return comparable((analysis?.definitions ?? []).map(def => [
    def.identity ?? def.statementId, def.name,
    def.parameters.map(parameter => [
      parameter.parameterIndex, parameter.name, parameter.type, parameter.valueType,
      parameter.optional, parameter.required, parameter.defaultValue, parameter.recordTypeIdentity
    ]),
    def.exports.map(member => [
      member.name, member.exportedIdentity ?? member.exportedStatementId, member.kind,
      member.kind === "geometry" ? [member.category, member.interfaceType] :
        member.kind === "scalar" ? [member.declaredType, member.bindingKind] :
          member.kind === "collection" ? [member.valueType, member.declaredValueType] : [member.valueType, member.typeIdentity]
    ])
  ]));
};

const sameGraphInterface = (before: LastGoodDslDocument, after: LastGoodDslDocument): boolean => {
  const oldGraph = before.moduleRuntimeContext?.graph, newGraph = after.moduleRuntimeContext?.graph;
  if (!oldGraph || !newGraph) return !oldGraph && !newGraph;
  if (oldGraph.rootDocumentId !== newGraph.rootDocumentId || oldGraph.nodes.size !== newGraph.nodes.size) return false;
  const oldRoot = oldGraph.nodes.get(oldGraph.rootDocumentId), newRoot = newGraph.nodes.get(newGraph.rootDocumentId);
  if (!oldRoot?.publicApi.valid || !newRoot?.publicApi.valid ||
      [...oldGraph.nodes].some(([id, node]) => id !== oldGraph.rootDocumentId && newGraph.nodes.get(id) !== node)) return false;
  const exported = (root: typeof oldRoot) => [...root.publicApi.publicEntriesByName.values()].map(member => [
    member.name, member.family, member.identity, member.reExportPath.map(location => location.source.documentId)
  ]);
  return comparable(exported(oldRoot)) === comparable(exported(newRoot));
};

type RelativePoint={base:PointBase;x:Term;y:Term;axisSpelling?:string};
const literalTerm=(value:number):Term=>{
  const negative=value<0||Object.is(value,-0),magnitude=negative?-value:value;
  return {sign:negative?"-":"+",text:formatPolarConversionNumber(magnitude),wrapped:false,
    syntax:{kind:"numberLiteral",value:magnitude,span:{start:0,end:0}},identities:[]};
};
const literalTermValue=(term:Term):number|undefined=>{
  if(term.identities.length)return undefined;
  if(!term.syntax)return term.sign==="-"?-0:0;
  const ast=term.syntax;
  const value=ast.kind==="numberLiteral"?ast.value:ast.kind==="unary"&&ast.operand.kind==="numberLiteral"&&["-","+"].includes(ast.operator)
    ?(ast.operator==="-"?-ast.operand.value:ast.operand.value):undefined;
  if(value===undefined||!Number.isFinite(value))return undefined;
  return term.sign==="-"?-value:value;
};
const polarLiteral=(call:PointCall)=>{
  const angle=numericLiteralAt(call,"angle"),distance=numericLiteralAt(call,"distance");
  if(angle===undefined||distance===undefined||![angle,distance].every(Number.isFinite))return null;
  // This is a proposed displacement, not the evaluation of the drawing.
  // The actual Rust and reference kernels independently prove the rewrite.
  const radians=angle*Math.PI/180,x=Math.cos(radians)*distance,y=Math.sin(radians)*distance;
  return [x,y].every(Number.isFinite)?{x,y,angle,distance,from:"polar" as const}:null;
};
const matchingPoint = (call: PointCall):RelativePoint|null => {
  if (call.construction === "offset") return offsetInputs(call);
  if(call.construction==="polar"){
    const base=offsetBase(call),polar=polarLiteral(call);
    return base&&polar?{...base,x:literalTerm(polar.x),y:literalTerm(polar.y)}:null;
  }
  const x = axisOfCoordinate(call, "x"), y = axisOfCoordinate(call, "y");
  return x && y && x.base.key === y.base.key ? { base: x.base, x: x.term, y: y.term } : null;
};

/** The exact authored point is independent of whether a Module instance was
 * materialized. Listing callers use only the already-compiled Source. */
export const moduleCoordinatePointStatementAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, position: number,anchor=position
) => {
  const selected=exactPointSelection(source,compiled,position,anchor);
  if(selected.status!=="ready")return null;
  const call=selected.call;
  const statement=call.compiled.statementMap.statementRangeById.get(call.id);
  return call?.moduleDefinitionId && statement && call.construction === "coordinate" ? {
    statement, statementId: call.id, statementIndex: call.index, moduleDefinitionId: call.moduleDefinitionId,
    logicalText: call.logical
  } : null;
};

const pointConversionOwnerAt = (source: SourceSnapshot, compiled: CompiledDslDocument, position: number) =>
  queryDslAuthoredStatementAtCaret(source, compiled, position, statement =>
    statement.kind === "element" && statement.category === "point" && !!statement.name, true);

type PointSelection={status:"ready";call:PointCall}|{status:"rejected";reason:"stale"|"no-point"|"selection"|"unsupported"};
const exactPointSelection=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number,anchor=caret,listing=false):PointSelection=>{
  if(!isLastGood(compiled)||!sourceAndCompiledMatch(source,compiled)||
    (compiled.moduleRuntimeContext&&sourceOperationGraphRootForSnapshot(compiled,source).status!=="ready"))
    return {status:"rejected",reason:"stale"};
  const index=pointConversionOwnerAt(source,compiled,caret);
  if(index===null)return {status:"rejected",reason:"no-point"};
  if(anchor!==caret&&pointConversionOwnerAt(source,compiled,anchor)!==index)return {status:"rejected",reason:"selection"};
  const call=functionCall(compiled,index,listing);
  return call?{status:"ready",call}:{status:"rejected",reason:"unsupported"};
};
const absoluteCoordinate=(call:PointCall)=>call.construction==="coordinate"&&["x","y"].every(key=>{
  if(!call.args.has(key))return implicitPointNumericArgument(call,key)!==undefined;
  const sites=call.scalar.filter(site=>site.parameterKey===key);
  const site=sites.length===1?sites[0]?.expression:undefined;
  return !!site&&site.type?.kind==="number"&&!!site.ast&&constantPointNumericAst(site.ast)&&
    !site.references.length&&!site.geometryProperties.length&&!site.localArgumentOccurrences?.size;
});

/** Check current operands and direction without planning a Source edit. */
export const canConvertOffsetToCoordinateAt = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, anchor: number
): boolean => {
  return sourcePointConversionAvailabilityAt(source,compiled,caret,anchor)?.toCoordinate===true;
};

/** Point rewrites keep the exact graph and the published IDs of provably
 * untouched authored Bézier knots. The runtime comparison stays strict. */
const compilePointRewriteCandidate = (
  compiled: LastGoodDslDocument, nextSource: string,
  edits: readonly CoordinateOffsetEdit[]
): LastGoodDslDocument | null => {
  const ids = compiled.statementMap.statementIdByStatementIndex;
  if (!ids) return null;
  const next = compileAuthoredSourceOperationCandidate(nextSource, compiled, (from, to) =>
    projectRange(from, to, edits));
  if (!isLastGood(next) || next.statements.length !== compiled.statements.length ||
      !preservesGeometrySetSelections(compiled.sourceLexicalNamespace, next.sourceLexicalNamespace) ||
      [...ids].some(([i, id]) => next.statementMap.statementIdByStatementIndex?.get(i) !== id)) return null;
  return next;
};

export const planCoordinateOffsetConversion = (
  source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, anchor: number, direction: CoordinateOffsetDirection
): CoordinateOffsetProposal => {
  const selected=exactPointSelection(source,compiled,caret,anchor);
  if(selected.status!=="ready")return reject(selected.reason);
  if(!Number.isSafeInteger(source.sourceRevision+1))return reject("stale");
  const {call}=selected,index=call.index;
  const destination=direction==="to-offset"?"offset":direction==="to-polar"?"polar":"coordinate";
  if(call.construction===destination)return reject("unsupported");
  const current=call.compiled,match=matchingPoint(call);
  if(!match){
    if(destination!=="coordinate"&&absoluteCoordinate(call))return retiredPointInputs(call,destination)?reject("proof"):{status:"not-relative-coordinate"};
    return reject(call.construction==="polar"?"unsupported":"base");
  }
  const polar=call.construction==="polar"?polarLiteral(call):destination==="polar"?polarInputs(match):undefined;
  if((call.construction==="polar"||destination==="polar")&&!polar)return reject("unsupported");
  const retired=retiredPointInputs(call,destination);
  if(match.base.index===index||retired)return reject("proof");
  const edits=editsFor(source,current,call,match,destination,polar??undefined);
  if (!edits) return reject("proof");
  const nextSource = rewrite(source.normalizedSource, edits);
  const next = compilePointRewriteCandidate(current, nextSource, edits);
  if (!next) return reject("proof");
  const otherCall = functionCall(next, index);
  const other = otherCall && matchingPoint(otherCall);
  if(!otherCall||otherCall.construction!==destination||!other||match.base.key!==other.base.key)return reject("proof");
  if(polar){
    if(destination==="polar"){
      if(!Object.is(numericLiteralAt(otherCall,"angle"),polar.angle)||!Object.is(numericLiteralAt(otherCall,"distance"),polar.distance))return reject("proof");
    }else if(!Object.is(literalTermValue(other.x),polar.x)||!Object.is(literalTermValue(other.y),polar.y))return reject("proof");
  }else if(!sameTerm(match.x,other.x)||!sameTerm(match.y,other.y))return reject("proof");
  if (call.moduleDefinitionId !== otherCall.moduleDefinitionId || moduleInterfaceKey(current) !== moduleInterfaceKey(next) ||
      !sameGraphInterface(current, next)) return reject("proof");
  if(call.construction!=="coordinate"&&destination!=="coordinate"){
    const edges=(document:LastGoodDslDocument)=>document.typedDependencyGraph&&!document.typedDependencyGraph.cycles.length
      ?comparable(document.typedDependencyGraph.edges.map(edge=>comparable(edge)).sort()):null;
    const prior=edges(current);
    if(!prior||prior!==edges(next))return reject("proof");
  }else if (call.moduleDefinitionId) {
    const before = graphForModulePoint(current, call, match.base);
    const after = graphForModulePoint(next, otherCall, other.base);
    if (!before || !after || comparable(before) !== comparable(after)) return reject("proof");
  } else if (match.base.indexed || other.base.indexed) {
    if (!match.base.indexed || !other.base.indexed) return reject("proof");
    const before = indexedGraphShape(call, match.base.indexed), after = indexedGraphShape(otherCall, other.base.indexed);
    if (!before || !after || comparable(before) !== comparable(after)) return reject("proof");
  } else {
    if (match.base.index === null || other.base.index === null) return reject("proof");
    const oldGraph = graphShape(current, index, match.base.index, call.construction === "coordinate", match.base.runtimeAnchor);
    const newGraph = graphShape(next, index, other.base.index, otherCall.construction === "coordinate", other.base.runtimeAnchor);
    if (!oldGraph || !newGraph) {
      if (match.base.target.kind === "deferredModuleExportProperty" || match.base.target.kind === "deferredModuleExport") {
        // Match only the exact selected public value occurrence.
        const graphKey = (doc: LastGoodDslDocument, valueAnchor: string | undefined, coordinate: boolean) => {
          const graph = doc.typedDependencyGraph;
          if (!graph || graph.cycles.length || !valueAnchor) return null;
          const selected = graph.edges.filter(edge => edge.from.kind === "element" &&
            edge.from.statementIndex === index && edge.to.kind === "geometry-value" && edge.to.id === valueAnchor &&
            edge.kind === (coordinate ? "geometry-property" : "geometry") && !edge.reason &&
            !edge.activation && (edge.requiredness ?? "required") === "required");
          if (selected.length !== 1) return null;
          return comparable(graph.edges.map(edge => comparable({
            kind: edge === selected[0] ? "proved-coordinate-anchor" : edge.kind, from: edge.from, to: edge.to, reason: edge.reason,
            requiredness: edge.requiredness ?? "required", activation: edge.activation
          })).sort());
        };
        const before = graphKey(current,match.base.runtimeValueAnchor,call.construction==="coordinate"),
          after = graphKey(next,other.base.runtimeValueAnchor,otherCall.construction==="coordinate");
        if (match.base.runtimeAnchor || other.base.runtimeAnchor || before === null || before !== after) return reject("proof");
      } else {
        // An immutable point retains the same canonical value endpoint while
        // its reader changes from numeric geometry-property to anchor.
        // Preserve every other edge, including independent property reads.
        const valueGraph = (document: LastGoodDslDocument, coordinate: boolean) => {
          const graph = document.typedDependencyGraph;
          if (!graph || graph.cycles.length) return null;
          const requiredValueEdge = (edge: TypedDependencyEdge) =>
            edge.kind === "geometry" && edge.to.kind === "geometry-value" && !edge.reason &&
            !edge.activation && (edge.requiredness ?? "required") === "required";
          const targetEdge = (edge: TypedDependencyEdge) =>
            edge.kind === (coordinate ? "geometry-property" : "geometry") && edge.to.kind === "geometry-value" &&
            edge.from.kind === "element" && edge.from.statementIndex === index && !edge.reason &&
            !edge.activation && (edge.requiredness ?? "required") === "required";
          const direct = graph.edges.filter(edge => targetEdge(edge) && edge.to.statementIndex === match.base.index);
          if (direct.length !== 1) return null;
          // A materialized offset can also carry an edge to the alias backing.
          // Only a backing already required transitively by this very alias is
          // redundant; unrelated value edges and the alias edge remain exact.
          const backing = new Set<string>();
          const pending = [direct[0]!.to.id];
          while (pending.length) {
            const id = pending.pop()!;
            for (const edge of graph.edges) {
              if (edge.from.kind !== "geometry-value" || edge.from.id !== id ||
                  !requiredValueEdge(edge) || backing.has(edge.to.id)) continue;
              backing.add(edge.to.id);
              pending.push(edge.to.id);
            }
          }
          return graph.edges.filter(edge => !(!coordinate && targetEdge(edge) && backing.has(edge.to.id)))
            .map(edge => comparable({ kind: edge === direct[0] ? "proved-coordinate-anchor" : edge.kind, from: edge.from, to: edge.to,
              reason: edge.reason, requiredness: edge.requiredness ?? "required", activation: edge.activation })).sort();
        };
        const before = valueGraph(current,call.construction==="coordinate"), after = valueGraph(next,otherCall.construction==="coordinate");
        if (!before || !after || comparable(before) !== comparable(after)) return reject("proof");
      }
    } else if (comparable(oldGraph) !== comparable(newGraph)) return reject("proof");
  }
  const affected = affectedClosure(current, index);
  const oldDiagnostics = diagnosticKeys(current, affected, edits), newDiagnostics = diagnosticKeys(next, affected, []);
  if (!oldDiagnostics || !newDiagnostics || comparable(oldDiagnostics) !== comparable(newDiagnostics) ||
      outputKeys(current, edits) !== outputKeys(next, [])) return reject("proof");
  return { status: "planned", plan: { before: current, candidate: next, statementIndex: index,
    statementId:call.id,edits,affectedStatementIndices:affected,...(polar?{pointPolar:polar}:{})} };
};

/** The only newly authorized dependency of an absolute point is the
 * compiler-resolved input of each exact new occurrence. Do not erase all
 * edges belonging to the rewritten point or compare only final coordinates. */
const absolutePointDependencyMatches=(before:LastGoodDslDocument,after:LastGoodDslDocument,call:PointCall,base:PointBase):boolean=>{
  const a=before.typedDependencyGraph,b=after.typedDependencyGraph;
  if(!a||!b||a.cycles.length||b.cycles.length)return false;
  const roster=(document:LastGoodDslDocument)=>{
    if(document.moduleRuntimeContext)return authoredRuntimeSourceOccurrences(document,call.index)?.map(row=>row.owner.runtimeElementId)??null;
    const id=document.statementMap.elementIdByStatementIndex.get(call.index);return id?[id]:null;
  };
  const oldIds=roster(before),newIds=roster(after);
  if(!oldIds?.length||!newIds||comparable([...oldIds].sort())!==comparable([...newIds].sort()))return false;
  const endpoints=new Map<string,(edge:TypedDependencyEdge)=>boolean>();
  for(const id of newIds){
    const explicit=after.moduleGeometryRuntime?.geometryInputTargetsByRuntimeElementId.get(id)?.get("fromPoint");
    const origin=after.moduleMaterialization?.originByRuntimeElementId.get(id);
    const sourceTarget=base.target;
    const resolved=origin&&(sourceTarget.kind==="sourceGeometry"||sourceTarget.kind==="parameter"||sourceTarget.kind==="geometryValue"||sourceTarget.kind==="deferredModuleExport")?
      after.moduleGeometryRuntime?.resolveBuiltinTarget(sourceTarget,origin.runtimeInstancePath??origin.instancePath,"point"):undefined;
    const input=explicit&&"kind" in explicit?explicit:resolved;
    if(input&&input.kind==="drawable"){
      // Verify any materialized direct anchor also names this exact resolved
      // geometry/point member. Source formal parameters are never replaced
      // by a guessed caller coordinate or same-spelled runtime point.
      const element=after.document.elements.find(row=>row.id===id);
      const anchor=element&&pointAnchorForElement(element);
      if(anchor&&(anchor.mode==="reference"||anchor.mode==="derived")&&
        (input.elementId!==(anchor.mode==="reference"?anchor.pointId:anchor.elementId)||
        comparable(stage(anchor.stagePath))!==comparable(stage(input.stagePath))||
        (anchor.mode==="derived"?anchor.pointKey:null)!==(input.pointKey??null)))return false;
      endpoints.set(id,edge=>edge.to.kind==="geometry-stage"&&edge.to.ownerId===input.elementId&&comparable(edge.to.stagePath)===comparable(stage(input.stagePath)));
    }else if(input&&input.kind==="geometryValue"){
      endpoints.set(id,edge=>edge.to.kind==="geometry-value"&&edge.to.id===geometryValueOccurrenceKey(input.occurrence));
    }else if(!input&&base.runtimeAnchor&&!call.moduleDefinitionId){
      const anchor=base.runtimeAnchor;
      endpoints.set(id,edge=>edge.to.kind==="geometry-stage"&&edge.to.ownerId===anchor.id&&comparable(edge.to.stagePath)===comparable(anchor.path));
    }else return false;
  }
  const old=new Map<string,number>(),added=new Set<string>();
  for(const edge of a.edges){const key=comparable(edge);old.set(key,(old.get(key)??0)+1);}
  for(const edge of b.edges){
    const key=comparable(edge),count=old.get(key)??0;
    if(count){old.set(key,count-1);continue;}
    if(edge.from.kind!=="element"||edge.kind!=="geometry"||edge.reason||edge.activation||
      (edge.requiredness??"required")!=="required"||!endpoints.get(edge.from.id)?.(edge)||added.has(edge.from.id))return false;
    added.add(edge.from.id);
  }
  return [...old.values()].every(count=>count===0)&&added.size===endpoints.size;
};

/** Absolute coordinates alone may introduce a selected new base. This
 * uses the same physical edit generator and candidate compiler as the
 * existing-base conversions. The caller proves the selected runtime base
 * and the final native result, rather than inferring it from coordinates. */
export const planAbsolutePointConversion=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number,anchor:number,
  destination:"offset"|"polar",baseText:string,dx:number,dy:number):CoordinateOffsetProposal=>{
  const selected=exactPointSelection(source,compiled,caret,anchor);
  if(selected.status!=="ready")return reject(selected.reason);
  const {call}=selected,current=call.compiled,index=call.index;
  if(!absoluteCoordinate(call)||![dx,dy].every(Number.isFinite))return reject("unsupported");
  if(!acceptsPointSpelling(call,baseText)||usesRetiredInputs(current,call))return reject("base");
  const relative={base:{spelling:baseText},x:literalTerm(dx),y:literalTerm(dy)};
  const values=destination==="polar"?polarInputs(relative):null;
  if(destination==="polar"&&!values)return reject("unsupported");
  const polar=values?{...values,baseIntroduced:true as const}:undefined;
  const edits=editsFor(source,current,call,relative,destination,polar);
  if(!edits)return reject("proof");
  const candidate=compilePointRewriteCandidate(current,rewrite(source.normalizedSource,edits),edits);
  const other=candidate&&functionCall(candidate,index),match=other&&matchingPoint(other);
  if(!candidate||!other||other.construction!==destination||other.moduleDefinitionId!==call.moduleDefinitionId||!match||
    match.base.spelling!==baseText||match.base.index===index||candidate.typedDependencyGraph?.cycles.length||
    !sameGraphInterface(current,candidate)||moduleInterfaceKey(current)!==moduleInterfaceKey(candidate)||
    !absolutePointDependencyMatches(current,candidate,other,match.base))return reject("proof");
  if(polar){
    if(!Object.is(numericLiteralAt(other,"angle"),polar.angle)||!Object.is(numericLiteralAt(other,"distance"),polar.distance))return reject("proof");
  }else if(!Object.is(literalTermValue(match.x),dx)||!Object.is(literalTermValue(match.y),dy))return reject("proof");
  const affected=affectedClosure(current,index),oldDiagnostics=diagnosticKeys(current,affected,edits),newDiagnostics=diagnosticKeys(candidate,affected,[]);
  if(!oldDiagnostics||!newDiagnostics||comparable(oldDiagnostics)!==comparable(newDiagnostics)||
    outputKeys(current,edits)!==outputKeys(candidate,[]))return reject("proof");
  return {status:"planned",plan:{before:current,candidate,statementId:call.id,statementIndex:index,edits,affectedStatementIndices:affected,
    ...(polar?{pointPolar:polar}:{})}};
};

/** Shortest JS round-trip digits, expanded to the current DSL's decimal
 * literal syntax without losing a very small signed component. */
export const formatPolarConversionNumber = (value: number): string => {
  if (Object.is(value, -0)) return "-0";
  const text = String(value);
  const [mantissa, exponent] = text.split("e");
  if (exponent === undefined || mantissa === undefined) return text;
  const sign = mantissa.startsWith("-") ? "-" : "";
  const [whole, fraction = ""] = mantissa.slice(sign.length).split(".");
  const digits = whole! + fraction;
  const point = whole!.length + Number(exponent);
  return sign + (point <= 0 ? "0." + "0".repeat(-point) + digits : point >= digits.length
    ? digits + "0".repeat(point - digits.length) : digits.slice(0, point) + "." + digits.slice(point));
};

const numericLiteralAt = (call: PointCall, key: string): number | undefined => {
  const parsed=expression(call,key),ast=parsed&&unwrap(parsed);
  if(!ast)return implicitPointNumericArgument(call,key);
  if(ast?.kind==="numberLiteral")return ast.value;
  if(ast?.kind==="unary"&&["-","+"].includes(ast.operator)&&ast.operand.kind==="numberLiteral")return ast.operator==="-"?-ast.operand.value:ast.operand.value;
  return undefined;
};

const polarInputs=(match:Pick<RelativePoint,"x"|"y">)=>{
  const x=literalTermValue(match.x),y=literalTermValue(match.y);
  if(x===undefined||y===undefined)return null;
  const distance=Math.hypot(x,y),angle=Math.atan2(y,x)*180/Math.PI;
  return [distance,angle].every(Number.isFinite)?{x,y,distance,angle,from:"xy" as const}:null;
};

const xyCallAt=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number)=>{
  const selected=exactPointSelection(source,compiled,caret);
  return selected.status==="ready"&&selected.call.construction==="offset"?selected.call:null;
};

/** Shared source-only point conversion offer. No candidate compilation or
 * evaluator request; the same exact owner is consumed by the planner.
 * Additional directions become available only with their actual plans. */
export const sourcePointConversionAvailabilityAt=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number,anchor=caret)=>{
  const selected=exactPointSelection(source,compiled,caret,anchor,true);
  if(selected.status!=="ready")return null;
  const {call}=selected;
  const absolute=absoluteCoordinate(call);
  const match=matchingPoint(call);
  const relative=!!match&&match.base.index!==call.index;
  const toOffset=call.construction!=="offset"&&(absolute||relative)&&!retiredPointInputs(call,"offset");
  const toCoordinate=call.construction!=="coordinate"&&relative&&!retiredPointInputs(call,"coordinate");
  const toPolar=call.construction!=="polar"&&(absolute||relative&&!!match&&!!polarInputs(match))&&!retiredPointInputs(call,"polar");
  return {statementId:call.id,statementIndex:call.index,construction:call.construction,moduleDefinitionId:call.moduleDefinitionId,
    absolute,toOffset,toCoordinate,toPolar};
};

export const isXyOffsetAt = (source: SourceSnapshot, compiled: CompiledDslDocument, caret: number) =>
  xyCallAt(source, compiled, caret) !== null;

export const canConvertXyOffsetToPolarAt = (source: SourceSnapshot, compiled: CompiledDslDocument, caret: number, anchor: number = caret) => {
  const available=sourcePointConversionAvailabilityAt(source,compiled,caret,anchor);
  return available?.construction==="offset"&&available.toPolar===true;
};

/** Compatibility spelling used by existing Host/tests, same core planner. */
export const planXyOffsetToPolar=(source:SourceSnapshot,compiled:CompiledDslDocument,caret:number,anchor:number):CoordinateOffsetProposal=>
  planCoordinateOffsetConversion(source,compiled,caret,anchor,"to-polar");
