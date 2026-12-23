import { describe, expect, it } from "vitest";
import { createNuiLanguageSession } from "@nuinuicad/nui-language";

const optionsAt=(source:string,token:string)=>{
  const caret=source.lastIndexOf(token)+token.length;
  return createNuiLanguageSession(source,{stagedRootScalarReferenceRoles:true}).completion(caret)?.candidates??[];
};

describe("reference candidates from the one registered source language query",()=>{
  it.each([1,5])("resolves later and qualified declaration identities at namespace depth %s",depth=>{
    const names=Array.from({length:depth},(_,i)=>"N"+i);
    const source=["nui 1",...names.map(n=>"namespace "+n+" {"),
      "point A=coordinate(x:0,y:0)","line AB=segment(start:A,end:(1,0))",
      "point Use=offset(from: A,dx:1,dy:0)","point Later=coordinate(x:2,y:0)",...names.map(()=>"}"),
      "point Outside=offset(from: "+names.join("::")+"::A,dx:1,dy:0)"].join("\n");
    const internal=optionsAt(source,"from: ").map(c=>c.label);
    expect(internal).toContain(names.join("::")+"::A");
    const inside=source.slice(0,source.indexOf("\npoint Outside"));
    const labels=optionsAt(inside,"from: ").map(c=>c.label);
    expect(labels).toContain("A");expect(labels).toContain("Later");expect(labels).not.toContain("Use");
    expect(optionsAt(inside.replace("offset(from: A,dx:1,dy:0)","onLine(from: AB#start,distance:1)"),"from: ").map(c=>c.label)).toContain("AB#start");
  });
  it("keeps point and path operand roles separate",()=>{
    const base="nui 1\npoint A=coordinate(x:0,y:0)\nline AB=segment(start:(0,0),end:(1,0))\n";
    const points=optionsAt(base+"point P=offset(from: A,dx:0,dy:0)","from: ").map(c=>c.label);
    const paths=optionsAt(base+"line L=offset(sources:[AB],distance:1,side:@left)","sources:[").map(c=>c.label);
    expect(points).toContain("A");expect(points).not.toContain("AB");
    expect(paths).toContain("AB");expect(paths).not.toContain("A");
  });
});
