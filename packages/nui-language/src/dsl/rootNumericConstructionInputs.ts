import { parsePureGeometryConstructionInvocation } from "./dslPureGeometryConstruction";
import { projectAuthoredConstructionInput, type ScalarExpressionAst } from "../scalars/expressionAst";
import type { AdditionalRecordScalarPropertyResolution, RecordScalarPropertyIssue } from "../scalars/recordScalarLowering";
import { parseScalarExpression } from "../scalars/expressionParser";
import { scanLabelTextTemplate } from "../scalars/textTemplateScan";
import type { ScalarExpressionResolvedGeometryProperty } from "../scalars/typedExpressionAst";
import type { BindingSeed, SourceNamespaceBindingResolver } from "../scalars/bindingCatalog";
import type { AdditionalScalarInitializer } from "../scalars/typedDeclarationAnalysis";
import { dslValueTypeForParameterDefinition,getParameterDefinitions } from "../parameters/parameterDefinitions";
import { parameterKeyForArg, type DslConstructionSpec } from "./dslConstructions";
import type { CadElement } from "../types/geometry";
import { geometryConstInitializerType, authoredConstructionInputInterface, ordinaryConstructionInputScopeResolver, ordinaryConstructionInputScopesCompatible, constructionInputMetadata, type NumericConstructionInputSourceSite } from "./dslConstructionInputMetadata";
import { parseDslReferenceToken } from "./dslReferenceTokens";
import { indexedForGroupTemplateDeclarationsAt } from "./moduleSemanticAnalysis";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import type { DslStatement } from "./dslTypes";
import { scalarExpressionTypeOfDslValueType } from "./dslValueTypes";

const ROOT_NUMERIC_INPUT_BINDING_PREFIX = "binding:numeric-construction-input:";
export const numericConstructionInputBindingIdFor = (ownerId: string, parameterKey: string): string =>
  ROOT_NUMERIC_INPUT_BINDING_PREFIX + JSON.stringify([ownerId, parameterKey]);
export const isRootNumericConstructionInputBinding = (id: string): boolean => id.startsWith(ROOT_NUMERIC_INPUT_BINDING_PREFIX);

/** The lexical/frame owner proof shared by document lowering and completion. */
export const createOrdinaryConstructionInputOwnerResolver = (
  statements: readonly DslStatement[],
  namespace: SourceLexicalNamespaceIndex,
  authoredRolePath?: true
) => {
  const inputScopeFor=ordinaryConstructionInputScopeResolver(namespace);
  return (elementName: string, indexed: boolean, index: number) => {
    const use = inputScopeFor(index);
    if (!use || (indexed && use.frameId !== null)) return null;
    const path = parseDslReferenceToken(elementName);
    const lookup = resolveSourceLexicalPath(namespace, index, path, { authoredRolePath });
    const candidates = indexed && lookup.kind === "undefined"
      ? indexedForGroupTemplateDeclarationsAt(namespace, statements, index, elementName, null).declarations
      : [];
    const declaration = lookup.kind === "resolved" ? lookup.declaration : candidates.length === 1 ? candidates[0] : undefined;
    if (!declaration || !(declaration.kind==="geometry"||
      !indexed&&declaration.kind==="typedDeclaration"&&authoredConstructionInputInterface(declaration.statement))) return null;
    const owner = inputScopeFor(declaration.statementIndex);
    if (!owner || !ordinaryConstructionInputScopesCompatible(use, owner, indexed)) return null;
    return { declaration, ownerScopeId: owner.scopeId, frameId: owner.frameId, conditional: owner.conditional };
  };
};

/** Document scalar backing slots for referenced authored numeric constructor args.
 * The declaration owns the initializer and lexical scope; the consuming
 * expression references the slot through the existing binding graph. */
export const rootNumericConstructionInputs = ({
  statements, namespace, elementForStatement, include, stagedRootScalarReferenceRoles
}: {
  statements: readonly DslStatement[];
  namespace: SourceLexicalNamespaceIndex;
  elementForStatement: (index: number) => CadElement | undefined;
  include: (statement: DslStatement, index: number) => boolean;
  stagedRootScalarReferenceRoles?: true;
}) => {
  const resolveOwner = createOrdinaryConstructionInputOwnerResolver(statements, namespace, stagedRootScalarReferenceRoles);
  let requiresControlExecution = false;
  const bindingSeeds = new Map<string, BindingSeed>();
  const elementByStatement = new Map<number, CadElement | undefined>();
  const schemaElementFor = (index: number) => {
    if (!elementByStatement.has(index)) elementByStatement.set(index, elementForStatement(index));
    return elementByStatement.get(index);
  };
  const initializers = new Map<string, AdditionalScalarInitializer>();
  const sourceSites: NumericConstructionInputSourceSite[] = [];
  type PropertySite = {
    statementIndex: number;
    node: Extract<ScalarExpressionAst, { kind: "geometryProperty" }>;
  };
  const resolve = (elementName: string, property: string, indexed: boolean, index: number) => {
    const argument = /^input\.([A-Za-z_][A-Za-z0-9_]*)$/u.exec(property)?.[1];
    if (!argument) return null;
    const resolved = resolveOwner(elementName, indexed, index);
    if (!resolved) return null;
    const { declaration, ownerScopeId, frameId, conditional } = resolved;
    const statement = statements[declaration.statementIndex];
    if (!statement || !include(statement, declaration.statementIndex)) return null;
    const element = schemaElementFor(declaration.statementIndex);
    const slotOwnerId = frameId === null ? declaration.statementId : element?.id;
    if (!slotOwnerId) return null;
    const metadata = constructionInputMetadata(statement, argument, element);
    return { declaration, metadata, ownerScopeId, frameId, conditional, argument, element, slotOwnerId };
  };
  // Frame slots use the compiled author's template id, not the generated
  // clone id, so each evaluator can verify the same member-owner tuple.
  const idFor = (owner: NonNullable<ReturnType<typeof resolve>>, parameterKey: string) =>
    numericConstructionInputBindingIdFor(owner.slotOwnerId, parameterKey);

  const inputMarker = stagedRootScalarReferenceRoles ? "#input#" : ".input.";
  const recognize = (expression: string, index: number, start: number | undefined) => {
    if (!expression.includes(inputMarker)) return;
    const { ast } = parseScalarExpression(expression, { start: 0, end: expression.length }, { rolePostfix: stagedRootScalarReferenceRoles });
    const add = (node: PropertySite["node"]) => {
      const owner = resolve(node.elementName, node.property, node.occurrenceIndex !== undefined, index);
      if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) return;
      if (start !== undefined) sourceSites.push({
        statementIndex: index,
        memberSpan: { start: start + node.propertySpan.end - owner.argument.length, end: start + node.propertySpan.end },
        receiverSpan:{start:start+node.elementNameSpan.start,end:start+node.elementNameSpan.end},
        ownerStatementIndex: owner.declaration.statementIndex,
        argument: owner.argument
      });
      const id = idFor(owner, owner.metadata.parameterKey);
      if (bindingSeeds.has(id)) return;
      const statementIndex = owner.declaration.statementIndex;
      // A branch-owned initializer must only run when the statement
      // condition selects it, just like an ordinary branch-local const.
      if (owner.frameId !== null || owner.conditional) requiresControlExecution = true;
      bindingSeeds.set(id, {
        id, kind: "typed", name: id, nameSpan: null, statementIndex, sourceOrder: owner.metadata.authored.sourceSpan.start,
        effectiveScopeId: owner.ownerScopeId, visibility: { kind: "typed", scopeId: owner.ownerScopeId }, mutability: "const",
        declaredType: { kind: "number" }, declarationVersionId: id,
        resolutionMode: "preResolvedOnly", catalogOrder: "source"
      });
      initializers.set(id, {
        bindingId: id, raw: owner.metadata.authored.source, span: owner.metadata.authored.sourceSpan,
        sourceAuthoredExpression: stagedRootScalarReferenceRoles ? "numericConstructionInput" : undefined
      });
    };
    const visit = (node: ScalarExpressionAst): void => {
      switch (node.kind) {
        case "referenceAccess": {
          const projected = projectAuthoredConstructionInput(node);
          if (projected) add(projected);
          // The outer access may be a collection read or another role.
          // Its index expressions still own independent input reads.
          visit(node.receiver);
          for (const postfix of node.postfix) if (postfix.kind === "index") visit(postfix.index);
          break;
        }
        case "geometryProperty": add(node); if (node.occurrenceIndex) visit(node.occurrenceIndex); break;
        case "collectionIndex": visit(node.index); break;
        case "recordFieldCollectionIndex": visit(node.receiver); visit(node.index); break;
        case "optionalMember": visit(node.receiver); break;
        case "group": visit(node.expression); break;
        case "unary": visit(node.operand); break;
        case "binary": visit(node.left); visit(node.right); break;
        case "valueIf": visit(node.condition); visit(node.thenBranch); if (node.elseBranch) visit(node.elseBranch); break;
        case "valueMatch": visit(node.scrutinee); node.arms.forEach(arm => visit(arm.expression)); break;
        case "call": node.args.forEach(arg => visit(arg.expression)); break;
      }
    };
    if (ast) visit(ast);
  };
  const isScalarConst = (statement: DslStatement | undefined): boolean =>
    statement?.kind === "typedDeclaration" && scalarExpressionTypeOfDslValueType(statement.valueType) !== null;

  statements.forEach((statement, index) => {
    if (!include(statement, index)) return;
    if (statement.kind === "element") {
      const candidates=statement.attrs.filter(attr=>attr.value.includes(inputMarker));
      if(!candidates.length)return;
      const element=schemaElementFor(index);
      if(!element)return;
      // The producer input must be numeric, but a consumer expression can
      // produce any scalar kind (comparison, conditional choice/text, etc.).
      // Use the same declared parameter schema as property binding, not the
      // input producer's number-only metadata to classify its readers.
      const scalarKeys=new Set(getParameterDefinitions(element).filter(definition=>
        scalarExpressionTypeOfDslValueType(dslValueTypeForParameterDefinition(definition))!==null
      ).map(definition=>definition.key));
      for (const attr of candidates) {
        if (!scalarKeys.has(parameterKeyForArg(element.type, attr.key))) continue;
        // Text templates contain ordinary scalar consumers in their holes.
        // Discover those consumers with the same scanner as text compilation,
        // rather than treating the entire quoted value as a scalar literal.
        const template = element.type === "text" && attr.key === "text"
          ? scanLabelTextTemplate(attr.value, { start: 0, end: attr.value.length }) : null;
        if (template?.kind === "string") {
          for (const segment of template.segments) if (segment.kind === "hole") {
            recognize(attr.value.slice(segment.contentSpan.start, segment.contentSpan.end), index,
              attr.valueStart + segment.contentSpan.start);
          }
        } else if (!template) recognize(attr.value, index, attr.valueStart);
      }
    } else if (statement.kind==="typedDeclaration"&&isScalarConst(statement)) {
      recognize(statement.initializer, index, statement.payloadSpans.initializer?.start);
    } else {
      const type=geometryConstInitializerType(statement);
      if(!type||statement.kind!=="typedDeclaration"||!statement.payloadSpans.initializer||
         !statement.initializer.includes(inputMarker))return;
      const raw=statement.initializer, offset=statement.payloadSpans.initializer.start;
      const inspectArguments=(spec:DslConstructionSpec,args:readonly {name:string;source:string;sourceSpan:{start:number;end:number}}[])=>{
        const scalarKeys=new Set(getParameterDefinitions({type:spec.elementType,intermediatePoints:[]} as never)
          .filter(definition=>scalarExpressionTypeOfDslValueType(dslValueTypeForParameterDefinition(definition))!==null)
          .map(definition=>definition.key));
        for(const arg of args)if(scalarKeys.has(parameterKeyForArg(spec.elementType,arg.name)))
          recognize(arg.source,index,arg.sourceSpan.start);
      };
      const direct=authoredConstructionInputInterface(statement);
      if(direct){inspectArguments(direct.spec,direct.authoredArguments);return;}
      const inspectConstruction=(text:string,start:number)=>{
        const call=parsePureGeometryConstructionInvocation(text,type,start);
        if(!call?.parsed.invocation||call.parsed.diagnostics.length)return;
        inspectArguments(call.spec,call.parsed.invocation.args.flatMap(arg=>arg.key?
          [{name:arg.key,source:arg.value,sourceSpan:arg.valueSpan}]:[]));
      };
      // The same pure call parser handles each selected value expression;
      // the containing conditional/alias has no input interface of its own.
      const {ast}=parseScalarExpression(raw,{start:0,end:raw.length},{
        allowOpaqueNamedCalls:true,allowPointOffsetPair:type==="point",rolePostfix:stagedRootScalarReferenceRoles});
      const scalar=(node:ScalarExpressionAst)=>recognize(raw.slice(node.span.start,node.span.end),index,offset+node.span.start);
      const walk=(node:ScalarExpressionAst):void=>{
        switch(node.kind){
          case "call":inspectConstruction(raw.slice(node.span.start,node.span.end),offset+node.span.start);break;
          case "group":walk(node.expression);break;
          case "valueIf":scalar(node.condition);walk(node.thenBranch);if(node.elseBranch)walk(node.elseBranch);break;
          case "valueMatch":scalar(node.scrutinee);for(const arm of node.arms)walk(arm.expression);break;
          case "binary":if(node.operator==="??"){walk(node.left);walk(node.right);}break;
          case "pointOffset":scalar(node.dx);scalar(node.dy);break;
        }
      };
      if(ast)walk(ast);
    }
  });

  const ownerAt = ({ statementIndex, node }: PropertySite) => {
    const statement = statements[statementIndex];
    if (statement?.kind !== "element" && !isScalarConst(statement)&&!geometryConstInitializerType(statement)) return null;
    return resolve(node.elementName, node.property, node.occurrenceIndex !== undefined, statementIndex);
  };
  const bindingFor = (owner: ReturnType<typeof resolve>) => {
    if (owner?.metadata.kind !== "number" || !owner.metadata.authored?.source) return null;
    const id = idFor(owner, owner.metadata.parameterKey);
    return bindingSeeds.has(id) ? id : null;
  };
  const resolveUnindexedSlot = (elementName: string, property: string, statementIndex: number) => {
    const statement = statements[statementIndex];
    if (statement?.kind !== "element" && !isScalarConst(statement)&&!geometryConstInitializerType(statement)) return null;
    const owner = resolve(elementName, property, false, statementIndex);
    const bindingId = bindingFor(owner);
    if (!bindingId || owner?.metadata.kind !== "number" || !owner.metadata.authored) return null;
    return {
      documentBindingId: bindingId,
      statementId: owner.declaration.statementId,
      statementIndex: owner.declaration.statementIndex
    };
  };
  const resolver: SourceNamespaceBindingResolver = (source, statementIndex) => {
    const split = source.indexOf(".input.");
    if (split < 0) return null;
    const slot = resolveUnindexedSlot(source.slice(0, split), source.slice(split + 1), statementIndex);
    return slot ? { kind: "resolved", bindingId: slot.documentBindingId } : null;
  };
  const occurrenceProperty = (site: PropertySite): ScalarExpressionResolvedGeometryProperty | null => {
    if (!site.node.occurrenceIndex) return null;
    const owner = ownerAt(site);
    const bindingId = bindingFor(owner);
    if (owner?.metadata.kind !== "number" || !bindingId) return null;
    return owner.element ? {
      kind: "forGroupOccurrence", templateElementId: owner.element.id,
      property: `input.${owner.metadata.parameterKey}`, inputBindingId: bindingId,
      targetSourceOrder: owner.declaration.statementIndex, index: null, type: { kind: "number" }
    } : null;
  };
  const issueFor = (owner: NonNullable<ReturnType<typeof ownerAt>>, node: PropertySite["node"]): RecordScalarPropertyIssue | null => {
    const { metadata, argument } = owner;
    if (metadata.kind === "geometry" || (metadata.kind === "number" && metadata.authored !== undefined)) return null;
    const code = metadata.kind === "number" ? "construction-input-omitted" : metadata.kind === "unknown"
      ? "construction-input-unknown" : "construction-input-unsupported";
    const target = stagedRootScalarReferenceRoles
      ? `${node.elementName}#input#${argument}` : `${node.elementName}.input.${argument}`;
    const message = code === "construction-input-omitted" ? `構築引数「${target}」は明示的に指定されていません。`
      : code === "construction-input-unknown" ? `構築引数「${target}」は存在しません。`
      : `構築引数「${target}」は数値の構築入力として参照できません。`;
    return {
      code, message,
      span: { start: node.propertySpan.end - argument.length, end: node.propertySpan.end },
      presentation: { key: `diagnostic.${code}`, parameters: { target } }
    };
  };
  const propertyIssue = ({ statementIndex, node }: PropertySite): RecordScalarPropertyIssue | null => {
    const owner = ownerAt({ statementIndex, node });
    return owner ? issueFor(owner, node) : null;
  };
  // The initializer is authored by the producer, but its property use binds
  // to exactly the same private slot as an ordinary geometry consumer.
  const initializerPropertyResolver = ({ statementIndex, node }: PropertySite): AdditionalRecordScalarPropertyResolution | null => {
    const name = `${node.elementName}.${node.property}`;
    const owner = ownerAt({ statementIndex, node });
    if (!owner) return null;
    const issue = issueFor(owner, node);
    if (issue) return { resolution: { kind: "resolvedType", bindingId: null, type: null }, issue };
    if (node.occurrenceIndex) return null;
    const bindingId = bindingFor(owner);
    if (bindingId === null) return null;
    return {
      resolution: { kind: "resolvedType", bindingId, type: { kind: "number" } },
      dependency: { name, bindingId, span: node.span }
    };
  };
  const nextOrder = new Map<number, number>();
  const bindings = [...bindingSeeds.values()].sort((a, b) => a.statementIndex - b.statementIndex || a.sourceOrder - b.sourceOrder)
    .map(seed => {
      const sourceOrder = nextOrder.get(seed.statementIndex) ?? (statements[seed.statementIndex]?.kind==="typedDeclaration"?1:0);
      nextOrder.set(seed.statementIndex, sourceOrder + 1);
      return { ...seed, sourceOrder };
    });
  return { bindings, resolveUnindexedSlot, occurrenceTargetsForStatement: (statementIndex: number, sourceOrderFor: (order:number)=>number = order=>order) => ({
    unindexed(elementName: string, property: string) {
      const slot=resolveUnindexedSlot(elementName,property,statementIndex);
      return slot ? {kind:"documentBinding" as const,bindingId:slot.documentBindingId,statementId:slot.statementId,statementIndex:slot.statementIndex}:null;
    },
    indexed(node: PropertySite["node"]) {
      const proof=occurrenceProperty({statementIndex,node});
      return proof?.kind==="forGroupOccurrence"?{...proof,targetSourceOrder:sourceOrderFor(proof.targetSourceOrder)}:proof;
    }
  }), initializers: [...initializers.values()], resolver, initializerPropertyResolver, occurrenceProperty, propertyIssue, requiresControlExecution, sourceSites };
};
