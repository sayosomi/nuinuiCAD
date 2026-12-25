import { constructionSpecsFor } from "./dslConstructions";
import { parseDslConstructionInvocation } from "./dslCallParser";
import { isModuleGeometryInterfaceAssignable } from "./moduleGeometryInterfaces";
import { parseBezierKnots } from "./dslBezierKnots";
import type { DslStatement } from "./dslTypes";
import {
 numericGeometryStaticTargetForConstruction,numericGeometryStaticTargetForModuleInterface,
 type NumericGeometryStaticTarget
} from "../geometry/numericGeometryProperties";

/** The same registry-backed pure call identity serves Source argument roles
 * and concrete property readers. A declared path still has its broad
 * interface when passed to a parameter or read through an alias. */
export const parsePureGeometryConstructionInvocation=(raw:string,type:"point"|"line"|"path",spanOffset=0)=>{
 const name=raw.match(/^[A-Za-z_][A-Za-z0-9_]*(?=\s*\()/)?.[0];
 const specs=name?constructionSpecsFor(name).filter(spec=>spec.pureValueInterface&&
   isModuleGeometryInterfaceAssignable(spec.pureValueInterface,type)):[];
 if(specs.length!==1)return null;
 const spec=specs[0]!;
 const parsed=parseDslConstructionInvocation(raw,{spec,spanOffset,allowCommonArguments:false});
 return {spec,parsed};
};

/** Direct, complete const constructors expose the same concrete geometry
 * family as their drawable counterpart. Non-construction/guarded/aliased
 * values retain the declared static interface; no runtime-kind guessing. */
export const numericStaticTargetForGeometryValueStatement=(statement:DslStatement|undefined):NumericGeometryStaticTarget|null=>{
 if(statement?.kind!=="typedDeclaration"||statement.bindingKind!=="const")return null;
 const type=statement.valueType?.kind;
 if(type!=="point"&&type!=="line"&&type!=="path")return null;
 const raw=statement.initializer;
 const direct=parsePureGeometryConstructionInvocation(raw,type);
 const call=direct?.parsed.invocation;
 if(!direct||!call||direct.parsed.diagnostics.length||call.callSpan.end!==raw.length-1)
   return numericGeometryStaticTargetForModuleInterface(type);
 const knots=call.args.find(argument=>argument.key==="intermediates");
 const count=direct.spec.category==="curve"&&direct.spec.construction==="bezier"?
   (knots?parseBezierKnots(raw,knots.valueSpan).knots.length:0):undefined;
 return numericGeometryStaticTargetForConstruction(direct.spec.category,direct.spec.construction,
   {intermediatePointCount:count})??numericGeometryStaticTargetForModuleInterface(type);
};


/** A directly authored arc const has its concrete center, while a broad
 * path/line interface or alias only exposes the standard endpoints. */
export const geometryValueSupportsDerivedPoint=(statement:DslStatement|undefined,pointKey:string):boolean=>{
 const target=numericStaticTargetForGeometryValueStatement(statement);
 if(!target)return false;
 if(pointKey==="center")return target.kind==="family"&&target.family==="arc";
 return (pointKey==="start"||pointKey==="end")&&
   (target.kind==="family"?target.family!=="point":target.interfaceType!=="point");
};
