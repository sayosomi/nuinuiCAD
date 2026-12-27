import { describe, expect, it } from "vitest";
import { compileDslDocument, type CompiledDslDocument, type DslDocumentData } from "@nuinuicad/nui-language";
import { dslTextForElements } from "@nuinuicad/nui-language";
import { isElementDslStatement, parseDsl } from "@nuinuicad/nui-language";
import type { CadElementType } from "../types/geometry";
import { reconcileStatements, type ReconcileResult } from "@nuinuicad/nui-language/document";

// 決定論的ID生成器(テスト再現性のため createCadElementId は使わない)。
const testIdFactory = () => {
  let counter = 0;
  return (type: CadElementType) => `new-${type}-${(counter += 1)}`;
};

const reconcileSources = (
  oldSource: string,
  newSource: string
): { old: CompiledDslDocument; next: CompiledDslDocument; result: ReconcileResult } => {
  const parsedOld = parseDsl(oldSource);
  const hasTypedDeclarations = parsedOld.statements.some((statement) => statement.kind === "typedDeclaration");
  let initialIdentity = 0;
  const initial = hasTypedDeclarations
    ? reconcileStatements({
      namespaceTransition:true,
      oldStatements: [],
      oldLines: [],
      oldElementIds: new Map(),
      oldStatementIds: new Map(),
      newStatements: parsedOld.statements,
      newLines: oldSource.split("\n")
    }, {
      createId: (type) => `initial-${type}-${++initialIdentity}`,
      createStatementId: () => `initial-statement-${++initialIdentity}`
    })
    : null;
  const old = compileDslDocument(oldSource, initial ? {
    assignedElementIds: initial.assignedIds,
    assignedStatementIds: initial.assignedIds,
    preparsed: parsedOld
  } : undefined);
  expect(old.statementMap, "old document must compile").not.toBeNull();
  const normalized = newSource.replace(/\r\n/g, "\n");
  const parsedNew = parseDsl(normalized);
  const result = reconcileStatements(
    {
      namespaceTransition:true,
      oldStatements: old.statements,
      oldLines: old.sourceLines,
      oldElementIds: old.statementMap!.elementIdByStatementIndex,
      oldStatementIds: old.statementMap!.statementIdByStatementIndex,
      newStatements: parsedNew.statements,
      newLines: normalized.split("\n")
    },
    { createId: testIdFactory() }
  );
  const next = compileDslDocument(normalized, {
    assignedElementIds: result.assignedIds,
    assignedStatementIds: result.assignedIds
  });
  expect(next.statementMap, "reconciled document must compile").not.toBeNull();
  return { old, next, result };
};

const idByName = (compiled: CompiledDslDocument, name: string) => {
  const element = compiled.document!.elements.find((item) => item.name === name);
  expect(element, `element ${name}`).toBeDefined();
  return element!.id;
};

const stageOfName = (compiled: CompiledDslDocument, result: ReconcileResult, name: string) => {
  const statementIndex = compiled.statements.findIndex(
    (statement) => isElementDslStatement(statement) && statement.name === name
  );
  expect(statementIndex, `statement ${name}`).toBeGreaterThanOrEqual(0);
  return result.stageByNewStatementIndex.get(statementIndex);
};

const reconcileElements = (
  oldElements: DslDocumentData["elements"],
  newElements: DslDocumentData["elements"]
) => reconcileSources(dslTextForElements(oldElements), dslTextForElements(newElements));

describe("statementReconciler 仕様表", () => {
  it("#2056 reconciles an authored carry next as a non-geometry identity", () => {
    const source = "nui 1\nconst N:number=2\nfor i in range(min:0,max:N,step:1) carry Sum:number=0 {\n next Sum=Sum+i\n}\npoint R=coordinate(x:Sum,y:0)";
    const {old,next,result}=reconcileSources(source,source.replace("Sum+i","Sum+i+1"));
    const oldIndex=old.statements.findIndex(statement=>statement.kind==="next");
    const newIndex=next.statements.findIndex(statement=>statement.kind==="next");
    expect(oldIndex).toBeGreaterThanOrEqual(0);
    expect(newIndex).toBeGreaterThanOrEqual(0);
    const id=old.statementMap!.statementIdByStatementIndex!.get(oldIndex);
    expect(id).toMatch(/^initial-statement-/);
    expect(result.assignedIds.get(newIndex)).toBe(id);
    expect(next.statementMap!.statementIdByStatementIndex!.get(newIndex)).toBe(id);
    expect(next.statementMap!.elementIdByStatementIndex.has(newIndex)).toBe(false);
  });

  it("#2398 keeps the adjacent same-line const identity when the first initializer changes", () => {
    const source = 'nui 1\nmodule M() {\n  export { const A: number = 12, const B: number = 19 }\n}';
    const result = reconcileSources(source, source.replace("= 12", "= 13"));
    const id = (compiled: CompiledDslDocument, name: string) => compiled.statementMap!.statementIdByStatementIndex!.get(
      compiled.statements.findIndex(statement => statement.kind === "typedDeclaration" && statement.name === name)
    );
    expect(id(result.old, "A")).toBeDefined();
    expect(id(result.old, "B")).toBeDefined();
    expect(id(result.old, "A")).not.toBe(id(result.old, "B"));
    expect(id(result.next, "B")).toBe(id(result.old, "B"));
  });

  it("inherits opaque identities for renamed module definitions and instances across insertion", () => {
    const oldSource = [
      "nui 1",
      "module M() {",
      "  point Inner = coordinate(x: 0, y: 0)",
      "}",
      "instance Instance = M()"
    ].join("\n");
    const newSource = [
      "nui 1",
      "point Unrelated = coordinate(x: 10, y: 10)",
      "module Renamed() {",
      "  point Inner = coordinate(x: 0, y: 0)",
      "}",
      "instance RenamedInstance = Renamed()"
    ].join("\n");
    const oldStatements = parseDsl(oldSource).statements;
    let nextId = 0;
    const first = reconcileStatements(
      {
        oldStatements: [],
        oldLines: [],
        oldElementIds: new Map(),
        oldStatementIds: new Map(),
        newStatements: oldStatements,
        newLines: oldSource.split("\n")
      },
      {
        createId: (type) => `element:${type}:${++nextId}`,
        createStatementId: (kind) => `statement:${kind}:${++nextId}`
      }
    );
    const newStatements = parseDsl(newSource).statements;
    const second = reconcileStatements({
      oldStatements,
      oldLines: oldSource.split("\n"),
      oldElementIds: first.assignedIds,
      oldStatementIds: first.assignedIds,
      newStatements,
      newLines: newSource.split("\n")
    }, { createId: (type) => `new-element:${type}`, createStatementId: (kind) => `new-statement:${kind}` });

    const oldModuleDefinitionIndex = oldStatements.findIndex((statement) => statement.kind === "moduleDefinition");
    const oldModuleInstanceIndex = oldStatements.findIndex((statement) => statement.kind === "moduleInstance");
    const newModuleDefinitionIndex = newStatements.findIndex((statement) => statement.kind === "moduleDefinition");
    const newModuleInstanceIndex = newStatements.findIndex((statement) => statement.kind === "moduleInstance");
    expect(second.assignedIds.get(newModuleDefinitionIndex)).toBe(first.assignedIds.get(oldModuleDefinitionIndex));
    expect(second.assignedIds.get(newModuleInstanceIndex)).toBe(first.assignedIds.get(oldModuleInstanceIndex));
  });

  it("属性編集(名前・型・位置不変)は段階2でID変化0", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 2, y: 2 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
    expect(stageOfName(next, result, "A")).toBe(1);
    expect(stageOfName(next, result, "B")).toBe(2);
  });

  it("リネーム(位置・型不変)は段階3でID維持", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "C", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "C")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
    expect(stageOfName(next, result, "C")).toBe(3);
  });

  it("同一スコープ内の行移動(内容不変)は段階2でID変化0", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(idByName(next, "C")).toBe(idByName(old, "C"));
    expect(result.createdIds.size).toBe(0);
    expect(stageOfName(next, result, "B")).toBe(2);
  });

  it("無名要素の属性編集(位置不変)は段階3でID維持", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "u", name: "", type: "freePoint", activity: "visible", x: 5, y: 5 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "u", name: "", type: "freePoint", activity: "visible", x: 6, y: 6 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    const oldUnnamed = old.document!.elements.find((item) => item.name === "")!;
    const newUnnamed = next.document!.elements.find((item) => item.name === "")!;
    expect(newUnnamed.id).toBe(oldUnnamed.id);
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
  });

  it("無名要素の挿入は既存ID全継承+新規ID1件のみ", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "u", name: "", type: "freePoint", activity: "visible", x: 9, y: 9 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(1);
    expect(result.inheritedCount).toBe(2);
    const unnamed = next.document!.elements.find((item) => item.name === "")!;
    expect(unnamed.id).toBe("new-freePoint-1");
    expect(result.vanishedIds).toEqual([]);
  });

  it("無名要素の命名(昇格)は段階3でID維持", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "u", name: "", type: "freePoint", activity: "visible", x: 5, y: 5 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "u", name: "named5", type: "freePoint", activity: "visible", x: 5, y: 5 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    const oldUnnamed = old.document!.elements.find((item) => item.name === "")!;
    expect(idByName(next, "named5")).toBe(oldUnnamed.id);
    expect(result.createdIds.size).toBe(0);
    expect(stageOfName(next, result, "named5")).toBe(3);
  });

  it("名前空間を跨ぐ移動では描画IDと名前空間IDを維持する",()=>{
    const oldSource=["nui 1","namespace G1 {","point P=coordinate(x:0,y:0)","}","namespace G2 {","}"].join("\n");
    const nextSource=["nui 1","namespace G1 {","}","namespace G2 {","point P=coordinate(x:0,y:0)","}"].join("\n");
    const {old,next,result}=reconcileSources(oldSource,nextSource);
    expect(idByName(next,"P")).toBe(idByName(old,"P"));
    for(const name of ["G1","G2"]){
      const id=(doc:CompiledDslDocument)=>doc.statementMap!.statementIdByStatementIndex!.get(doc.statements.findIndex(row=>row.kind==="namespace"&&row.name===name));
      expect(id(next)).toBe(id(old));
    }
    expect(result.createdIds.size).toBe(0);
    expect(next.document!.elements[0]?.parentGroupId).toBeUndefined();
  });

  it("branch切替(then⇄else)は段階5でID維持", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "cond", name: "分岐", type: "conditionalGroup", activity: "visible", condition: { kind: "expression", expression: "true" } },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 10, y: 10, parentGroupId: "cond", conditionalBranch: "then" },
      { id: "d", name: "D", type: "freePoint", activity: "visible", x: 20, y: 20, parentGroupId: "cond", conditionalBranch: "else" }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "cond", name: "分岐", type: "conditionalGroup", activity: "visible", condition: { kind: "expression", expression: "true" } },
      { id: "d", name: "D", type: "freePoint", activity: "visible", x: 20, y: 20, parentGroupId: "cond", conditionalBranch: "else" },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 10, y: 10, parentGroupId: "cond", conditionalBranch: "else" }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "C")).toBe(idByName(old, "C"));
    expect(idByName(next, "D")).toBe(idByName(old, "D"));
    expect(result.createdIds.size).toBe(0);
    expect(stageOfName(next, result, "C")).toBe(5);
    const c = next.document!.elements.find((item) => item.name === "C")!;
    expect(c.conditionalBranch).toBe("else");
  });

  it("名前空間の改名で名前空間と子のIDを維持する",()=>{
    const source=["nui 1","namespace G {","point P=coordinate(x:0,y:0)","point Q=coordinate(x:1,y:1)","}"].join("\n");
    const {old,next,result}=reconcileSources(source,source.replace("namespace G","namespace H"));
    expect(next.statementMap!.statementIdByStatementIndex!.get(1)).toBe(old.statementMap!.statementIdByStatementIndex!.get(1));
    expect(idByName(next,"P")).toBe(idByName(old,"P"));
    expect(idByName(next,"Q")).toBe(idByName(old,"Q"));
    expect(result.createdIds.size).toBe(0);
    expect(stageOfName(next,result,"P")).toBe(1);
  });

  it("リネーム+行移動の同時実行は新規ID(許容制約)", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 },
      { id: "b", name: "D", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "C")).toBe(idByName(old, "C"));
    expect(idByName(next, "D")).not.toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(1);
    expect(result.vanishedIds).toEqual([idByName(old, "B")]);
    expect(stageOfName(next, result, "D")).toBe(6);
  });

  it("型の変更は新規ID", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      {
        id: "b",
        name: "B",
        type: "line",
        activity: "visible", startPoint:{mode:"coordinate",x:0,y:0}, endPoint:{mode:"coordinate",x:1,y:1}
      }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "B")).not.toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(1);
    expect(result.vanishedIds).toEqual([idByName(old, "B")]);
  });

  it("コメントのみの行内編集はID変化0", () => {
    const oldSource = ["nui 1", "point A = coordinate(x: 0, y: 0) // 旧コメント", "point B = coordinate(x: 1, y: 1)"].join("\n");
    const newSource = ["nui 1", "point A = coordinate(x: 0, y: 0) // 新コメント", "point B = coordinate(x: 1, y: 1)"].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(result.createdIds.size).toBe(0);
  });

  it("五階層の名前空間内の属性編集でIDを維持する",()=>{
    const source=["nui 1",...Array.from({length:5},(_,i)=>`namespace N${i} {`),"point A=coordinate(x:0,y:0)","point B=coordinate(x:1,y:1)",...Array(5).fill("}")].join("\n");
    const {old,next,result}=reconcileSources(source,source.replace("x:1,y:1","x:3,y:3"));
    expect(idByName(next,"B")).toBe(idByName(old,"B"));
    expect(result.createdIds.size).toBe(0);
    expect(stageOfName(next,result,"B")).toBe(2);
  });

  it("全文置換でも名前+型+スコープが一致する要素はID継承する", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 10, y: 10 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 11, y: 11 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 12, y: 12 },
      { id: "d", name: "D", type: "freePoint", activity: "visible", x: 13, y: 13 }
    ];
    const { old, next, result } = reconcileElements(oldElements, newElements);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(idByName(next, "C")).toBe(idByName(old, "C"));
    expect(result.createdIds.size).toBe(1);
    expect(stageOfName(next, result, "D")).toBe(6);
  });

  it("削除された要素は vanishedIds に旧文書順で載る", () => {
    const oldElements: DslDocumentData["elements"] = [
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 },
      { id: "c", name: "C", type: "freePoint", activity: "visible", x: 2, y: 2 }
    ];
    const newElements: DslDocumentData["elements"] = [
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ];
    const { old, result } = reconcileElements(oldElements, newElements);
    expect(result.vanishedIds).toEqual([idByName(old, "A"), idByName(old, "C")]);
  });

  it("旧文書が空なら全て新規ID", () => {
    const oldSource = "nui 1";
    const newSource = dslTextForElements([
      { id: "a", name: "A", type: "freePoint", activity: "visible", x: 0, y: 0 },
      { id: "b", name: "B", type: "freePoint", activity: "visible", x: 1, y: 1 }
    ]);
    const { result } = reconcileSources(oldSource, newSource);
    expect(result.inheritedCount).toBe(0);
    expect(result.createdIds.size).toBe(2);
  });
});

// v2では継続はバックスラッシュではなく未閉`(`/`[`の深さで決まる。このdescribe
// 全体が「statementの複数物理行検知(全行結合による段階判定)」を主題として
// 検証するため、正準の縦型call形(手書きリテラル)のまま残す。
describe("statementReconciler 複数行statement(縦型call)", () => {
  it("引数行だけの編集は段階1の無変更扱いにならず、IDは継承される", () => {
    const oldSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const newSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 2",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
    // 先頭物理行だけを見ていた旧実装では継続行(引数行)の変更が検知されず
    // 「段階1で無変更」になってしまっていた。全行結合により段階1では一致
    // しなくなり、別段階(完全キーマッチ)でID継承されることを確認する。
    expect(stageOfName(next, result, "A")).not.toBe(1);
    expect(stageOfName(next, result, "A")).toBe(2);
  });

  it("複数行statementが完全不変なら段階1でID継承・変化なし", () => {
    const oldSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const newSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 2, y: 2)"
    ].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
    expect(stageOfName(next, result, "A")).toBe(1);
  });

  it("複数行statementと単一行statementの順序入れ替えでもID対応にずれや重複がない", () => {
    const oldSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 1, y: 1)",
      "point C = coordinate(x: 2, y: 2)"
    ].join("\n");
    const newSource = [
      "nui 1",
      "point C = coordinate(x: 2, y: 2)",
      "point B = coordinate(x: 1, y: 1)",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")"
    ].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    // LCSの有効な選択次第でどのstatementが段階1に残るかは変わり得るため、段階は
    // 断定せず、名前→ID対応が旧新で一貫していること・新規/消滅がないこと・ID重複が
    // ないことのみを検証する。
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(idByName(next, "C")).toBe(idByName(old, "C"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
    const assignedIdValues = [...result.assignedIds.values()];
    expect(new Set(assignedIdValues).size).toBe(assignedIdValues.length);
  });

  it("複数行statementのリネームは単一行と同じID継承規則の回帰(段階は断定しない)", () => {
    const oldSource = [
      "nui 1",
      "point A = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const newSource = [
      "nui 1",
      "point Arenamed = coordinate(",
      "  x: 0,",
      "  y: 1",
      ")",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    expect(idByName(next, "Arenamed")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
  });
});

describe("statementReconciler ストレス", () => {
  const buildLargeElements = (count: number): DslDocumentData["elements"] =>
    Array.from({ length: count }, (_, index) => ({
      id: `old-${index}`,
      name: `P${index}`,
      type: "freePoint" as const,
      activity: "visible",
      x: index,
      y: index % 97
    }));

  // v2の正準出力は縦型callで複数物理行に跨るため、対象statementの1物理行
  // だけを文字列置換すると残りの引数行が孤立して不正なテキストになる。
  // 対象要素だけを差し替えた要素配列から生成し直すことで、置換対象以外は
  // buildLargeSourceと1バイトも変わらない新テキストを安全に作る。
  it("1000文の属性編集1行はID変化0", () => {
    const elements = buildLargeElements(1000);
    const oldSource = dslTextForElements(elements);
    const newSource = dslTextForElements(
      elements.map((element) => (element.name === "P500" ? { ...element, x: 500, y: 42 } : element))
    );
    expect(newSource).not.toBe(oldSource);
    const { result } = reconcileSources(oldSource, newSource);
    expect(result.inheritedCount).toBe(elements.length);
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
  });

  it("1000文のリネーム1件はID変化0", () => {
    const elements = buildLargeElements(1000);
    const oldSource = dslTextForElements(elements);
    const newSource = dslTextForElements(
      elements.map((element) => (element.name === "P500" ? { ...element, name: "Q500renamed" } : element))
    );
    expect(newSource).not.toBe(oldSource);
    const { result } = reconcileSources(oldSource, newSource);
    expect(result.inheritedCount).toBe(elements.length);
    expect(result.createdIds.size).toBe(0);
    expect(result.vanishedIds).toEqual([]);
  });
});

describe("statementReconciler と typed declaration", () => {
  it("retains an opaque transformation identity across empty target, Pick completion, and undo", () => {
    const prefix = "nui 1\nconst marker: number = 0\nline A = segment(start: (0, 0), end: (10, 0))\n";
    const first = reconcileSources(prefix + "reverse ()", prefix + "reverse @A()");
    const identity = first.old.statementMap!.statementIdByStatementIndex!.get(3);
    expect(identity).toBeDefined();
    expect(first.next.statementMap!.statementIdByStatementIndex!.get(3)).toBe(identity);
    expect(first.result.createdIds.has(3)).toBe(false);
    const undone = reconcileStatements({
      oldStatements: first.next.statements, oldLines: first.next.sourceLines,
      oldElementIds: first.next.statementMap!.elementIdByStatementIndex,
      oldStatementIds: first.next.statementMap!.statementIdByStatementIndex,
      newStatements: first.old.statements, newLines: first.old.sourceLines
    });
    expect(undone.assignedIds.get(3)).toBe(identity);
  });
  const pointLines = () =>
    Array.from({ length: 50 }, (_, index) => `point P${index} = coordinate(x: ${index}, y: ${index % 7})`);
  const declarationLines = () => Array.from({ length: 50 }, (_, index) => `const V${index}: number = ${index}`);

  it("declarations inherit opaque identities without entering elements", () => {
    const oldSource = ["nui 1", ...declarationLines(), ...pointLines()].join("\n");
    const newSource = ["nui 1", ...declarationLines(), "const extra: number = 999", ...pointLines()].join("\n");
    const { result } = reconcileSources(oldSource, newSource);
    expect(result.inheritedCount).toBe(100);
    expect(result.createdIds.size).toBe(1);
    expect(result.vanishedIds).toEqual([]);
  });

  it("a declaration positioned between two elements does not affect either element's identity", () => {
    const oldSource = ["nui 1", "point A = coordinate(x: 0, y: 0)", "point B = coordinate(x: 1, y: 1)"].join("\n");
    const newSource = [
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "const between: string = \"x\"",
      "point B = coordinate(x: 1, y: 1)"
    ].join("\n");
    const { old, next, result } = reconcileSources(oldSource, newSource);
    expect(result.inheritedCount).toBe(2);
    expect(result.createdIds.size).toBe(1);
    expect(idByName(next, "A")).toBe(idByName(old, "A"));
    expect(idByName(next, "B")).toBe(idByName(old, "B"));
  });
});

describe("#2918 authored point representation identity",()=>{
  const forms=["coordinate(x: Base#x + 3, y: Base#y + 4)","offset(from: Base, dx: 3, dy: 4)","polar(from: Base, angle: 53, distance: 5)"];
  const source=(form:string,name="P")=>["nui 1","point Base=coordinate(x:0,y:0)",`point ${name}=${form}`,"point Reader=offset(from:P,dx:1,dy:2)"].join("\n");
  it.each(forms.flatMap(before=>forms.filter(after=>after!==before).map(after=>[before,after])))("preserves ID: %s -> %s",(before,after)=>{
    const {old,next}=reconcileSources(source(before),source(after));
    expect(idByName(next,"P")).toBe(idByName(old,"P"));
    expect(idByName(next,"Reader")).toBe(idByName(old,"Reader"));
  });
  it("does not join an unrelated point construction or a renamed replacement",()=>{
    const a=reconcileSources(source(forms[0]!),source("between(start:Base,end:Base,ratio:0.5)"));
    expect(idByName(a.next,"P")).not.toBe(idByName(a.old,"P"));
    const b=reconcileSources(source(forms[0]!),source(forms[1]!,"Renamed").replace("from:P","from:Renamed"));
    expect(idByName(b.next,"Renamed")).not.toBe(idByName(b.old,"P"));
  });
});

describe("#3114 named relocations before competing positional replacements",()=>{
  const idFor=(doc:CompiledDslDocument,name:string)=>doc.statementMap!.statementIdByStatementIndex!.get(doc.statements.findIndex(s=>s.kind==="moduleInstance"&&s.name===name));
  it("retains a uniquely moved instance both on introducing and removing its wrapper",()=>{
    const source=["nui 1","module M(width:number) {","}","const n:number=2","instance Original=M(width:n)"].join("\n");
    const wrapped=["nui 1","module M(width:number) {","}","const n:number=2","module Wrapper(n:number) {","instance Original=M(width: n)","}","instance New=Wrapper(n:n)"].join("\n");
    const forward=reconcileSources(source,wrapped);
    expect(idFor(forward.next,"Original")).toBe(idFor(forward.old,"Original"));
    expect(idFor(forward.next,"New")).not.toBe(idFor(forward.old,"Original"));
    const backward=reconcileSources(wrapped,source);
    expect(idFor(backward.next,"Original")).toBe(idFor(backward.old,"Original"));
    expect(idFor(backward.next,"Original")).not.toBe(idFor(backward.old,"New"));
  });
  it("does not prioritize an ambiguous same-name moved candidate",()=>{
    const source=["nui 1","module M(width:number) {","}","const n:number=2","instance Original=M(width:n)"].join("\n");
    const changed=["nui 1","module M(width:number) {","}","const n:number=2","module Wrapper(n:number) {","instance Original=M(width: n)","}","module Second(n:number) {","instance Original=M(width: n+1)","}","instance New=Wrapper(n:n)"].join("\n");
    const {old,next}=reconcileSources(source,changed);
    const original=idFor(old,"Original");
    const movedIds=next.statements.flatMap((statement,index)=>statement.kind==="moduleInstance"&&statement.name==="Original"?[next.statementMap!.statementIdByStatementIndex!.get(index)]:[]);
    expect(movedIds).toHaveLength(2);
    expect(movedIds).not.toContain(original);
  });
});
