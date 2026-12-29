import { expect, it } from "vitest";
import { compileFreshCanonicalText, isLastGoodDslDocument } from "../document/canonicalDocument";
import { optionalMatchBinderId } from "../scalars/optionalMatchBinder";

it.each([false,true])("Record geometry constructor references preserve the authored arm identity, coalesce=%s",coalesce=>{
  const source=["nui 1","record Q(p:point?,q:point)","const V:number=137","const Captured:number?=137",
    "const Maybe:Q?=none",
    `const Selected:Q=match Captured {none=>Q(p:none,q:coordinate(x:1/0,y:0)) some V=>${coalesce?"Maybe ?? ":""}Q(p:coordinate(x:V,y:17),q:coordinate(x:V+9,y:31))}`,
    "point R=from(source:Selected.q)"].join("\n");
  const compiled=compileFreshCanonicalText(source,true,true).currentCompiled;
  expect(compiled.diagnostics).toEqual([]);
  if(!isLastGoodDslDocument(compiled))throw Error("Expected compiled Record match");
  const analysis=compiled.moduleSemanticAnalysis??compiled.sourceSemanticAnalysis;
  const selected=[...analysis!.rootRecordValuesByStatementId.values()].find(value=>value.value.name==="Selected")!;
  const match=selected.valueExpression;
  if(match?.kind!=="match")throw Error("Expected authored match");
  const arm=match.arms.find(candidate=>candidate.label==="some")!;
  const expected=optionalMatchBinderId(match.span.start,arm.labelSpan.start,arm.binderSpan!.start);
  const constructor=arm.expression?.kind==="coalesce"?arm.expression.right:arm.expression;
  if(constructor?.kind!=="constructor")throw Error("Expected authored constructor");
  const references=constructor.constructor.fields.flatMap(field=>{
    const expr=field.valueExpression;
    if(expr?.kind!=="geometry"||expr.expression?.kind!=="construction"||expr.expression.construction.kind!=="coordinate")return [];
    return expr.expression.construction.x?.references.filter(reference=>reference.name==="V")??[];
  });
  expect(references).toHaveLength(2);
  for(const ref of references)expect(ref.target).toMatchObject({
    kind:"valueForBinder",binderId:expected,statementId:selected.value.statementId,sourceElementType:{kind:"number"}
  });
});
