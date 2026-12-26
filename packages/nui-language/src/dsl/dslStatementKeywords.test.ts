import { expect, it } from "vitest";
import { dslStatementKeywords, isTemplateHoleRecoveryBoundary } from "./dslStatementKeywords";

it("#2924 lexical recovery does not misread keyword-shaped scalar operand punctuation as a declaration",()=>{
  for(const keyword of Object.values(dslStatementKeywords)){
    for(const tail of [" ,"," [0]"," +"," -"," #length"," == 3"," : 3", "?.x"," and (true)"," or true"]){
      expect(isTemplateHoleRecoveryBoundary(keyword+tail,()=>[], '"'),keyword+tail).toBe(false);
    }
  }
});

it.each(["point Later=coordinate(x:1,y:2)","const X: number = 7","line '名前' = segment(start:A,end:B)",
  "namespace G {","module M(x:number) {","if(true) { // comment","for x in range(1,2) {","example {",
  "point P in draft = coordinate(x:1,y:2)","extend AB#end(to:(30,0))","move G::AB(from:(0,0),to:(10,0))","example [Guide] {","edge [A#start,B#end](index:0)","export { Out:A }",'import "./lib.nui" as lib',"layer Mark"])("#2924 lexical recovery recognizes a positive independent statement header %s",line=>{
  expect(isTemplateHoleRecoveryBoundary(line,()=>[], '"')).toBe(true);
});
