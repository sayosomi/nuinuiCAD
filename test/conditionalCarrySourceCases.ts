// Exact authored Source edit oracles for #3202; no compiler-derived ranges.
export type ConditionalCarryScope = "root"|"example"|"module"|"saved";
export type ConditionalCarrySourceForm = "if-direct"|"if-alias"|"match-direct"|"coalesce-direct"|"conditional-initializer";
export const conditionalCarrySourceCases = (scope:ConditionalCarryScope,form:ConditionalCarrySourceForm) => {
  const initial=form==="conditional-initializer"?"Initial":"Seed";
  const alias=form==="if-alias";
  const selection=form==="match-direct"?"match side { @left => Following @right => Seed }":
    form==="coalesce-direct"?"Maybe ?? Seed":"if(i==0){Following}else{Seed}";
  const loop=form==="match-direct"?["const Sides:choice(left,right)[]=[@left,@right]",`for side in Sides carry Q:point[]=${initial} {`]:
    [`for i in range(min:0,max:1,step:1) carry Q:point[]=${initial} {`];
  const body=["const Seed:point[]=[(N+3,4)]","const Following:point[]=[(N+7,8)]",
    ...(form==="conditional-initializer"?["const Initial:point[]=if(N==0){Seed}else{Following}"]:[]),
    ...loop,"point Incoming=from(source:Q[0])",
    ...(form==="coalesce-direct"?["const Maybe:point[]?=if(i==0){Following}"]:[]),
    ...(alias?[`const Choice:point[]=${selection}`]:[]),
    `next Q=${alias?"Choice":selection}`,"}","point Result=from(source:Q[0])"];
  const lib=scope==="saved"?["nui 1","export module T(N:number){",...body,"}"].join("\n"):"nui 1";
  const root=scope==="saved"?["nui 1",'import "./lib.nui" as lib',"instance One=lib::T(N:0)","instance Two=lib::T(N:100)"].join("\n"):
    ["nui 1",...(scope==="module"?["module T(N:number){",...body,"}","instance One=T(N:0)","instance Two=T(N:100)"]:
    scope==="example"?["example {","const N:number=0",...body,"}"]:["const N:number=0",...body])].join("\n");
  const owner=scope==="saved"?"lib.nui" as const:"root.nui" as const;
  const source=scope==="saved"?lib:root;
  const range=(context:string,name:string)=>{
    const start=source.indexOf(context),relative=context.indexOf(name);
    if(start<0||relative<0||source.indexOf(context,start+1)>=0)throw Error("Ambiguous #3202 fixture "+context);
    return {from:start+relative,to:start+relative+name.length};
  };
  const selectionContext=alias?`const Choice:point[]=${selection}`:`next Q=${selection}`;
  const seedRanges=[range("const Seed:", "Seed"),range(form==="conditional-initializer"?"const Initial:point[]=if(N==0){Seed}else{Following}":`carry Q:point[]=${initial} {`,"Seed"),range(selectionContext,"Seed")];
  const followingRanges=[range("const Following:","Following"),
    ...(form==="conditional-initializer"?[range("const Initial:point[]=if(N==0){Seed}else{Following}","Following")]:[]),
    range(form==="coalesce-direct"?"const Maybe:point[]?=if(i==0){Following}":selectionContext,"Following")];
  const targets=[{name:"Seed",ranges:seedRanges},{name:"Following",ranges:followingRanges},
    ...(form==="conditional-initializer"?[{name:"Initial",ranges:[range("const Initial:","Initial"),range("carry Q:point[]=Initial {","Initial")]}]:[]),
    ...(alias?[{name:"Choice",ranges:[range("const Choice:","Choice"),range("next Q=Choice","Choice")]}]:[]),
    ...(form==="coalesce-direct"?[{name:"Maybe",ranges:[range("const Maybe:","Maybe"),range("next Q=Maybe ?? Seed","Maybe")]}]:[])];
  const expected=scope==="module"||scope==="saved"?[[3,4],[103,4]] as const:[[3,4]] as const;
  const incoming=scope==="module"||scope==="saved"?
    [[3,4],[7,8],[form==="conditional-initializer"?107:103,form==="conditional-initializer"?8:4],[107,8]] as const:
    [[3,4],[7,8]] as const;
  return {root,lib,owner,source,targets,expected,incoming,range};
};
