import { scalarGeometryCallOperandSlot, scanWholeGeometryMeasurement, isStaticMeasurementSourceOwner, type GeometryMeasurementBuiltin } from "./dslScalarGeometryCall";
import { authoredReferenceSlotOwnerFor, UNASSIGNED_GEOMETRY_REFERENCE_TOKEN as marker } from "./dslUnassignedReference";
import { parseDslAuthoredGeometryOperandReference, parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceGeneratedPart, resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ParseDslResult } from "./dslTypes";
import type { GraphUnassignedReferenceTarget } from "./moduleUnassignedReference";

export type MeasurementDraftFixedOperand = {
  ordinal: number;
  source: string;
  sourceStatementId: string;
  stagePath?: readonly string[];
  pointKey?: string;
  geometryInterface: "point" | "path";
};
export type ModuleMeasurementDraftSource = {
  documentId: string;
  definitionId: string;
  scalarId: string;
  scopeId: string;
  builtin: GeometryMeasurementBuiltin;
  slots: readonly GraphUnassignedReferenceTarget[];
  fixedOperands: readonly MeasurementDraftFixedOperand[];
  calls: readonly { instanceId: string; runtimeInstancePath: readonly string[] }[];
};

/** A whole static Module measurement can withhold its one authored scalar
 * and typed dependent closure. The exact current parser slot, lexical owner
 * and fixed drawable/accessor/stage are source facts; execution still needs
 * the isolated projection and actual per-instance runtime tuple proof. */
export const moduleMeasurementDraftSourceFor = (
  authored: ParseDslResult, context: ModuleRuntimeContext, index: number
): ModuleMeasurementDraftSource | undefined => {
  const { graph, rootDocumentId } = context;
  const root = context.documentFor(rootDocumentId);
  const statement = authored.statements[index];
  if (!root || !graph.valid || root.source !== graph.rootSource ||
      root.statements !== authored.statements || graph.rootSource.sourceRevision !== authored.sourceRevision ||
      graph.rootSource.normalizedSource !== authored.sourceMap.source || statement?.kind !== "typedDeclaration" ||
      statement.exported || statement.valueType?.kind !== "number" || !statement.payloadSpans?.initializer) return;
  const owner = authoredReferenceSlotOwnerFor(authored.statements,statement);
  const call = scanWholeGeometryMeasurement(statement.initializer);
  if (owner?.kind !== "module" || !call || !call.operands.some(operand=>operand.arg.value===marker)) return;
  const namespace = root.sourceLexicalNamespace;
  const scopeId = namespace.scopeIndex.scopeOfStatement.get(index);
  const definitionId = root.statementIdByStatementIndex.get(owner.definitionIndex);
  const scalarId = root.statementIdByStatementIndex.get(index);
  const definition = definitionId && root.moduleSemanticAnalysis.definitionsByStatementId.get(definitionId);
  if (!definitionId || !scalarId || !scopeId || !definition || definition.identity?.documentId!==rootDocumentId ||
      definition.identity.localIdentity!==definitionId || !definition.bodyStatementIds.includes(scalarId) ||
      !definition.localScalars.some(scalar=>scalar.statementIndex===index && scalar.statementId===scalarId && !scalar.initializer)) return;
  if(!isStaticMeasurementSourceOwner(authored.statements,index,owner.definitionIndex))return;
  const instances=root.moduleSemanticAnalysis.instances.filter(instance=>instance.callee?.definitionIdentity?.documentId===rootDocumentId &&
    instance.callee.definitionIdentity.localIdentity===definitionId);
  if(!instances.length || instances.some(instance=>instance.calleeResolution!=="resolved" ||
      instance.identity?.documentId!==rootDocumentId || instance.identity.localIdentity!==instance.statementId ||
      root.statementIdByStatementIndex.get(instance.statementIndex)!==instance.statementId || !isStaticMeasurementSourceOwner(authored.statements,instance.statementIndex))) return;
  const calls=instances.map(instance=>({instanceId:instance.statementId,runtimeInstancePath:context.runtimePathForInstance([],instance)}));
  const slots:GraphUnassignedReferenceTarget[]=[];
  const fixedOperands:MeasurementDraftFixedOperand[]=[];
  for(const operand of call.operands){
    const slot=scalarGeometryCallOperandSlot(authored,statement,statement.payloadSpans.initializer,statement.initializer,operand);
    if(!slot)return;
    if(operand.arg.value===marker){
      slots.push({...slot,label:operand.arg.key??`${call.builtin} ${operand.ordinal+1}`,structuredSlot:{index:operand.ordinal},
        exampleInstanceIds:calls.map(call=>call.instanceId)});
      continue;
    }
    const plain=parseDslSourceReference(operand.arg.value);
    const reference=parseDslAuthoredGeometryOperandReference(operand.arg.value) ??
      (plain.kind==="valid" && plain.reference.property===null && plain.reference.occurrenceIndex===null ? plain.reference : null);
    if(!reference || reference.occurrenceIndex!==null || reference.postfix?.some(part=>part.kind==="index" || part.optional))return;
    const receiver=resolveSourceLexicalPath(namespace,index,reference.path);
    const member=reference.postfix?.find(part=>part.kind==="member");
    const lookup=member?.kind==="member" && receiver.kind==="resolved"
      ? resolveSourceGeneratedPart(namespace,receiver.declaration,member.name):receiver;
    if(lookup.kind!=="resolved" || lookup.declaration.kind!=="geometry")return;
    const declaration=lookup.declaration;
    if(!definition.bodyStatementIds.includes(declaration.statementId) ||
       root.statementIdByStatementIndex.get(declaration.statementIndex)!==declaration.statementId ||
       authored.statements[declaration.statementIndex]!==declaration.statement ||
       !isStaticMeasurementSourceOwner(authored.statements,declaration.statementIndex,owner.definitionIndex))return;
    const actualType=moduleGeometryInterfaceTypeOfElement(declaration.statement);
    const pointKey=reference.property??undefined;
    if(operand.geometryInterface==="point" ? (pointKey?actualType!=="line" && actualType!=="path":actualType!=="point")
      : pointKey!==undefined || (actualType!=="line" && actualType!=="path"))return;
    const stagePath=namespace.geometryArraySemanticAnalysis?.resolveGeometryStageSelection?.({
      statementId:declaration.statementId,statementIndex:declaration.statementIndex,useStatementIndex:index,members:[]
    }).stagePath;
    fixedOperands.push({ordinal:operand.ordinal,source:operand.arg.value,sourceStatementId:declaration.statementId,
      ...(stagePath?{stagePath}:{}),geometryInterface:operand.geometryInterface,...(pointKey?{pointKey}:{})});
  }
  return {documentId:rootDocumentId,definitionId,scalarId,scopeId,builtin:call.builtin,slots,fixedOperands,calls};
};
