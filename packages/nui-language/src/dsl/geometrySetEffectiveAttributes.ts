import type { DocumentId } from "../document/multiDocumentPrimitives";
import { scopeChain } from "../scalars/lexicalScopeIndex";
import { runtimeAncestors } from "../model/containers";
import { orderPresentationContributions,lastPresentationAttribute } from "../model/presentationContributionOrder";
import type { CadElement, ElementId, EffectiveApplyLayer, OrderedStyleContribution } from "../types/geometry";
import type { DslDocumentData } from "./dslDocument";
import type { DslDiagnostic, DslStatement } from "./dslTypes";
import { selectGeometrySetTemplates,type GeometrySetTemplateSelection,type GeometrySetSelectionDocument } from "./geometrySetRuntimeSelection";
import { DEFAULT_SOURCE_LAYER_ID, sourceStyleIdentity, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";
import { sourceOwnerByRuntimeElementId,type SourceOwner } from "./sourceOwnership";
import { stylePaintIdentity } from "./dslModuleStyleParameterResolution";

export type EffectiveGeometrySetAttributes = {
  layer?:EffectiveApplyLayer;
  style?:readonly OrderedStyleContribution[];
};
type Site = {documentId?:DocumentId;statementIndex:number;instancePath:readonly string[]};
type Contribution = Site & {layer?:EffectiveApplyLayer;styles?:readonly OrderedStyleContribution[]};

const instancePathFor=(owner:SourceOwner)=>owner.origin?.runtimeInstancePath??owner.origin?.instancePath??[];
const callerPathFor=(owner:SourceOwner)=>owner.kind==="moduleInstance"?instancePathFor(owner).slice(0,-1):instancePathFor(owner);
const samePath=(a:readonly string[],b:readonly string[])=>a.length===b.length&&a.every((part,i)=>part===b[i]);

/** Resolve attribute assignments against already materialized template membership.
 * Source spelling, geometry evaluation and output filters are not reinterpreted.
 * Separate caller paths retain separate instance-specific Style/Layer bindings. */
export const compileGeometrySetEffectiveAttributes = (
  compiled:GeometrySetSelectionDocument & {document:Pick<DslDocumentData,"elements"|"modifiers">|null}
):{attributes:ReadonlyMap<ElementId,EffectiveGeometrySetAttributes>;diagnostics:readonly DslDiagnostic[]}=>{
  const attributes=new Map<ElementId,EffectiveGeometrySetAttributes>();
  const diagnostics:DslDiagnostic[]=[];
  if(!compiled.document||!compiled.statementMap)return{attributes,diagnostics};
  const namespace=compiled.sourceLexicalNamespace;
  const runtime=compiled.moduleRuntimeContext;
  if(!namespace?.geometrySetApplyPlans?.size&&
    ![...runtime?.documentsById.values()??[]].some(document=>document.sourceLexicalNamespace.geometrySetApplyPlans?.size))
    return{attributes,diagnostics};
  const rootId=runtime?.rootDocumentId??compiled.moduleMaterialization?.rootDocumentId;
  const rootStatements=compiled.statements;
  const sourceFor=(documentId:DocumentId|undefined)=>documentId!==rootId
    ? runtime?.documentFor(documentId) : {statements:rootStatements,sourceLexicalNamespace:namespace};
  const elements=compiled.document.elements;
  const byId=new Map(elements.map(element=>[element.id,element]));
  const owners=sourceOwnerByRuntimeElementId({...compiled,statementMap:compiled.statementMap});
  const modifierIds=new Set((compiled.document.modifiers??[]).map(modifier=>modifier.sourceIdentity).filter((id):id is string=>!!id));
  const direct=(element:CadElement):Contribution|null=>{
    const owner=owners.get(element.id);
    if(!owner)return null;
    const documentId=owner.sourceDocumentId??rootId;
    const source=sourceFor(documentId);
    const path=callerPathFor(owner);
    const layer=source?.sourceLexicalNamespace?.layerMembershipsByStatementIndex.get(owner.sourceStatementIndex);
    const styles=element.modifierSourceIdentities?.map(modifierSourceIdentity=>({modifierSourceIdentity,ownerElementId:element.id}));
    return{
      documentId,statementIndex:owner.sourceStatementIndex,instancePath:path,
      ...(layer?.explicit?{layer:{
        layerIdentity:layer.layerIdentity,layerName:layer.layerName,
        ...(documentId&&layer.layerIdentity!==DEFAULT_SOURCE_LAYER_ID?{layerDocumentId:documentId}:{}),
        ownerInstancePath:layer.layerIdentity===DEFAULT_SOURCE_LAYER_ID?[]:path
      }}:{}),
      ...(styles?.length?{styles}:{})
    };
  };
  const appliedByElement=new Map<ElementId,Contribution[]>();
  const selectionCache=new Map<string,GeometrySetTemplateSelection>();
  const applyPlansFor=(sourceNamespace:SourceLexicalNamespaceIndex|undefined,statements:readonly DslStatement[],documentId:DocumentId|undefined,path:readonly string[],definitionStatementIndex:number|null)=>{
    for(const plan of sourceNamespace?.geometrySetApplyPlans?.values()??[]){
      if(plan.status!=="ready")continue;
      const scopeId=sourceNamespace!.scopeIndex.scopeOfStatement.get(plan.statementIndex);
      if(!scopeId)continue;
      const scopes=scopeChain(sourceNamespace!.scopeIndex,scopeId).map(id=>sourceNamespace!.scopeIndex.scopes.get(id));
      const ownerModule=scopes.find(scope=>scope?.kind==="module")?.openingStatementIndex??null;
      if(ownerModule!==definitionStatementIndex)continue;
      const report=(reason:string,role:"target"|"layer"|"style"="target")=>{
        const statement=statements[plan.statementIndex];
        const selector=plan.operands.find(operand=>operand.role===role)?.selector;
        if(!statement||!selector)return;
        const source=runtime?.documentFor(documentId)?.sourceIdentity;
        diagnostics.push({severity:"error",code:"geometry-set-apply-unavailable",message:reason,
          line:statement.line,column:selector.span.start+1,statementIndex:plan.statementIndex,
          logicalSpan:selector.span,exactSpanOnly:true,
          ...(source?.kind==="dependency-saved"&&selector.physicalSpan?.segments.length===1
            ?{location:{source,range:selector.physicalSpan.segments[0]!}}
            :selector.physicalSpan?{physicalSpan:selector.physicalSpan}:{})});
      };
      const target=plan.operands.find(operand=>operand.role==="target");
      if(!target)continue;
      const key=JSON.stringify([documentId??null,target.declarationStatementId,path]);
      let selection=selectionCache.get(key);
      if(!selection){
        selection=selectGeometrySetTemplates(compiled,{documentId,groupStatementId:target.declarationStatementId,instancePath:path});
        selectionCache.set(key,selection);
      }
      if(selection.status!=="ready"){report("apply の描画集合を実体に対応づけられません。");continue;}
      if(selection.members.some(member=>{
        const targetPath=instancePathFor(member.owner);
        return !samePath(path,targetPath.slice(0,path.length));
      })){
        report("apply の描画実体と呼出元を照合できません。");continue;
      }
      const layerOperand=plan.operands.find(operand=>operand.role==="layer");
      const styleOperand=plan.operands.find(operand=>operand.role==="style");
      let layer:EffectiveApplyLayer|undefined;
      if(layerOperand){
        const layerId=layerOperand.declarationStatementId;
        const declaration=sourceNamespace!.layerDeclarations.find(item=>item.statementId===layerId);
        if(layerId===DEFAULT_SOURCE_LAYER_ID)layer={layerIdentity:layerId,layerName:"default",ownerInstancePath:[]};
        else if(declaration)layer={layerIdentity:layerId,layerName:declaration.name,
          ...(documentId?{layerDocumentId:documentId}:{}),ownerInstancePath:path};
        else{report("apply の Layer を照合できません。","layer");continue;}
      }
      let styleId:string|undefined;
      if(styleOperand){
        const authored=sourceStyleIdentity(styleOperand.declarationStatementId,documentId);
        const exact=stylePaintIdentity(authored,path);
        styleId=modifierIds.has(exact)?exact:modifierIds.has(authored)?authored:undefined;
        if(!styleId){report("apply の Style の実体を照合できません。","style");continue;}
      }
      for(const member of selection.members){
        const entry:Contribution={documentId,statementIndex:plan.statementIndex,instancePath:path,
          ...(layer?{layer}:{}),
          ...(styleId?{styles:[{modifierSourceIdentity:styleId,ownerElementId:member.templateElementId,
            applyStatementId:plan.statementId,...(documentId?{applyDocumentId:documentId}:{})}]}:{})};
        const contributions=appliedByElement.get(member.templateElementId);
        if(contributions)contributions.push(entry);else appliedByElement.set(member.templateElementId,[entry]);
      }
    }
  };
  // Root and every exact materialized defining instance. A saved definition
  // is inert unless that exact instance is present.
  applyPlansFor(namespace,rootStatements,rootId,[],null);
  for(const owner of owners.values()){
    if(owner.kind!=="moduleInstance"||!owner.origin)continue;
    const documentId=owner.origin.moduleDefinitionDocumentId??rootId;
    const source=sourceFor(documentId);
    const definition=source?.sourceLexicalNamespace?.allDeclarations.find(declaration=>
      declaration.kind==="moduleDefinition"&&declaration.statementId===owner.origin!.moduleDefinitionStatementId);
    if(source&&definition)applyPlansFor(source.sourceLexicalNamespace,source.statements,documentId,instancePathFor(owner),definition.statementIndex);
  }
  for(const [elementId,applied] of appliedByElement){
    const element=byId.get(elementId);
    if(!element)continue;
    const path=owners.get(elementId);
    if(!path)continue;
    const directContributions=[...Array.from(runtimeAncestors(byId,element)).reverse(),element].flatMap(owner=>{
      const contribution=direct(owner);
      return contribution?[contribution]:[];
    });
    // Sort each applicable contribution by its true authored scope:
    // inner definitions first, callers last; source order within one frame.
    // If malformed provenance does not establish one chain, fail closed.
    const ancestry=instancePathFor(path);
    const contributions=[...directContributions,...applied];
    if(!orderPresentationContributions(contributions,ancestry,c=>c.instancePath,c=>c.statementIndex)){
      const site=applied[0]!;
      const source=sourceFor(site.documentId);
      const statement=source?.statements[site.statementIndex];
      const physical=statement?.kind==="geometrySetApply"?statement.target.physicalSpan:undefined;
      const identity=runtime?.documentFor(site.documentId)?.sourceIdentity;
      diagnostics.push({severity:"error",code:"geometry-set-apply-unavailable",
        message:"apply の属性指定元の実体経路が一致しません。",line:statement?.line??1,column:1,
        ...(identity?.kind==="dependency-saved"&&physical?.segments.length===1
          ?{location:{source:identity,range:physical.segments[0]!}}:physical?{physicalSpan:physical}:{})});
      continue;
    }
    const hasLayer=applied.some(c=>c.layer!==undefined);
    const hasStyle=applied.some(c=>c.styles!==undefined);
    const layer=hasLayer?lastPresentationAttribute(contributions,c=>c.layer):undefined;
    const styles=hasStyle?contributions.flatMap(c=>c.styles??[]):undefined;
    attributes.set(elementId,{...(layer?{layer}:{}),...(styles?{style:styles}:{})});
  }
  return{attributes,diagnostics};
};
