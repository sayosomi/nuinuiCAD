// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { expect, it } from "vitest";
import { structuredRegressionWitnesses, structuredSpellingEvidence } from "../../packages/nui-language/test-support/referenceSpellingStructuredLedger";

it("keeps the direction ledger bound to its exact independently executed regression witnesses",()=>{
  const required=new Set(structuredSpellingEvidence.flatMap(row=>[row.shorten,row.expand].flatMap(disposition=>
    disposition.kind==="proved"&&disposition.evidence.endsWith(".test.ts")?[disposition.evidence]:[])));
  expect([...required].sort()).toEqual(Object.keys(structuredRegressionWitnesses).sort());
  for(const file of required){
    const suite=readFileSync(resolve(process.cwd(),"src/dsl",file),"utf8");
    expect(suite).toContain("queryDslReferenceSpellingEdits");
    for(const name of structuredRegressionWitnesses[file]!)expect(suite).toContain(JSON.stringify(name));
  }
});
