import { describe, expect, it } from "vitest";
import { compileDslDocument, createNuiLanguageSession, parseDsl, parseDslSnapshot, queryDslCompletion, queryDslDefinition, queryDslReferences, planDslRenameEditsResult, queryDslFormatting } from "@nuinuicad/nui-language";
import { AutomationDocument, compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import {
  analyzeMultiDocumentModuleSemantics,
  buildMultiDocumentImportGraph,
  documentIdFromHost,
  moduleDeclarationContributor,
  savedSourceFingerprintFromHost
} from "@nuinuicad/nui-language/workspace";

const compile = (source: string, authored?: true) => {
  const parsed = authored ? parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }, authored) : parseDsl(source);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [index, `stable-${index}`]));
  return compileDslDocument(source, { preparsed: parsed, assignedStatementIds, stagedRootScalarReferenceRoles: authored });
};

it("#1659 projects computed declaration and self references to one authored identity", () => {
  const source = [
    "nui 1",
    "const allowance: number = 5",
    "record Seam(wide: number) {",
    "const double: number = self.notch * 2",
    "  // preserve this comment",
    " const notch: number = self.wide + allowance",
    "}",
    "const first: Seam = Seam(wide: 7)",
    "const value: number = first.notch"
  ].join("\n");
  const compiled = compile(source);
  expect(compiled.diagnostics).toEqual([]);
  const snapshot = { normalizedSource: source, sourceRevision: 0 };
  const input = { source: snapshot, semantic: { compiled, sourceRevision: 0 } };
  const selfUse = source.indexOf("self.notch") + "self.".length;
  const decl = source.indexOf("notch: number");
  const memberUse = source.indexOf("first.notch") + "first.".length;
  const declarationRange = { from: decl, to: decl + "notch".length };
  expect(queryDslDefinition({ ...input, position: selfUse })).toMatchObject({ declarationRange });
  expect(queryDslDefinition({ ...input, position: memberUse })).toMatchObject({ declarationRange });
  expect(queryDslReferences({ ...input, position: decl })).toMatchObject({
    declarationRange, referenceRanges: [{ from: selfUse, to: selfUse + 5 }, { from: memberUse, to: memberUse + 5 }]
  });
  const allowanceDecl = source.indexOf("allowance: number");
  const allowanceUse = source.lastIndexOf("allowance");
  expect(queryDslDefinition({ ...input, position: allowanceUse })).toMatchObject({
    declarationRange: { from: allowanceDecl, to: allowanceDecl + "allowance".length }
  });
  const plan = planDslRenameEditsResult(input, decl, "height");
  expect(plan.status, JSON.stringify(plan)).toBe("ok");
  if (plan.status !== "ok") return;
  expect(plan.plan.edits.map(edit => edit.from)).toEqual([selfUse, decl, memberUse]);
  const completion = queryDslCompletion({ ...input, position: memberUse });
  expect(completion?.candidates.map(candidate => candidate.label)).toContain("notch");
  const selfCompletion = queryDslCompletion({ ...input, position: selfUse });
  expect(selfCompletion?.candidates.map(candidate => candidate.label)).toEqual(expect.arrayContaining(["wide", "notch"]));
  const constructorCompletion = queryDslCompletion({ ...input, position: source.indexOf("Seam(wide: 7)") + "Seam(".length });
  expect(constructorCompletion?.candidates.map(candidate => candidate.label) ?? []).not.toContain("notch");
  const session = createNuiLanguageSession(source);
  expect(session.computedRecordHover(memberUse)?.markdown).toContain("Seam.notch: number");
  const edits = queryDslFormatting({ normalizedSource: source, options: { tabSize: 2, insertSpaces: true } });
  const formatted = [...edits].sort((a, b) => b.range.from - a.range.from).reduce(
    (text, edit) => text.slice(0, edit.range.from) + edit.newText + text.slice(edit.range.to), source);
  expect(formatted).toContain("// preserve this comment");
  expect(formatted).toContain("\n  const double");
  expect(compile(formatted).diagnostics).toEqual([]);
});

const declarationFixture = (declaration: "extract" | "transformCopy", record: "none" | "before" | "after") => {
  const source = [
    "nui 1",
    ...(record === "before" ? ["record Settings(width: number)"] : []),
    "line L = segment(start: (0, 0), end: (10, 0))",
    "style Mark {",
    "  color: foreground,",
    "}",
    declaration === "extract"
      ? "extract E[Mark](source: L, parts: [part: start..end])"
      : "transformCopy E[Mark](startPoint: (0, 0), endPoint: (20, 0), parts: [part: L])",
    ...(record === "after" ? ["record Settings(width: number)"] : [])
  ].join("\n");
  return source;
};

const outcome = (run: () => unknown) => {
  try {
    run();
    return "ok";
  } catch (error) {
    return error instanceof Error ? `throws:${error.message}` : `throws:${String(error)}`;
  }
};

const declarationOwnerReport = (source: string, declaration: "extract" | "transformCopy") => {
  const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 });
  const headIndex = parsed.statements.findIndex((statement) =>
    statement.kind === "extract" && statement.name === "E" && statement.declaration === declaration
  );
  const memberIndex = parsed.statements.findIndex((statement) =>
    statement.kind === "element" && statement.name === "part" && statement.extractPart?.declaration === declaration
  );
  const member = parsed.statements[memberIndex];
  const byEnclosing = member?.enclosing ? parsed.statements[member.enclosing.statementIndex] : undefined;
  const byExtractPart = member?.kind === "element" && member.extractPart
    ? parsed.statements[member.extractPart.declarationIndex]
    : undefined;
  const ownerMatches = (statement: typeof byEnclosing) =>
    statement?.kind === "extract" && statement.name === "E" && statement.declaration === declaration;
  return {
    headIndex,
    memberIndex,
    enclosingIndex: member?.enclosing?.statementIndex ?? null,
    declarationIndex: member?.kind === "element" ? member.extractPart?.declarationIndex ?? null : null,
    partIndex: member?.kind === "element" ? member.extractPart?.partIndex ?? null : null,
    enclosingOwnerMatches: ownerMatches(byEnclosing),
    extractPartOwnerMatches: ownerMatches(byExtractPart),
    ownersMatch: headIndex >= 0 && memberIndex >= 0 &&
      member?.enclosing?.statementIndex === (member?.kind === "element" ? member.extractPart?.declarationIndex : undefined) &&
      ownerMatches(byEnclosing) && ownerMatches(byExtractPart)
  };
};

const expectedIdentityDeclarations = [
  {
    head: "First",
    declaration: "extract",
    members: [{ name: "part", partIndex: 0 }, { name: "upper", partIndex: 1 }]
  },
  {
    head: "Second",
    declaration: "transformCopy",
    members: [{ name: "part", partIndex: 0 }]
  }
] as const;

const declarationRowsFor = (statements: ReturnType<typeof parseDslSnapshot>["statements"]) =>
  expectedIdentityDeclarations.map((expected) => {
    const headIndex = statements.findIndex((statement) =>
      statement.kind === "extract" && statement.name === expected.head && statement.declaration === expected.declaration
    );
    const head = statements[headIndex];
    return {
      head: expected.head,
      declaration: expected.declaration,
      headIndex,
      headMatches: head?.kind === "extract" && head.name === expected.head && head.declaration === expected.declaration,
      members: expected.members.map((expectedMember) => {
        const memberIndex = statements.findIndex((candidate) =>
          candidate.kind === "element" &&
          candidate.name === expectedMember.name &&
          candidate.extractPart?.declaration === expected.declaration &&
          candidate.extractPart.partIndex === expectedMember.partIndex
        );
        const member = statements[memberIndex];
        const extractPart = member?.kind === "element" ? member.extractPart : undefined;
        const declarationIndex = extractPart?.declarationIndex ?? null;
        const enclosingIndex = member?.enclosing?.statementIndex ?? null;
        const declarationOwner = declarationIndex === null ? undefined : statements[declarationIndex];
        const enclosingOwner = enclosingIndex === null ? undefined : statements[enclosingIndex];
        const ownerMatches = (statement: (typeof statements)[number] | undefined) =>
          statement?.kind === "extract" &&
          statement.name === expected.head &&
          statement.declaration === expected.declaration;
        return {
          name: expectedMember.name,
          partIndex: expectedMember.partIndex,
          memberIndex,
          memberName: member?.kind === "element" ? member.name : null,
          memberDeclaration: extractPart?.declaration ?? null,
          memberPartIndex: extractPart?.partIndex ?? null,
          declarationIndex,
          enclosingIndex,
          declarationOwnerMatches: ownerMatches(declarationOwner),
          enclosingOwnerMatches: ownerMatches(enclosingOwner)
        };
      })
    };
  });

const expectDeclarationRows = (rows: ReturnType<typeof declarationRowsFor>, context: string) => {
  expect(rows.map(({ head, declaration, members }) => ({
    head,
    declaration,
    members: members.map(({ name, partIndex }) => ({ name, partIndex }))
  })), context).toEqual(expectedIdentityDeclarations);

  for (const row of rows) {
    expect(row.headMatches, context).toBe(true);
    for (const member of row.members) {
      expect(member.memberName, `${context}: ${row.head}::${member.name}`).toBe(member.name);
      expect(member.memberDeclaration, `${context}: ${row.head}::${member.name}`).toBe(row.declaration);
      expect(member.memberPartIndex, `${context}: ${row.head}::${member.name}`).toBe(member.partIndex);
      expect(member.declarationIndex, `${context}: ${row.head}::${member.name}`).toBe(row.headIndex);
      expect(member.enclosingIndex, `${context}: ${row.head}::${member.name}`).toBe(row.headIndex);
      expect(member.declarationOwnerMatches, `${context}: ${row.head}::${member.name}`).toBe(true);
      expect(member.enclosingOwnerMatches, `${context}: ${row.head}::${member.name}`).toBe(true);
    }
  }
};

const identityRowsFor = (compiled: ReturnType<typeof compileFreshCanonicalText>["doc"]) => {
  const ids = compiled.statementMap.statementIdByStatementIndex ?? compiled.statementMap.elementIdByStatementIndex;
  if (!ids) throw new Error("compiled statement identities are unavailable");
  return declarationRowsFor(compiled.statements).map((row) => ({
    ...row,
    headId: ids.get(row.headIndex) ?? null,
    members: row.members.map((member) => ({
      ...member,
      memberId: ids.get(member.memberIndex) ?? null,
      ownerId: member.declarationIndex === null ? null : ids.get(member.declarationIndex) ?? null
    }))
  }));
};

const identitySnapshot = (rows: ReturnType<typeof identityRowsFor>) => rows.map(({ head, declaration, headId, members }) => ({
  head,
  declaration,
  headId,
  members: members.map(({ name, memberId }) => ({ name, memberId }))
}));

const expectIdentityRows = (rows: ReturnType<typeof identityRowsFor>, context: string) => {
  expectDeclarationRows(rows, context);
  const identities: (string | null)[] = [];
  for (const row of rows) {
    expect(row.headId, `${context}: ${row.head} head identity`).not.toBeNull();
    identities.push(row.headId);
    for (const member of row.members) {
      expect(member.memberId, `${context}: ${row.head}::${member.name} identity`).not.toBeNull();
      expect(member.ownerId, `${context}: ${row.head}::${member.name} owner identity`).toBe(row.headId);
      identities.push(member.memberId);
    }
  }
  expect(identities.every((identity) => typeof identity === "string" && identity.length > 0), context).toBe(true);
  expect(new Set(identities).size, context).toBe(identities.length);
  return identitySnapshot(rows);
};

const pairedDeclarationSource = (placement: "none" | "one-before" | "two-before" | "between" | "trailing") => {
  const lines = ["nui 1", "line L = segment(start: (0, 0), end: (10, 0))"];
  if (placement === "one-before") lines.push("record Before(width: number)");
  if (placement === "two-before") lines.push("record Before(width: number)", "record Ease(value: number)");
  lines.push("extract First(source: L, parts: [part: start..end, upper: start..end])");
  if (placement === "between") lines.push("record Between(width: number)");
  lines.push("transformCopy Second(startPoint: (20, 0), endPoint: (30, 0), parts: [part: L])");
  if (placement === "trailing") lines.push("record After(width: number)");
  return lines.join("\n");
};

describe("record source-semantic document integration", () => {
  it.each(["extract", "transformCopy"] as const)(
    "reports parser identity and fresh canonical/session outcomes for a leading record with %s",
    (declaration) => {
      const control = declarationFixture(declaration, "none");
      const inserted = declarationFixture(declaration, "before");
      const trailing = declarationFixture(declaration, "after");
      const inspect = (source: string) => ({
        parser: declarationOwnerReport(source, declaration),
        freshCanonical: outcome(() => compileFreshCanonicalText(source)),
        automationDocument: outcome(() => AutomationDocument.fromSource(source)),
        languageSession: outcome(() => createNuiLanguageSession(source))
      });

      const actual = {
        noRecord: inspect(control),
        onePrecedingRecord: inspect(inserted),
        trailingRecord: inspect(trailing)
      };

      expect(actual).toMatchObject({
        noRecord: {
          parser: { ownersMatch: true, partIndex: 0 },
          freshCanonical: "ok",
          automationDocument: "ok",
          languageSession: "ok"
        },
        onePrecedingRecord: {
          parser: { ownersMatch: true, partIndex: 0 },
          freshCanonical: "ok",
          automationDocument: "ok",
          languageSession: "ok"
        },
        trailingRecord: {
          parser: { ownersMatch: true, partIndex: 0 },
          freshCanonical: "ok",
          automationDocument: "ok",
          languageSession: "ok"
        }
      });
    }
  );

  it("preserves extract and transformCopy head/member identities across fresh and incremental record movement", () => {
    const sources = ["one-before", "two-before", "between", "trailing", "none"] as const;
    const initialSource = pairedDeclarationSource("none");
    const document = AutomationDocument.fromSource(initialSource);
    const session = createNuiLanguageSession(initialSource);
    const initialRows = identityRowsFor(document.getState().doc);
    const stableIdentities = expectIdentityRows(initialRows, "initial");
    const initialSessionSnapshot = session.runtimeEvaluationSnapshot();
    expect(initialSessionSnapshot).not.toBeNull();
    if (!initialSessionSnapshot) throw new Error("initial language session has no valid runtime snapshot");
    const stableSessionIdentities = expectIdentityRows(
      identityRowsFor(initialSessionSnapshot.compiled),
      "initial language session"
    );

    expect(document.getState().status).toBe("valid");

    for (const placement of sources) {
      const source = pairedDeclarationSource(placement);
      expectDeclarationRows(
        declarationRowsFor(parseDslSnapshot({ normalizedSource: source, sourceRevision: 0 }).statements),
        `${placement}: parser owner oracle`
      );
      const fresh = compileFreshCanonicalText(source);
      expect(fresh.status, placement).toBe("valid");
      const freshRows = identityRowsFor(fresh.doc);
      expect(fresh.currentCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), placement).toEqual([]);
      expectIdentityRows(freshRows, `${placement}: fresh compile`);

      expect(() => document.replaceSource(source), placement).not.toThrow();
      const documentState = document.getState();
      expect(documentState.status, placement).toBe("valid");
      expect(documentState.sourceText, placement).toBe(source);
      expect(documentState.currentCompiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error"), placement).toEqual([]);
      const incrementalRows = identityRowsFor(documentState.doc);
      expect(expectIdentityRows(incrementalRows, `${placement}: incremental compile`), placement).toEqual(stableIdentities);

      expect(() => session.replaceSource(source), placement).not.toThrow();
      expect(session.getSource(), placement).toBe(source);
      expect(session.diagnostics().filter((diagnostic) => diagnostic.severity === "error"), placement).toEqual([]);
      const sessionSnapshot = session.runtimeEvaluationSnapshot();
      expect(sessionSnapshot, placement).not.toBeNull();
      if (!sessionSnapshot) throw new Error(`${placement}: language session has no valid runtime snapshot`);
      expect(sessionSnapshot.sourceText, placement).toBe(source);
      expect(sessionSnapshot.sourceRevision, placement).toBe(session.getSourceRevision());
      expect(expectIdentityRows(identityRowsFor(sessionSnapshot.compiled), `${placement}: language session`), placement).toEqual(stableSessionIdentities);
    }
  });

  it("keeps imported Module extract ownership valid when its file also has a root record", async () => {
    const rootId = documentIdFromHost("issue-1811-root");
    const libraryId = documentIdFromHost("issue-1811-library");
    const dependency = {
      kind: "dependency-saved" as const,
      documentId: libraryId,
      savedSourceFingerprint: savedSourceFingerprintFromHost("sha256:issue-1811-library"),
      normalizedSource: [
        "nui 1",
        "record LibrarySettings(width: number)",
        "export module Pocket() {",
        "  line L = segment(start: (0, 0), end: (10, 0))",
        "  extract E(source: L, parts: [part: start..end])",
        "}"
      ].join("\n")
    };
    const root = {
      kind: "root-current" as const,
      documentId: rootId,
      sourceRevision: 1,
      normalizedSource: [
        "nui 1",
        "record RootSettings(width: number)",
        "import \"./library.nui\" as library",
        "instance Imported = library::Pocket()"
      ].join("\n")
    };
    const graph = await buildMultiDocumentImportGraph({
      root,
      loader: {
        async loadSavedDependency(_importerDocumentId, relativePath) {
          return relativePath === "./library.nui" ? { status: "loaded", snapshot: dependency } : { status: "failed", reason: "missing" };
        }
      },
      declarationContributors: [moduleDeclarationContributor]
    });
    const analysis = analyzeMultiDocumentModuleSemantics(graph);
    const imported = graph.nodes.get(libraryId)?.artifact.parsed;
    const importedHeadIndex = imported?.statements.findIndex((statement) =>
      statement.kind === "extract" && statement.name === "E" && statement.declaration === "extract"
    ) ?? -1;
    const importedMember = imported?.statements.find((statement) =>
      statement.kind === "element" && statement.name === "part" && statement.extractPart?.declaration === "extract"
    );

    expect(graph.valid, JSON.stringify(graph.diagnostics)).toBe(true);
    expect(analysis.valid, JSON.stringify(analysis.diagnostics)).toBe(true);
    expect(graph.edges).toMatchObject([{ status: "resolved", alias: "library", targetDocumentId: libraryId }]);
    expect(importedMember?.kind).toBe("element");
    if (importedMember?.kind !== "element" || !importedMember.extractPart) throw new Error("imported extract member not parsed");
    expect(importedMember.enclosing?.statementIndex).toBe(importedMember.extractPart.declarationIndex);
    expect(importedMember.extractPart.declarationIndex).toBe(importedHeadIndex);
    expect(imported?.statements[importedHeadIndex]).toMatchObject({ kind: "extract", name: "E", declaration: "extract" });
  });

  it("builds the nominal source-semantic model for a record-definition-only document", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.elements).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.definitionsByStatementId.get("stable-1")).toMatchObject({
      statementId: "stable-1",
      name: "Pair"
    });
    expect(compiled.statementMap?.statementIdByStatementIndex?.get(1)).toBe("stable-1");
  });

  it("compiles record definitions and const constructors without creating runtime elements", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const pair: Pair = Pair(x: 1, label: "A")'
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.document?.elements).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get("stable-2")).toMatchObject({
      typeIdentity: "stable-1",
      constructor: { targetTypeIdentity: "stable-1" }
    });
  });

  it("compiles optional nested-record constructors and preserves nominal field identity", () => {
    const compiled = compile([
      "nui 1",
      "record Inner(x: number)",
      "record Other(x: number)",
      "record Box(inner: Inner?)",
      "record RequiredBox(inner: Inner)",
      "const inner: Inner = Inner(x: 7)",
      "const direct: Box = Box(inner: Inner(x: 8))",
      "const aliased: Box = Box(inner: inner)",
      "const explicitNone: Box = Box(inner: none)",
      "const omitted: Box = Box()",
      "const required: RequiredBox = RequiredBox(inner: inner)",
      "const nestedX: number? = aliased.inner?.x"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
    const optionalInnerType = {
      kind: "optional",
      valueType: { kind: "record", name: "Inner", identity: "stable-1" }
    };
    expect(records?.definitionsByStatementId.get("stable-3")?.fields[0]?.type).toEqual(optionalInnerType);
    expect(records?.valuesByStatementId.get("stable-6")?.constructor?.fields[0]?.expectedType).toEqual(optionalInnerType);
    expect(records?.valuesByStatementId.get("stable-8")?.constructor?.fields[0]).toMatchObject({
      value: "none",
      expectedType: optionalInnerType
    });
    expect(records?.valuesByStatementId.get("stable-9")?.constructor?.fields[0]).toMatchObject({
      value: "none",
      expectedType: optionalInnerType
    });
    expect(records?.valuesByStatementId.get("stable-10")?.constructor?.fields[0]?.expectedType).toEqual({
      kind: "record",
      name: "Inner",
      identity: "stable-1"
    });

    const nestedXBinding = compiled.bindingAnalysis?.catalog.bindings.find(
      (binding) => binding.kind === "typed" && binding.name === "nestedX"
    );
    const nestedX = compiled.scalarProgram?.statements.find((statement) => statement.bindingId === nestedXBinding?.id);
    expect(nestedX?.declaration.initializer).toMatchObject({
      kind: "optionalMember",
      target: { kind: "recordField" }
    });
  });

  it("rejects a different nominal nested record despite structural field compatibility", () => {
    const compiled = compile([
      "nui 1",
      "record Inner(x: number)",
      "record Other(x: number)",
      "record Box(inner: Inner?)",
      "const other: Other = Other(x: 9)",
      "const wrong: Box = Box(inner: other)"
    ].join("\n"));

    const errorCodes = compiled.diagnostics
      .filter((diagnostic) => diagnostic.severity === "error")
      .map((diagnostic) => diagnostic.code);
    expect(errorCodes).toContain("module-record-reference-invalid");
  });

  it("supports optional nested-record fields with Module-local record values", () => {
    const compiled = compile([
      "nui 1",
      "record Inner(x: number)",
      "record Box(inner: Inner?)",
      "module Example() {",
      "  const inner: Inner = Inner(x: 7)",
      "  const box: Box = Box(inner: inner)",
      "  const maybeX: number? = box.inner?.x",
      "  const x: number = maybeX ?? 17",
      "  export { x: x }",
      "}",
      "instance Used = Example()",
      "const result: number = Used.x"
    ].join("\n"), true);

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("stable-3")?.recordValues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ value: expect.objectContaining({ name: "inner" }) }),
        expect.objectContaining({ value: expect.objectContaining({ name: "box" }) })
      ])
    );
    expect(compiled.moduleSemanticAnalysis?.instances.some((instance) => instance.name === "Used")).toBe(true);
  });

  it("validates generalized immutable record fields and composes nested geometry members", () => {
    const compiled = compile([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "record Metadata(label: string)",
      "record Piece(outline: path, points: point[], tags: string[], related: Metadata[], metadata: Metadata)",
      'const piece: Piece = Piece(outline: AB, points: [A], tags: ["body"], related: [Metadata(label: "related")], metadata: Metadata(label: "body"))',
      "const length: number = piece.outline#length",
      "const startX: number = piece.outline#start#x",
      "const firstX: number = piece.points[0]#x",
      "const label: string = piece.metadata.label"
    ].join("\n"), true);

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const value = compiled.moduleSemanticAnalysis?.rootRecordValuesByStatementId.get("stable-5");
    expect(value?.fields.map((field) => [field.fieldName, field.valueExpression?.kind])).toEqual([
      ["outline", "geometry"],
      ["points", "collection"],
      ["tags", "collection"],
      ["related", "collection"],
      ["metadata", "record"]
    ]);
    expect(compiled.moduleSemanticAnalysis?.rootScalarExpressionsByStatementId.size).toBeGreaterThan(0);
  });

  it("reports generalized record constructor mismatches at their authored fields", () => {
    const compiled = compile([
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "line AB = segment(start: (0, 0), end: (10, 0))",
      "record Metadata(label: string)",
      "record Other(label: string)",
      "record Piece(edge: line, points: point[], metadata: Metadata)",
      'const broken: Piece = Piece(edge: A, points: [AB], metadata: Other(label: "wrong"))'
    ].join("\n"));

    const codes = compiled.diagnostics.map((diagnostic) => diagnostic.code);
    expect(codes).toContain("module-geometry-type-mismatch");
    expect(codes).toContain("array-member-geometry-mismatch");
    expect(codes).toContain("module-record-reference-invalid");
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error").every((diagnostic) => diagnostic.physicalSpan)).toBe(true);
  });

  it("keeps record Module parameters in the shared semantic model", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "module Copy(input: Pair) {",
      "  const copy: Pair = input",
      "}"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.moduleParameters).toEqual([
      expect.objectContaining({
        definitionStatementId: "stable-2",
        parameterIndex: 0,
        typeIdentity: "stable-1"
      })
    ]);
    expect(compiled.moduleSemanticAnalysis?.definitionsByStatementId.get("stable-2")?.parameters[0]).toMatchObject({
      name: "input",
      recordTypeIdentity: "stable-1"
    });
    expect(compiled.document?.elements).toEqual([]);
    expect(compiled.moduleMaterialization?.executionStatements).toEqual([]);
    expect(compiled.moduleMaterialization?.sourceExecutionUnits).toEqual([]);
  });

  it("retains record value control flow in the source semantic model", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      "const flag: boolean = true",
      "const side: choice(left, right) = @left",
      'const fallback: Pair = Pair(x: 2, label: "right")',
      'const selected: Pair = if (flag) { Pair(x: 10, label: "left") } else { fallback }',
      'const matched: Pair = match side { @left => Pair(x: 11, label: "left") @right => fallback }',
      "const selectedX: number = selected.x"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
    expect(records?.valuesByStatementId.get("stable-5")).toMatchObject({
      typeIdentity: "stable-1",
      valueExpression: {
        kind: "if",
        thenBranch: { kind: "constructor", constructor: { targetTypeIdentity: "stable-1" } },
        elseBranch: { kind: "reference", reference: { targetTypeIdentity: "stable-1" } }
      }
    });
    expect(records?.valuesByStatementId.get("stable-6")?.valueExpression?.kind).toBe("match");
    expect(compiled.scalarProgram?.statements.some((statement) =>
      statement.declaration.initializer.kind === "valueIf"
    )).toBe(true);
  });

  it("supports optional nominal-record results for omitted-else if and optional match", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "const note: string? = \"present\"",
      "const fallback: Pair = Pair(x: 0)",
      "const maybe: Pair? = if (false) { Pair(x: 1) }",
      "const selected: Pair? = match note { none => none some value => fallback }"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get("stable-4")?.valueExpression?.kind).toBe("if");
    expect(compiled.sourceLexicalNamespace?.recordSemanticAnalysis?.valuesByStatementId.get("stable-5")?.valueExpression?.kind).toBe("match");
  });

  it("compiles record-valued optional matches with unused and referenced authored binders", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "const present: number? = 7",
      "const absent: number? = none",
      "const selectedPresent: Pair = match present { none => Pair(x: 0) some renamedUnused => Pair(x: 1) }",
      "const selectedAbsent: Pair = match absent { none => Pair(x: 2) some absentUnused => Pair(x: 3) }",
      "const selectedBound: Pair = match present { none => Pair(x: 0) some inputAmount => Pair(x: inputAmount + 4) }",
      "const selectedX: number = selectedBound.x"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.diagnostics.map((diagnostic) => diagnostic.code)).not.toContain("optional-match-missing-binder");
    const records = compiled.sourceLexicalNamespace?.recordSemanticAnalysis;
    expect(records?.valuesByStatementId.get("stable-4")?.valueExpression).toMatchObject({
      kind: "match",
      arms: [{ label: "none" }, { label: "some", binder: "renamedUnused" }]
    });
    expect(records?.valuesByStatementId.get("stable-5")?.valueExpression).toMatchObject({
      kind: "match",
      arms: [{ label: "none" }, { label: "some", binder: "absentUnused" }]
    });
    expect(records?.valuesByStatementId.get("stable-6")?.valueExpression).toMatchObject({
      kind: "match",
      arms: [{ label: "none" }, { label: "some", binder: "inputAmount" }]
    });
  });

  it("accepts a statically indexed record collection member in a record branch", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const first: Pair = Pair(x: 1, label: "first")',
      'const second: Pair = Pair(x: 2, label: "second")',
      "const pairs: Pair[] = [first, second]",
      "const selected: Pair = if (true) { pairs[1] } else { first }",
      "const selectedX: number = selected.x"
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error")).toEqual([]);
    expect(compiled.bindingIssueDiagnostics ?? []).toEqual([]);
    expect(compiled.scalarProgram?.statements.find((statement) => statement.declaration.initializer.kind === "reference" && statement.declaration.initializer.name === "selected.x")?.declaration.initializer).toMatchObject({
      kind: "reference",
      type: { kind: "number" }
    });
  });

  it("reports malformed record control flow through the shared scalar parser", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number)",
      "const flag: boolean = true",
      "const broken: Pair = if (flag) { Pair(x: 1) } else { Pair(x: 2)"
    ].join("\n"));

    expect(compiled.diagnostics).toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "value-if-malformed-branch" })
    ]));
    expect(compiled.diagnostics).not.toEqual(expect.arrayContaining([
      expect.objectContaining({ code: "record-constructor-invalid" })
    ]));
  });

  it("emits one shared-shell diagnostic per root record control-flow error", () => {
    const compileRecord = (initializer: string, extra: readonly string[] = []) => compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      ...extra,
      `const broken: Pair = ${initializer}`
    ].join("\n"));
    const count = (initializer: string, code: string, extra: readonly string[] = []) =>
      compileRecord(initializer, extra).diagnostics.filter((diagnostic) => diagnostic.code === code).length;

    expect(count("if (1) { Pair(x: 1, label: \"a\") } else { Pair(x: 2, label: \"b\") }", "scalar-type-mismatch")).toBe(1);
    expect(count("match side { @left => Pair(x: 1, label: \"a\") }", "missing-match-case", ["const side: choice(left, right) = @left"])).toBe(1);
    expect(count("match side { @left => Pair(x: 1, label: \"a\") @left => Pair(x: 2, label: \"b\") @right => Pair(x: 3, label: \"c\") }", "duplicate-match-case", ["const side: choice(left, right) = @left"])).toBe(1);
    expect(count("match side { @left => Pair(x: 1, label: \"a\") @right => Pair(x: 2, label: \"b\") @other => Pair(x: 3, label: \"c\") }", "impossible-match-case", ["const side: choice(left, right) = @left"])).toBe(1);
    expect(count("match 1 { @left => Pair(x: 1, label: \"a\") @right => Pair(x: 2, label: \"b\") }", "non-choice-match-scrutinee")).toBe(1);
    expect(count("if (if (1) { true } else { false }) { Pair(x: 1, label: \"a\") } else { Pair(x: 2, label: \"b\") }", "scalar-type-mismatch")).toBe(1);
    expect(count("if (true) { match side { @left => Pair(x: 1, label: \"a\") } } else { Pair(x: 2, label: \"b\") }", "missing-match-case", ["const side: choice(left, right) = @left"])).toBe(1);
  });

  it("assigns shared-shell ownership to the first projected field", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const broken: Pair = if (1) { Pair(label: "left") } else { Pair(x: 2, label: "right") }'
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "record-constructor-missing-field")).toHaveLength(1);
    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "scalar-type-mismatch")).toHaveLength(1);
  });

  it("keeps field-specific errors in projected record branches", () => {
    const compiled = compile([
      "nui 1",
      "record Pair(x: number, label: string)",
      'const broken: Pair = if (1) { Pair(x: 1, label: 2) } else { Pair(x: 2, label: "fallback") }'
    ].join("\n"));

    expect(compiled.diagnostics.filter((diagnostic) => diagnostic.code === "scalar-type-mismatch")).toHaveLength(2);
  });
});
