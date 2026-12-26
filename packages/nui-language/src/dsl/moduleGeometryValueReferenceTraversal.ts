import {optionalMatchBinderId,type AuthoredOptionalMatchBinding} from "../scalars/optionalMatchBinder";
import type {
  ModuleArgumentSemantic,ModuleGeometryReferenceSemantic,ModuleGeometryValueExpressionSemantic,ModuleScalarExpressionSemantic
} from "./moduleSemanticTypes";

export type ModuleGeometryOccurrenceInput = {
  span?: { start: number; end: number };
  nameSpan?: { start: number; end: number };
  elementNameSpan?: { start: number; end: number };
  propertySpan?: { start: number; end: number };
  target: unknown;
};

export const addModuleGeometryValueExpressionOccurrences = (
  expression: ModuleGeometryValueExpressionSemantic,
  addGeometry: (reference: ModuleGeometryOccurrenceInput) => void,
  addScalarReferences?: (scalar: ModuleScalarExpressionSemantic) => void,
  addCollectionReference?: (collection: Extract<ModuleArgumentSemantic, { kind: "collection" }>) => void,
  withMatchArm?: (binderId:string,name:string,declarationSpan:{start:number;end:number},bodySpan:{start:number;end:number},visit:()=>void)=>void
) => {
  const addScalar = (scalar: ModuleScalarExpressionSemantic | null) => {
    if (scalar) addScalarReferences?.(scalar);
    for (const property of scalar?.geometryProperties ?? []) addGeometry(property);
    for (const argument of scalar?.geometryBuiltinArguments ?? []) visitGeometryReference(argument.reference);
  };
  function visitGeometryReference(reference:ModuleGeometryReferenceSemantic):void{
    addGeometry(reference);
    // The selected member's authored ordinal and coordinate operands have
    // their own lexical scalar receipts even when the outer geometry
    // result is represented by a single typed target.
    const target=reference.target;
    if(target?.kind==="collectionIndex"||target?.kind==="forGroupOccurrence")addScalar(target.index);
    if(reference.coordinate){addScalar(reference.coordinate.x);addScalar(reference.coordinate.y);}
  }
  const visitConstruction = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const child of value) visitConstruction(child);
      return;
    }
    if ("expectedGeometryKind" in value && "resolution" in value && "span" in value) {
      visitGeometryReference(value as ModuleGeometryReferenceSemantic);
      return;
    }
    if ("ast" in value && "geometryProperties" in value) {
      addScalar(value as ModuleScalarExpressionSemantic);
      return;
    }
    if ("kind" in value && value.kind === "collection" && "targetValueId" in value) {
      addCollectionReference?.(value as Extract<ModuleArgumentSemantic, { kind: "collection" }>);
      return;
    }
    for (const child of Object.values(value)) visitConstruction(child);
  };
  const visit = (current: ModuleGeometryValueExpressionSemantic): void => {
    if (current.kind === "reference") {
      visitGeometryReference(current.reference);
      return;
    }
    if (current.kind === "construction") {
      visitConstruction(current.construction);
      return;
    }
    if (current.kind === "if") {
      addScalar(current.condition);
      if (current.thenBranch) visit(current.thenBranch);
      if (current.elseBranch) visit(current.elseBranch);
      return;
    }
    if (current.kind === "none") return;
    if (current.kind === "coalesce") {
      visit(current.left);
      visit(current.right);
      return;
    }
    addScalar(current.scrutinee);
    if (current.geometryScrutinee) visitGeometryReference(current.geometryScrutinee);
    for (const arm of current.arms) if (arm.expression) {
      const body=arm.expression;
      if (withMatchArm && arm.label==="some"&&arm.binder&&arm.binderSpan)
        withMatchArm(optionalMatchBinderId(current.span.start,arm.labelSpan.start,arm.binderSpan.start),arm.binder,arm.binderSpan,body.span,()=>visit(body));
      else visit(body);
    }
  };
  visit(expression);
};

/** Exact lexical declaration and uses of geometry-result optional matches. */
export const authoredGeometryValueMatchBindings = (expression:ModuleGeometryValueExpressionSemantic):readonly AuthoredOptionalMatchBinding[] => {
  const sites:Array<AuthoredOptionalMatchBinding & {referenceSpans:{start:number;end:number}[]}>=[],active=new Map<string,typeof sites[number]>();
  const read=(target:unknown,span:{start:number;end:number}|undefined)=>{
    if(!span||!target||typeof target!=="object"||!("binderId" in target)||typeof target.binderId!=="string")return;
    const site=active.get(target.binderId);
    if(site&&span.start>=site.bodySpan.start&&span.end<=site.bodySpan.end&&
      !site.referenceSpans.some(row=>row.start===span.start&&row.end===span.end))site.referenceSpans.push(span);
  };
  addModuleGeometryValueExpressionOccurrences(expression,ref=>read(ref.target,ref.nameSpan??ref.elementNameSpan),
    scalar=>scalar.references.forEach(ref=>read(ref.target,ref.nameSpan)),undefined,(id,name,declarationSpan,bodySpan,visit)=>{
      const prior=active.get(id),site={name,binderId:id,declarationSpan,bodySpan,referenceSpans:[] as {start:number;end:number}[]};
      sites.push(site);active.set(id,site);
      try{visit();}finally{if(prior)active.set(id,prior);else active.delete(id);}
    });
  return sites;
};
