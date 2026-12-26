import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

// #3087: intentionally scan the registered Extension Host test tree, not
// every React wait in the product. The AST, not source-line text, determines
// whether a polling callback observes a Start publication.
type WaitSite = {
  file:string;
  test:string;
  helper:string|null;
  line:number;
  branches:readonly string[];
  fingerprint:readonly string[];
};
type Exception = {
  file:string;
  test:string;
  helper:string|null;
  branch?:string;
  fingerprint:readonly string[];
  reason:string;
};

const exceptions:readonly Exception[]=[
  {
    file:"extensionReferencePick.test.ts",
    test:"#2907 completed external point argument %s",
    helper:null,
    branch:"then:mode===invalid default",
    fingerprint:["dual-refusal"],
    reason:"Invalid default permits a real refusal or Browse; requiring a successful Start would reject the valid refusal. Bound Start and Source edits remain forbidden."
  },
  {
    file:"extensionReferencePick.test.ts",
    test:"#2628 exact rendered shared Text anchor: $mode",
    helper:null,
    fingerprint:["mounted-delivery"],
    reason:"Mounted React Webview receipt is the oracle, distinct from the registered Host's postMessage transport."
  },
  {
    file:"extension.test.ts",
    test:"#1849 shares exact Canvas and Pick Rust work, but not across a saved dependency edit",
    helper:"pick",
    branch:"else:start",
    fingerprint:["held-successor-history"],
    reason:"The successor command is intentionally invoked while its predecessor's unpublished Rust evaluation is held. After observing cancellation/shared-work ownership and releasing Rust, this branch checks exact history and the sole surviving frame."
  }
];

const root=dirname(fileURLToPath(import.meta.url));
const testFiles=(directory:string):string[]=>readdirSync(directory,{withFileTypes:true}).flatMap(entry=>{
  const file=join(directory,entry.name);
  return entry.isDirectory()?testFiles(file):entry.isFile()&&/\.(?:test|spec)\.tsx?$/.test(entry.name)?[file]:[];
}).sort();

const isIdentifierNamed=(node:ts.Node|undefined,name:string):boolean=>
  !!node&&ts.isIdentifier(node)&&node.text===name;

// Resolve only local callback/constant aliases. This is not a separate
// TypeScript evaluator: ordinary waits on an already-selected request or a
// downstream result must not become Start waits merely because an arbitrary
// object variable was initialized elsewhere.
// Index each lexical statement list once. Repeatedly scanning the entire
// source-file declaration list for every call made the census CPU-bound.
const declarationIndexes=new WeakMap<ts.Block|ts.SourceFile,Map<string,ts.Node|undefined>>();
const declarationsIn=(scope:ts.Block|ts.SourceFile)=>{
  const cached=declarationIndexes.get(scope);
  if(cached)return cached;
  const declarations=new Map<string,ts.Node|undefined>();
  for(const statement of scope.statements){
    if(ts.isFunctionDeclaration(statement)&&statement.name&&!declarations.has(statement.name.text))
      declarations.set(statement.name.text,statement);
    if(ts.isVariableStatement(statement)){
      for(const declaration of statement.declarationList.declarations){
        if(ts.isIdentifier(declaration.name)&&!declarations.has(declaration.name.text))
          declarations.set(declaration.name.text,declaration.initializer);
      }
    }
  }
  declarationIndexes.set(scope,declarations);
  return declarations;
};
const localValue=(identifier:ts.Identifier):ts.Node|undefined=>{
  for(let scope:ts.Node|undefined=identifier.parent;scope;scope=scope.parent){
    if(ts.isFunctionLike(scope)&&scope.parameters.some(param=>isIdentifierNamed(param.name,identifier.text)))return undefined;
    if(!ts.isBlock(scope)&&!ts.isSourceFile(scope))continue;
    const declarations=declarationsIn(scope);
    if(declarations.has(identifier.text))return declarations.get(identifier.text);
  }
};

const normalizedCondition=(condition:ts.Expression):string=>{
  if(ts.isIdentifier(condition))return condition.text;
  if(ts.isBinaryExpression(condition)&&ts.isIdentifier(condition.left)&&ts.isStringLiteralLike(condition.right))
    return condition.left.text+condition.operatorToken.getText()+condition.right.text;
  return condition.getText();
};

const containsNode=(container:ts.Node,child:ts.Node)=>container.pos<=child.pos&&container.end>=child.end;

const roleFor=(node:ts.CallExpression)=>{
  let test="<unnamed test/helper>",helper:string|null=null;
  const branches:string[]=[];
  for(let parent:ts.Node|undefined=node.parent;parent;parent=parent.parent){
    if(ts.isIfStatement(parent)){
      if(containsNode(parent.thenStatement,node))branches.push("then:"+normalizedCondition(parent.expression));
      else if(parent.elseStatement&&containsNode(parent.elseStatement,node))branches.push("else:"+normalizedCondition(parent.expression));
    }else if(ts.isConditionalExpression(parent)){
      if(containsNode(parent.whenTrue,node))branches.push("then:"+normalizedCondition(parent.condition));
      else if(containsNode(parent.whenFalse,node))branches.push("else:"+normalizedCondition(parent.condition));
    }
    if(helper===null&&ts.isVariableDeclaration(parent)&&ts.isIdentifier(parent.name)&&parent.initializer&&
      (ts.isArrowFunction(parent.initializer)||ts.isFunctionExpression(parent.initializer)))helper=parent.name.text;
    if(helper===null&&ts.isFunctionDeclaration(parent)&&parent.name)helper=parent.name.text;
    if(ts.isCallExpression(parent)&&parent.arguments.length>1&&ts.isStringLiteralLike(parent.arguments[0])&&
      /^(?:it|test)(?:$|\.)/.test(parent.expression.getText())){
      test=parent.arguments[0].text;
      break;
    }
  }
  return {test,helper,branches};
};

const census=(file:string,text:string):WaitSite[]=>{
  const source=ts.createSourceFile(file,text,ts.ScriptTarget.Latest,true,file.endsWith(".tsx")?ts.ScriptKind.TSX:ts.ScriptKind.TS);
  const viNames=new Set(["vi"]),waitNames=new Set<string>();
  for(const statement of source.statements){
    if(!ts.isImportDeclaration(statement)||!ts.isStringLiteral(statement.moduleSpecifier))continue;
    const provider=statement.moduleSpecifier.text;
    const bindings=statement.importClause?.namedBindings;
    if(!bindings||!ts.isNamedImports(bindings))continue;
    for(const binding of bindings.elements){
      const original=(binding.propertyName??binding.name).text;
      if(provider==="vitest"&&original==="vi")viNames.add(binding.name.text);
      if((provider==="vitest"||provider.startsWith("@testing-library/"))&&original==="waitFor")waitNames.add(binding.name.text);
    }
  }
  const waitExpression=(expression:ts.Expression,visited=new Set<ts.Node>()):boolean=>{
    if(visited.has(expression))return false;
    visited.add(expression);
    if(ts.isParenthesizedExpression(expression))return waitExpression(expression.expression,visited);
    if(ts.isPropertyAccessExpression(expression))return ts.isIdentifier(expression.expression)&&viNames.has(expression.expression.text)&&expression.name.text==="waitFor";
    if(ts.isElementAccessExpression(expression))return ts.isIdentifier(expression.expression)&&viNames.has(expression.expression.text)&&
      ts.isStringLiteralLike(expression.argumentExpression)&&expression.argumentExpression.text==="waitFor";
    if(ts.isIdentifier(expression)){
      if(waitNames.has(expression.text))return true;
      const value=localValue(expression);
      return !!value&&ts.isExpression(value)&&waitExpression(value,visited);
    }
    return false;
  };
  const resolveLocal=(node:ts.Node,visited=new Set<ts.Node>()):ts.Node|undefined=>{
    if(visited.has(node))return undefined;
    visited.add(node);
    if(ts.isParenthesizedExpression(node))return resolveLocal(node.expression,visited);
    if(ts.isIdentifier(node)){
      const value=localValue(node);
      return value?resolveLocal(value,visited):undefined;
    }
    return node;
  };
  const startLiteral=(node:ts.Node|undefined):boolean=>{
    const value=node&&resolveLocal(node);
    return !!value&&ts.isStringLiteralLike(value)&&value.text==="referencePickStartRequest";
  };
  const messageType=(node:ts.Node|undefined):boolean=>!!node&&(
    ts.isPropertyAccessExpression(node)&&node.name.text==="type"||
    ts.isElementAccessExpression(node)&&ts.isStringLiteralLike(node.argumentExpression)&&node.argumentExpression.text==="type"||
    ts.isIdentifier(node)&&node.text==="type"
  );
  const hasMessageType=(node:ts.Node):boolean=>messageType(node)||!!ts.forEachChild(node,child=>hasMessageType(child)?true:undefined);
  const observesStartDiscriminant=(node:ts.Node):boolean=>{
    if(ts.isBinaryExpression(node)&&[
      ts.SyntaxKind.EqualsEqualsToken,ts.SyntaxKind.EqualsEqualsEqualsToken,
      ts.SyntaxKind.ExclamationEqualsToken,ts.SyntaxKind.ExclamationEqualsEqualsToken
    ].includes(node.operatorToken.kind))
      return messageType(node.left)&&startLiteral(node.right)||messageType(node.right)&&startLiteral(node.left);
    if(ts.isPropertyAssignment(node)&&(ts.isIdentifier(node.name)||ts.isStringLiteralLike(node.name))&&node.name.text==="type")
      return startLiteral(node.initializer);
    if(ts.isCaseClause(node)&&ts.isSwitchStatement(node.parent?.parent))
      return messageType(node.parent.parent.expression)&&startLiteral(node.expression);
    if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&node.arguments.some(startLiteral)){
      const {name,expression}=node.expression;
      if((name.text==="includes"||name.text==="indexOf")&&hasMessageType(expression))return true;
      if((name.text==="toBe"||name.text==="toEqual")&&ts.isCallExpression(expression)&&
          ts.isIdentifier(expression.expression)&&expression.expression.text==="expect")
        return expression.arguments.some(messageType);
    }
    return false;
  };
  const inspectCallback=(callback:ts.Node)=>{
    const visited=new Set<ts.Node>();
    let observesStart=false;
    const scan=(node:ts.Node,predicate:(node:ts.Node)=>boolean,seen=new Set<ts.Node>()):boolean=>{
      if(seen.has(node))return false;
      seen.add(node);
      if(predicate(node))return true;
      if(ts.isCallExpression(node)){
        const fn=resolveLocal(node.expression);
        if(fn&&(ts.isArrowFunction(fn)||ts.isFunctionExpression(fn)||ts.isFunctionDeclaration(fn))&&scan(fn,predicate,seen))return true;
      }
      return !!ts.forEachChild(node,child=>scan(child,predicate,seen)?true:undefined);
    };
    const transport=(node:ts.Node)=>ts.isPropertyAccessExpression(node)&&node.name.text==="postMessage";
    const graphProbe=(node:ts.Node)=>ts.isPropertyAccessExpression(node)&&node.name.text==="graphSnapshot"||
      ts.isPropertyAssignment(node)&&(ts.isIdentifier(node.name)||ts.isStringLiteralLike(node.name))&&node.name.text==="graphSnapshot";
    const visitFunction=(node:ts.Node)=>{
      const value=resolveLocal(node);
      if(value&&(ts.isArrowFunction(value)||ts.isFunctionExpression(value)||ts.isFunctionDeclaration(value)))visit(value);
    };
    const visit=(node:ts.Node)=>{
      if(visited.has(node))return;
      visited.add(node);
      if(observesStartDiscriminant(node))observesStart=true;
      // A Start packet can also be polled through its graph projection without
      // spelling its type. Limit this to the actual postMessage transport and
      // matcher/history selection; an existing request.graphSnapshot read or
      // a mounted UI graph wait is not a new publication oracle.
      if(ts.isCallExpression(node)&&ts.isPropertyAccessExpression(node.expression)&&
        ["find","findLast","some","toHaveBeenCalledWith","toHaveBeenLastCalledWith","toHaveBeenNthCalledWith"].includes(node.expression.name.text)&&
        scan(node.expression.expression,transport)&&node.arguments.some(argument=>{
          const value=resolveLocal(argument);
          return scan(argument,graphProbe)||!!value&&scan(value,graphProbe);
        }))observesStart=true;
      if(ts.isCallExpression(node)){
        // Follow lexical callable aliases and callback arguments, but never
        // ordinary object aliases (e.g. an already-read request).
        visitFunction(node.expression);
        for(const argument of node.arguments)visitFunction(argument);
      }
      ts.forEachChild(node,visit);
    };
    visitFunction(callback);
    return observesStart;
  };
  // Named exceptions must retain their distinct causal oracle, not just
  // mention its identifiers. Compare significant AST tokens for the specific
  // observation and the linked surrounding control flow, ignoring trivia.
  const tokens=(value:string):string=>{
    const scanner=ts.createScanner(ts.ScriptTarget.Latest,true,ts.LanguageVariant.Standard,value);
    const result:string[]=[];
    for(let token=scanner.scan();token!==ts.SyntaxKind.EndOfFileToken;token=scanner.scan())
      result.push(scanner.getTokenText());
    return result.join("\u0000");
  };
  // The same exception scope is searched for several exact token patterns.
  // Build its signature set once instead of rescanning every subtree for
  // each pattern. No change to token matching or the exception oracles.
  const tokenSignatures=new WeakMap<ts.Node,Set<string>>();
  const signaturesIn=(container:ts.Node):Set<string>=>{
    const cached=tokenSignatures.get(container);
    if(cached)return cached;
    const signatures=new Set<string>();
    const visit=(node:ts.Node)=>{
      signatures.add(tokens(node.getText(source)));
      ts.forEachChild(node,visit);
    };
    visit(container);
    tokenSignatures.set(container,signatures);
    return signatures;
  };
  const hasNode=(container:ts.Node,pattern:string):boolean=>signaturesIn(container).has(tokens(pattern));
  const fingerprintFor=(node:ts.CallExpression):string[]=>{
    const result:string[]=[];
    const callback=resolveLocal(node.arguments[0]!);
    if(!callback)return result;
    let scope:ts.Node=node;
    while(scope.parent){
      scope=scope.parent;
      if(ts.isCallExpression(scope)&&scope.arguments.length>1&&ts.isStringLiteralLike(scope.arguments[0])&&
        /^(?:it|test)(?:$|\.)/.test(scope.expression.getText()))break;
    }
    const cb=(...patterns:string[])=>patterns.every(pattern=>hasNode(callback,pattern));
    const outer=(...patterns:string[])=>patterns.every(pattern=>hasNode(scope,pattern));
    if(cb(
      'const request = replies().findLast(item => item.type === "referencePickStartRequest");',
      'expect(Boolean(request || mocks.showErrorMessage.mock.calls.length)).toBe(true)'
    )&&outer(
      'expect(replies().some(item => item.type === "referencePickStartRequest" && item.mode === "target-bound")).toBe(false)',
      'expect(patches).toEqual([])',
      'expect(doc.getText()).toBe(raw)'
    ))result.push("dual-refusal");
    if(cb(
      'const request = received.findLast(m => m.type === "referencePickStartRequest");',
      'if (!request?.graphSnapshot) throw Error(JSON.stringify({ received: received.map(m => m.type), sent: sent.map(m=>m.type), recentPanel: rig.replies().map(m => m.type), errors: errors.map(String), warning: mocks.showWarningMessage.mock.calls, errorsHost: mocks.showErrorMessage.mock.calls }));',
      'return request;'
    )&&outer(
      'panel.webview.postMessage.mockImplementation((message: ExtensionToVscodeMessage) => { received.push(message); deliver(message); return Promise.resolve(true); })',
      'track(Promise.resolve().then(() => act(() => window.dispatchEvent(new MessageEvent("message", { data })))))',
      'const mounted = render(createElement(VSCodeApp, { api }));',
      'await act(async () => { await rig.run(); })',
      'await flush()',
      'expect(sent.some(m => m.type === "referencePickResult" && m.status === "started")).toBe(true)'
    ))result.push("mounted-delivery");
    if(cb(
      'const frame = messages().slice(from).find(m => m.type === "referencePickStartRequest");',
      'if (!frame || !frame.graphSnapshot) throw new Error("Missing Host Pick projection");',
      'return frame;'
    )&&outer(
      'evaluate.mockImplementationOnce(async input => { await holdRust; return rust.evaluateInput(input); })',
      `try {
        await startPick();
        await vi.waitFor(() => expect(joinGraphRequest.mock.calls.length).toBe(joinCount + 1));
        canvasWait = requestCanvas(42, changed);
        await vi.waitFor(() => expect(joinGraphRequest.mock.calls.length).toBe(joinCount + 2));
        expect(evaluate).toHaveBeenCalledTimes(4);
        expect(joinGraphRequest.mock.results.at(-1)?.value).toBe(joinGraphRequest.mock.results.at(-2)?.value);
        await startPick();
        await vi.waitFor(() => expect(messages().slice(from)).toContainEqual(expect.objectContaining({ type: "referencePickCancelRequest" })));
      } finally {
        releaseRust();
      }`,
      'const successor = await pick(changed.publication.graph.revision, "target-bound", from, false);',
      'const canceled = messages().slice(from).find(m => m.type === "referencePickCancelRequest");',
      'expect(canceled?.requestId).not.toBe(successor.requestId)',
      'expect(messages().slice(from).filter(m => m.type === "referencePickStartRequest")).toHaveLength(1)'
    ))result.push("held-successor-history");
    return result;
  };
  const sites:WaitSite[]=[];
  const walk=(node:ts.Node)=>{
    if(ts.isCallExpression(node)&&node.arguments[0]&&waitExpression(node.expression)){
      if(inspectCallback(node.arguments[0])){
        const role=roleFor(node);
        // Only an explicitly named exception can be accepted. Every other
        // Start wait is still reported, but cannot need a causal fingerprint.
        const namedException=exceptions.some(exception=>matchesRole({file,...role},exception));
        sites.push({
          file,...role,line:source.getLineAndCharacterOfPosition(node.getStart(source)).line+1,
          fingerprint:namedException?fingerprintFor(node):[]
        });
      }
    }
    ts.forEachChild(node,walk);
  };
  walk(source);
  return sites;
};

const matchesRole=(site:Pick<WaitSite,"file"|"test"|"helper"|"branches">,exception:Exception):boolean=>
  site.file===exception.file&&site.test===exception.test&&site.helper===exception.helper&&
  (!exception.branch||site.branches.includes(exception.branch));
const matches=(site:WaitSite,exception:Exception):boolean=>
  matchesRole(site,exception)&&exception.fingerprint.every(role=>site.fingerprint.includes(role));

const violations=(sites:readonly WaitSite[],allowed:readonly Exception[]=exceptions):string[]=>{
  const issues=sites.filter(site=>!allowed.some(exception=>matches(site,exception))).map(site=>
    `Unclassified Pick start wait: ${site.file}:${site.line} / ${site.test}${site.helper?"/"+site.helper:""}`);
  for(const exception of allowed){
    const count=sites.filter(site=>matches(site,exception)).length;
    if(count!==1)issues.push(`Expected exactly one classified wait for ${exception.file} / ${exception.test}${exception.helper?"/"+exception.helper:""}; found ${count}: ${exception.reason}`);
  }
  return issues;
};

describe("#3087 registered Pick start wait census",()=>{
  it("classifies every remaining Start polling oracle by named test, helper and reason",()=>{
    const sites=testFiles(root).flatMap(file=>census(relative(root,file),readFileSync(file,"utf8")));
    expect(violations(sites)).toEqual([]);
    expect(sites).toHaveLength(exceptions.length);
  });

  it("rejects a new fixed Start wait even with local callback, discriminant and wait aliases",()=>{
    const source=`
      import { vi as vt } from "vitest";
      import { waitFor as wait } from "@testing-library/react";
      it("new registered Pick",async()=>{
        const type = "referencePickStartRequest";
        const start = () => replies().find(message=>message.type===type);
        const poll=vt["waitFor"];
        await poll(start,{timeout:10000});
      });
      it("direct positive", async()=> { await vi.waitFor(()=>expect(replies().find(x=>x.type==="referencePickStartRequest")).toBeDefined()); });
      it("imported wait matcher",async()=>{await wait(()=>expect(post).toHaveBeenCalledWith(expect.objectContaining({type:"referencePickStartRequest"})));});
    `;
    const sites=census("new.test.ts",source);
    expect(sites.map(site=>site.test)).toEqual(["new registered Pick","direct positive","imported wait matcher"]);
    expect(violations(sites,[])).toEqual([
      expect.stringContaining("new.test.ts:"),
      expect.stringContaining("direct positive"),
      expect.stringContaining("imported wait matcher")
    ]);
  });

  it("follows recursive local callable and literal aliases, without following ordinary request values",()=>{
    const source=`
      it("predicate",async()=>{
        const isStart=m=>m.type==='referencePickStartRequest';
        await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());
      });
      it("callback alias",async()=>{
        const first=()=>replies().find(m=>m.type==='referencePickStartRequest');
        const cb=first;
        await vi.waitFor(cb);
      });
      it("tag alias",async()=>{
        const kind='referencePickStartRequest'; const tag=kind;
        await vi.waitFor(()=>expect(replies().find(m=>m.type===tag)).toBeDefined());
      });
      it("predicate alias and cycle",async()=>{
        const type='referencePickStartRequest'; const tag=type;
        const isStart=m=>m.type===tag;
        const predicate=isStart;
        const select=()=>replies().find(predicate);
        const nested=select; const alias=nested;
        await vi.waitFor(()=>expect(alias()).toBeDefined());
        const a=b; const b=a;
        await vi.waitFor(a);
      });
      it("already observed",async()=>{
        const find=()=>replies().find(m=>m.type==='referencePickStartRequest');
        const request=find(); const alias=request;
        await vi.waitFor(()=>expect(alias.requestId).toBe(3));
      });
    `;
    const sites=census("new.test.ts",source);
    expect(sites.map(site=>site.test)).toEqual(["predicate","callback alias","tag alias","predicate alias and cycle"]);
    expect(violations(sites,[])).toHaveLength(4);
  });

  it("preserves lexical shadowing when reusing declaration indexes",()=>{
    const sites=census("new.test.ts",`
      const isStart=m=>m.type==="referencePickStartRequest";
      it("outer predicate",async()=>{await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());});
      it("shadowed binding",async()=>{
        let isStart;
        await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());
      });
      it("shadowed parameter",async(isStart)=>{
        await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());
      });
      it("inner predicate",async()=>{
        const isStart=m=>m.type==="referencePickResult";
        {
          const isStart=m=>m.type==="referencePickStartRequest";
          await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());
        }
        await vi.waitFor(()=>expect(replies().find(isStart)).toBeDefined());
      });
    `);
    expect(sites.map(site=>site.test)).toEqual(["outer predicate","inner predicate"]);
  });

  it("rejects weakened causal oracles even inside the three named exceptions",()=>{
    const check=(exception:Exception,before:string,after:string)=>{
      const source=readFileSync(join(root,exception.file),"utf8");
      expect(source).toContain(before);
      const original=census(exception.file,source).filter(site=>site.test===exception.test);
      expect(violations(original,[exception])).toEqual([]);
      const mutated=census(exception.file,source.replace(before,after)).filter(site=>site.test===exception.test);
      expect(violations(mutated,[exception])).toEqual([
        expect.stringContaining("Unclassified Pick start wait"),expect.stringContaining("found 0")
      ]);
    };
    check(exceptions[0]!,
      'expect(Boolean(request || mocks.showErrorMessage.mock.calls.length)).toBe(true);',
      'const diagnostic=mocks.showErrorMessage.mock.calls; expect(Boolean(request)).toBe(true);');
    check(exceptions[1]!,
      'received.push(message);\n        deliver(message);',
      'received.push(message);');
    check(exceptions[2]!,
      'finally {\n        releaseRust();\n      }',
      'finally {\n        const release=releaseRust;\n      }');
  });

  it("detects implicit graph Start publication probes on registered transport only",()=>{
    const sites=census("new.test.ts",`
      it("graph matcher",async()=>{await vi.waitFor(()=>expect(panel.webview.postMessage).toHaveBeenCalledWith(expect.objectContaining({graphSnapshot:expect.any(Object)})));});
      it("graph finder",async()=>{await vi.waitFor(()=>{const frame=vi.mocked(panel.webview.postMessage).mock.calls.map(x=>x[0]).find(x=>x?.graphSnapshot); if(!frame)throw Error("missing");return frame;});});
      it("existing graph result",async()=>{await vi.waitFor(()=>expect(requests).toContainEqual(request.graphSnapshot!.result));});
      it("generic UI graph",async()=>{await vi.waitFor(()=>expect(screen.queryByText("graphSnapshot")).toBeVisible());});
      it("unrelated transport and prior graph",async()=>{await vi.waitFor(()=>{expect(panel.webview.postMessage).toHaveBeenCalledWith(request);expect(request.graphSnapshot?.result).toBeDefined();});});
    `);
    expect(sites.map(site=>site.test)).toEqual(["graph matcher","graph finder"]);
    expect(violations(sites,[])).toHaveLength(2);
  });

  it("keeps independent UI, result and already-observed request waits outside the census",()=>{
    expect(census("unrelated.test.ts",`
      it("draw and confirm",async()=>{
        const request=messages.find(x=>x.type==="referencePickStartRequest");
        // A comment or UI text mentioning the discriminant is not a wait.
        await vi.waitFor(()=>expect(screen.getByText("referencePickStartRequest")).toBeVisible());
        await vi.waitFor(()=>expect(request.requestId).toBe(3));
        await vi.waitFor(()=>expect(events.find(e=>e.type==="referencePickResult")).toBeDefined());
      });
    `)).toEqual([]);
  });

  it("does not turn an allowed test name into a blanket exemption for other branches or extra waits",()=>{
    const source=`
      it("#2907 completed external point argument %s",async()=>{
        if(mode === "invalid default"){
          await vi.waitFor(() => {
            const request = replies().findLast(item => item.type === "referencePickStartRequest");
            expect(Boolean(request || mocks.showErrorMessage.mock.calls.length)).toBe(true);
          });
          expect(replies().some(item => item.type === "referencePickStartRequest" && item.mode === "target-bound")).toBe(false);
          expect(patches).toEqual([]);
          expect(doc.getText()).toBe(raw);
        }
        await vi.waitFor(()=>expect(replies().find(x=>x.type==="referencePickStartRequest")).toBeDefined());
      });
    `;
    const sites=census("extensionReferencePick.test.ts",source);
    expect(violations(sites,[exceptions[0]!])).toEqual([expect.stringContaining("Unclassified Pick start wait")]);
    const allowed=sites[0]!;
    expect(violations([allowed,{...allowed,line:99}],[exceptions[0]!])).toEqual([expect.stringContaining("found 2")]);
    expect(violations([],[exceptions[0]!])).toEqual([expect.stringContaining("found 0")]);
    expect(violations([{...allowed,file:"other.test.ts"}],[exceptions[0]!])).toEqual([
      expect.stringContaining("Unclassified Pick start wait"),expect.stringContaining("found 0")
    ]);
  });
});
