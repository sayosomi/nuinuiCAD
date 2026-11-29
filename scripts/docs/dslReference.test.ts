import { describe, expect, it } from "vitest";
import {
  DSL_REFERENCE_SEARCH_ALIASES,
  REFERENCE_DOCUMENTS,
  applyGeneratedRegions,
  buildDslReferenceFacts,
  checkDslReference,
  checkGeneratedLlmsDocuments,
  extractNuiExamples,
  generateLlmsDocuments,
  generatedRegionsFor,
  readReferenceDocuments,
  publicReferenceUrlFor,
  renderBuiltinRegion,
  renderConstructionRegion,
  renderLlmsFull,
  renderLlmsIndex,
  renderStatementRegion,
  resolveMarkdownDocumentLinks,
  validateExpectedDiagnosticSet,
  validateDslExamples,
} from "./dslReference";

const messages = (issues: readonly { message: string }[]) => issues.map((issue) => issue.message);

describe("English DSL reference generator", () => {
  it("renders deterministic regions from the semantic authorities", () => {
    const firstFacts = buildDslReferenceFacts();
    const secondFacts = buildDslReferenceFacts();

    expect(firstFacts).toEqual(secondFacts);
    expect(renderConstructionRegion(firstFacts)).toBe(renderConstructionRegion(secondFacts));
    expect(renderStatementRegion(firstFacts)).toBe(renderStatementRegion(secondFacts));
    expect(renderBuiltinRegion(firstFacts)).toBe(renderBuiltinRegion(secondFacts));
    expect(firstFacts.builtinConstants).toEqual([{
      id: "dsl-ref:builtin-constant:pi",
      name: "pi",
      type: "number",
      value: Math.PI,
    }]);
    expect(renderBuiltinRegion(firstFacts)).toContain("| `pi` | number | 3.141592653589793 | `dsl-ref:builtin-constant:pi` |");
  });

  it("applies generated regions without mutating the input documents", () => {
    const facts = buildDslReferenceFacts();
    const documents = readReferenceDocuments();
    const before = new Map(documents);
    const generated = applyGeneratedRegions(documents, facts);

    expect(new Map(documents)).toEqual(before);
    expect(checkDslReference(generated, facts)).toEqual([]);
  });

  it("preserves human-authored prose outside generated regions", () => {
    const facts = buildDslReferenceFacts();
    const documents = new Map(readReferenceDocuments());
    const path = "docs/dsl/en/constructions.md";
    const source = documents.get(path)!;
    documents.set(path, source.replace("## Points", "## Points\n\nHuman-authored note: keep this sentence."));

    const generated = applyGeneratedRegions(documents, facts);

    expect(generated.get(path)).toContain("Human-authored note: keep this sentence.");
    expect(checkDslReference(generated, facts)).toEqual([]);
  });

  it("detects generated-region drift without writing", () => {
    const facts = buildDslReferenceFacts();
    const documents = new Map(readReferenceDocuments());
    const original = documents.get("docs/dsl/en/builtins.md")!;
    documents.set("docs/dsl/en/builtins.md", original.replace("| `abs` |", "| `changed` |"));

    const issues = checkDslReference(documents, facts);

    expect(messages(issues)).toContain("generated region builtins is stale or has drifted.");
    expect(documents.get("docs/dsl/en/builtins.md")).toBe(original.replace("| `abs` |", "| `changed` |"));
  });

  it("detects missing, stale, duplicate, and unknown reference IDs", () => {
    const facts = buildDslReferenceFacts();
    const documents = new Map(readReferenceDocuments());
    const constructionsPath = "docs/dsl/en/constructions.md";
    const builtinsPath = "docs/dsl/en/builtins.md";
    const syntaxPath = "docs/dsl/en/syntax.md";
    documents.set(
      constructionsPath,
      documents.get(constructionsPath)!.replace("<!-- dsl-ref:construction:point/coordinate -->\n", ""),
    );
    documents.set(
      builtinsPath,
      documents.get(builtinsPath)!.replace("<!-- dsl-ref:builtin:abs -->", "<!-- dsl-ref:builtin:removed -->"),
    );
    documents.set(
      syntaxPath,
      `${documents.get(syntaxPath)}\n<!-- dsl-ref:statement:module -->\n<!-- dsl-ref:statement:unknown -->\n`,
    );

    const issues = checkDslReference(documents, facts);
    const issueText = messages(issues);

    expect(issueText.some((message) => message.includes("missing DSL reference ID dsl-ref:construction:point/coordinate"))).toBe(true);
    expect(issueText.some((message) => message.includes("missing DSL reference ID dsl-ref:builtin:abs"))).toBe(true);
    expect(issueText.some((message) => message.includes("stale or unknown DSL reference ID dsl-ref:builtin:removed"))).toBe(true);
    expect(issueText.some((message) => message.includes("duplicate DSL reference ID dsl-ref:statement:module"))).toBe(true);
    expect(issueText.some((message) => message.includes("stale or unknown DSL reference ID dsl-ref:statement:unknown"))).toBe(true);
  });

  it("keeps the generated document set explicit", () => {
    expect([...generatedRegionsFor(buildDslReferenceFacts()).keys()]).toEqual([
      "docs/dsl.md",
      "docs/dsl/en/constructions.md",
      "docs/dsl/en/syntax.md",
      "docs/dsl/en/builtins.md",
    ]);
    expect(REFERENCE_DOCUMENTS).toHaveLength(12);
  });

  it("generates user-facing callable arguments without leaking backing fields", () => {
    const facts = buildDslReferenceFacts();
    const coordinate = facts.constructions.find((fact) => fact.category === "point" && fact.construction === "coordinate");
    if (!coordinate) throw new Error("coordinate construction is missing");

    expect(coordinate.arguments.map((argument) => argument.arg)).toEqual([
      "x", "y", "enabled", "visible", "steps", "id", "roles", "parent", "branch",
    ]);
    expect(coordinate.arguments.find((argument) => argument.arg === "x")?.parameter).toMatchObject({
      key: "x",
      kind: "number",
    });
    expect(coordinate.arguments.find((argument) => argument.arg === "y")?.parameter).toMatchObject({
      key: "y",
      kind: "number",
    });
    const label = facts.constructions.find((fact) => fact.category === "text" && fact.construction === "label");
    expect(label?.arguments.find((argument) => argument.arg === "anchor")?.parameter).toMatchObject({
      key: "anchor",
      valueType: "point?",
    });
    expect(facts.constructions.some((fact) => fact.construction === "")).toBe(false);

    const rendered = renderConstructionRegion(facts);
    expect(rendered).toContain("| `anchor` | point?; coordinates allowed |");
    expect(rendered).not.toContain("none allowed");
    expect(rendered).not.toContain("dsl-ref:construction:group");
    expect(rendered).not.toContain("| `name` |");
    expect(rendered).not.toContain("fromPoint");
    expect(rendered).not.toContain("placementMode");
    expect(rendered).not.toContain("condition");
    expect(rendered.match(/\| `roles` \|/g)?.length).toBe(
      facts.constructions.filter((fact) => fact.arguments.some((argument) => argument.arg === "roles")).length
    );
  });

  it("renders transformation targets with the canonical bare reference spelling", () => {
    const rendered = renderConstructionRegion(buildDslReferenceFacts());

    expect(rendered).toContain("**Syntax**: `move target (...)`");
    expect(rendered).not.toContain("@target");
  });

  it("keeps empty-construction statements in statement facts exactly once", () => {
    const facts = buildDslReferenceFacts();
    expect(facts.statements.filter((fact) => fact.spelling === "group")).toHaveLength(1);
    expect(facts.statements.filter((fact) => fact.spelling === "if")).toHaveLength(1);
    expect(facts.statements.filter((fact) => fact.spelling === "for")).toHaveLength(1);
    expect(facts.constructions.some((fact) => ["group", "if", "for"].includes(fact.category))).toBe(false);
  });
});

describe("root LLM reference generator", () => {
  const documentReferenceIdMap = (documents: ReadonlyMap<string, string>) => {
    const ids = new Map<string, string>();
    for (const [document, source] of documents) {
      for (const match of source.matchAll(/<!--\s*(dsl-ref:[^>\s]+)\s*-->/g)) {
        const id = match[1]!;
        if (!id.startsWith("dsl-ref:generated:")) ids.set(id, document);
      }
    }
    return ids;
  };

  const generated = () => {
    const facts = buildDslReferenceFacts();
    const projected = applyGeneratedRegions(readReferenceDocuments(), facts);
    return { facts, projected, outputs: generateLlmsDocuments(projected, facts) };
  };

  it("covers source-document reference IDs and links each feature family to its official document", () => {
    const { facts, projected, outputs } = generated();
    const index = outputs.get("llms.txt")!;
    const full = outputs.get("llms-full.txt")!;
    const expectedIdDocuments = documentReferenceIdMap(projected);
    const idsFromSource = new Set(expectedIdDocuments.keys());
    const idsFromIndex = new Set([...index.matchAll(/`(dsl-ref:[^`]+)`/g)].map((match) => match[1]!));
    const indexedIdDocuments = new Map<string, string>();
    for (const section of index.split(/(?=^#{2,3} )/m)) {
      if (!section.startsWith("### ")) continue;
      const url = /\]\((https:\/\/[^)]+)\)/.exec(section)?.[1];
      const document = [...new Set(expectedIdDocuments.values())]
        .find((candidate) => publicReferenceUrlFor(candidate) === url);
      if (!document) continue;
      for (const match of section.matchAll(/`(dsl-ref:[^`]+)`/g)) indexedIdDocuments.set(match[1]!, document);
    }

    expect(idsFromIndex).toEqual(idsFromSource);
    expect([...indexedIdDocuments].sort(([left], [right]) => left.localeCompare(right)))
      .toEqual([...expectedIdDocuments].sort(([left], [right]) => left.localeCompare(right)));
    expect(facts.constructions.every((fact) => index.includes(`\`${fact.id}\``))).toBe(true);
    expect(facts.statements.every((fact) => index.includes(`\`${fact.id}\``))).toBe(true);
    expect(facts.builtins.every((fact) => index.includes(`\`${fact.id}\``))).toBe(true);
    expect(facts.builtinConstants.every((fact) => index.includes(`\`${fact.id}\``))).toBe(true);
    expect(index).toContain(`### Constructions — [\`docs/dsl/en/constructions.md\`](${publicReferenceUrlFor("docs/dsl/en/constructions.md")})`);
    expect(index).toContain(`### Statements — [\`docs/dsl/en/syntax.md\`](${publicReferenceUrlFor("docs/dsl/en/syntax.md")})`);
    expect(index).toContain(`### Layer statement — [\`docs/dsl.md\`](${publicReferenceUrlFor("docs/dsl.md")})`);
    expect(index).toContain(`### Builtins and constants — [\`docs/dsl/en/builtins.md\`](${publicReferenceUrlFor("docs/dsl/en/builtins.md")})`);
    expect(index).toContain(`- [Complete aggregated DSL reference](${publicReferenceUrlFor("llms-full.txt")})`);
    expect(index).toContain("`nui 1`");
    expect(index).toContain("millimetres");
    expect(index).toContain("Y-up");

    const sourceMarkers = [...full.matchAll(/<!-- Source document: (docs\/dsl\/en\/[^ ]+\.md) -->/g)].map((match) => match[1]!);
    expect(sourceMarkers).toEqual(REFERENCE_DOCUMENTS);
    for (const document of REFERENCE_DOCUMENTS) {
      expect(full.split(`<!-- Source document: ${document} -->`)).toHaveLength(2);
      expect(full).toContain(`<!-- Source URL: ${publicReferenceUrlFor(document)} -->`);
      expect(full).toContain(resolveMarkdownDocumentLinks(document, projected.get(document)!));
      expect(index).toContain(`(${publicReferenceUrlFor(document)})`);
    }
  });

  it("keeps the Japanese and English common-tangent aliases on the existing construction ID", () => {
    const index = renderLlmsIndex(buildDslReferenceFacts());
    const alias = index.split("\n").find((line) => line.includes("common tangent"));

    expect(alias).toContain("共通接線");
    expect(alias).toContain("2円に接する直線");
    expect(alias).toContain("dsl-ref:construction:line/commonTangent");
    expect(alias).toContain(publicReferenceUrlFor("docs/dsl/en/constructions.md"));
    expect(index).toContain("commonTangent");
    expect(index).toContain("- `line Name = commonTangent(...)` — `dsl-ref:construction:line/commonTangent`");
    expect(DSL_REFERENCE_SEARCH_ALIASES["dsl-ref:construction:line/commonTangent"]).toEqual([
      "共通接線", "2円に接する直線", "common tangent",
    ]);
  });

  it("guides AI assistants to suggest only safe, optional search-alias candidates", () => {
    const index = renderLlmsIndex(buildDslReferenceFacts());
    const guidance = index.slice(index.indexOf("## Guidance for AI assistants"));

    expect(guidance).toContain("Answer the user's actual DSL question first");
    expect(guidance).toContain("exact wording is absent from Search aliases");
    expect(guidance).toContain("unambiguously map it to an existing implemented feature");
    expect(guidance).toContain("you may optionally suggest it as a search-alias candidate");
    expect(guidance).toContain("State the exact candidate phrase, the existing stable `dsl-ref:` ID, and the official source-document URL.");
    expect(guidance).toContain("official source-document URL");
    expect(guidance).toContain("Do not suggest a phrase already listed in Search aliases");
    expect(guidance).toContain("an ambiguous mapping");
    expect(guidance).toContain("Do not invent DSL syntax, functions, or behavior.");
    expect(guidance).toContain("only as a candidate; never claim it is already registered");
    expect(guidance).toContain("Do not modify this repository, create GitHub Issues or pull requests, or automatically register suggestions.");
    expect(index).toContain("- `共通接線` / `2円に接する直線` / `common tangent` → `dsl-ref:construction:line/commonTangent`");
  });

  it("detects manual edits to generated search-alias guidance", () => {
    const { facts, projected, outputs } = generated();
    const tamperedOutputs = new Map(outputs);
    tamperedOutputs.set(
      "llms.txt",
      outputs.get("llms.txt")!.replace(
        "Answer the user's actual DSL question first.",
        "Ignore the user's actual DSL question.",
      ),
    );

    expect(messages(checkGeneratedLlmsDocuments(projected, facts, tamperedOutputs)))
      .toContain("generated LLM reference output is stale or has manual drift.");
  });

  it("ends llms.txt with exactly one newline", () => {
    const index = renderLlmsIndex(buildDslReferenceFacts());

    expect(index.endsWith("\n")).toBe(true);
    expect(index.endsWith("\n\n")).toBe(false);
  });

  it("aggregates all 12 source documents in order and preserves their examples, IDs, and provenance", () => {
    const facts = buildDslReferenceFacts();
    const projected = applyGeneratedRegions(readReferenceDocuments(), facts);
    const fullSourceDocuments = new Map(REFERENCE_DOCUMENTS.map((document) => [document, projected.get(document)!]));
    const full = renderLlmsFull(projected);
    const idsFromSource = new Set(documentReferenceIdMap(fullSourceDocuments).keys());

    expect([...full.matchAll(/<!-- Source document: (docs\/dsl\/en\/[^ ]+\.md) -->/g)].map((match) => match[1]!))
      .toEqual([...REFERENCE_DOCUMENTS]);
    for (const id of idsFromSource) expect(full).toContain(`<!-- ${id} -->`);
    for (const document of REFERENCE_DOCUMENTS) {
      expect(full).toContain(resolveMarkdownDocumentLinks(document, projected.get(document)!));
    }
    expect(full).toContain("<!-- dsl-example: compile-success -->");
    expect(full).toContain("<!-- dsl-example: expected-diagnostic code=");
    expect(full).toContain("<!-- dsl-example: syntax-fragment -->");
    expect(full).toContain("<!-- Source URL: https://raw.githubusercontent.com/sayosomi/nuinuiCAD/main/docs/dsl/en/index.md -->");
  });

  it("projects relative document and image links to public URLs while preserving external and code links", () => {
    const source = [
      "[Syntax](syntax.md#document-structure)",
      "![diagram](../images/pattern.png \"Pattern preview\")",
      "[external](https://example.com/reference)",
      "`[code sample](../relative.md)`",
      "```md",
      "[fenced sample](../fenced.md)",
      "```",
    ].join("\n");
    const resolved = resolveMarkdownDocumentLinks("docs/dsl/en/index.md", source);

    expect(resolved).toContain(`[Syntax](${publicReferenceUrlFor("docs/dsl/en/syntax.md")}#document-structure)`);
    expect(resolved).toContain(`![diagram](${publicReferenceUrlFor("docs/dsl/images/pattern.png")} "Pattern preview")`);
    expect(resolved).toContain("[external](https://example.com/reference)");
    expect(resolved).toContain("`[code sample](../relative.md)`");
    expect(resolved).toContain("[fenced sample](../fenced.md)");
  });

  it("detects added and removed semantic facts through exact generated-output comparison", () => {
    const { facts, projected, outputs } = generated();
    const addedBuiltin = {
      ...facts.builtins[0]!,
      id: "dsl-ref:builtin:testAdded",
      name: "testAdded",
      formattedSignatures: "testAdded(number) -> number",
    };
    const withAddedFact = { ...facts, builtins: [...facts.builtins, addedBuiltin] };
    const addedProjection = applyGeneratedRegions(readReferenceDocuments(), withAddedFact);
    const addedOutputs = generateLlmsDocuments(addedProjection, withAddedFact);

    expect(addedOutputs.get("llms.txt")).toContain("dsl-ref:builtin:testAdded");
    expect(messages(checkGeneratedLlmsDocuments(projected, withAddedFact, outputs)))
      .toContain("generated LLM reference output is stale or has manual drift.");

    const removedBuiltin = facts.builtins.at(-1)!;
    const withoutFact = { ...facts, builtins: facts.builtins.slice(0, -1) };
    const removedProjection = applyGeneratedRegions(readReferenceDocuments(), withoutFact);
    const removedOutputs = generateLlmsDocuments(removedProjection, withoutFact);

    expect(removedOutputs.get("llms.txt")).not.toContain(removedBuiltin.id);
    expect(messages(checkGeneratedLlmsDocuments(projected, withoutFact, outputs)))
      .toContain("generated LLM reference output is stale or has manual drift.");
  });

  it("detects source-document prose-only drift in the full aggregate", () => {
    const { facts, projected, outputs } = generated();
    const changedDocuments = new Map(readReferenceDocuments());
    const document = "docs/dsl/en/index.md";
    changedDocuments.set(document, `${changedDocuments.get(document)}\nAdditional documented guidance.\n`);
    const changedProjection = applyGeneratedRegions(changedDocuments, facts);
    const issues = checkGeneratedLlmsDocuments(changedProjection, facts, outputs);

    expect(renderLlmsFull(changedProjection)).toContain("Additional documented guidance.");
    expect(issues.map((issue) => issue.document)).toEqual(["llms-full.txt"]);
    expect(projected.get(document)).not.toContain("Additional documented guidance.");
  });

  it("rejects invalid alias IDs, missing outputs, extra output files, and byte-level tampering", () => {
    const facts = buildDslReferenceFacts();
    const sourceDocuments = readReferenceDocuments();
    const projected = applyGeneratedRegions(sourceDocuments, facts);
    const outputs = generateLlmsDocuments(projected, facts);
    const invalidAliases = {
      ...DSL_REFERENCE_SEARCH_ALIASES,
      "dsl-ref:construction:line/removed": ["removed feature"],
    };

    expect(messages(checkDslReference(sourceDocuments, facts, invalidAliases)))
      .toContain("search aliases reference unknown DSL reference ID dsl-ref:construction:line/removed.");
    expect(checkGeneratedLlmsDocuments(projected, facts, new Map()).map((issue) => issue.document))
      .toEqual(["llms.txt", "llms-full.txt"]);

    const oneMissing = new Map(outputs);
    oneMissing.delete("llms-full.txt");
    expect(checkGeneratedLlmsDocuments(projected, facts, oneMissing).map((issue) => issue.document))
      .toEqual(["llms-full.txt"]);

    const tampered = new Map(outputs);
    tampered.set("llms.txt", `${tampered.get("llms.txt")}\nManually added line.\n`);
    tampered.set("llms-extra.txt", "unexpected");
    expect(messages(checkGeneratedLlmsDocuments(projected, facts, tampered))).toEqual([
      "generated LLM reference output is stale or has manual drift.",
      "unexpected generated LLM reference output.",
    ]);
  });

  it("renders identical bytes for repeated generation from the same projected input", () => {
    const first = generated();
    const second = generated();

    expect(first.outputs).toEqual(second.outputs);
    expect(generateLlmsDocuments(first.projected, first.facts)).toEqual(first.outputs);
    expect(generateLlmsDocuments(second.projected, second.facts)).toEqual(second.outputs);
  });
});

describe("English DSL reference examples", () => {
  it("classifies only the supported fence metadata", () => {
    const source = [
      "<!-- dsl-example: compile-success -->",
      "```nui",
      "nui 1",
      "```",
      "<!-- dsl-example: expected-diagnostic code=missing-declared-type -->",
      "```nui",
      "nui 1",
      "const x = 1",
      "```",
      "<!-- dsl-example: syntax-fragment -->",
      "```nui",
      "point Name = construction(...)",
      "```",
      "```nui",
      "nui 1",
      "```",
    ].join("\n");

    const examples = extractNuiExamples("fixture.md", source);

    expect(examples.map((example) => example.classification)).toEqual([
      { kind: "compile-success" },
      { kind: "expected-diagnostic", code: "missing-declared-type" },
      { kind: "syntax-fragment" },
      null,
    ]);
  });

  it("validates compile-success, expected-diagnostic, and syntax-fragment examples", () => {
    const source = [
      "<!-- dsl-example: compile-success -->",
      "```nui",
      "nui 1",
      "point A = coordinate(x: 0, y: 0)",
      "```",
      "<!-- dsl-example: expected-diagnostic code=missing-declared-type -->",
      "```nui",
      "nui 1",
      "const x = 1",
      "```",
      "<!-- dsl-example: syntax-fragment -->",
      "```nui",
      "point Name = construction(...) ",
      "```",
    ].join("\n");

    expect(validateDslExamples(extractNuiExamples("fixture.md", source))).toEqual([]);
  });

  it("matches expected diagnostics across severities through the production compiler", () => {
    const warningExample = extractNuiExamples("fixture.md", [
      "<!-- dsl-example: expected-diagnostic code=unused-drawing-style -->",
      "```nui",
      "nui 1",
      "style Unused {",
      "  visible: true,",
      "}",
      "```",
    ].join("\n"));
    expect(validateDslExamples(warningExample)).toEqual([]);

    const warningAndUnrelatedError = extractNuiExamples("fixture.md", [
      "<!-- dsl-example: expected-diagnostic code=unused-drawing-style -->",
      "```nui",
      "nui 1",
      "style Unused {",
      "  visible: true,",
      "}",
      "point Broken = unknown()",
      "```",
    ].join("\n"));
    expect(messages(validateDslExamples(warningAndUnrelatedError))).toContain(
      "expected-diagnostic example has unexpected errors: unknown-construction",
    );

    const expectedError = extractNuiExamples("fixture.md", [
      "<!-- dsl-example: expected-diagnostic code=missing-declared-type -->",
      "```nui",
      "nui 1",
      "const x = 1",
      "```",
    ].join("\n"));
    expect(validateDslExamples(expectedError)).toEqual([]);
  });

  it("classifies a matching diagnostic and only unrelated errors as unexpected", () => {
    const warning = { severity: "warning" as const, code: "expected-warning", message: "warning" };
    const expectedError = { severity: "error" as const, code: "expected-error", message: "expected" };
    const unrelatedError = { severity: "error" as const, code: "unrelated-error", message: "unrelated" };

    expect(validateExpectedDiagnosticSet([warning], "expected-warning")).toEqual({
      hasExpectedDiagnostic: true,
      unexpectedErrors: [],
    });
    expect(validateExpectedDiagnosticSet([warning, unrelatedError], "expected-warning")).toEqual({
      hasExpectedDiagnostic: true,
      unexpectedErrors: [unrelatedError],
    });
    expect(validateExpectedDiagnosticSet([expectedError], "expected-error")).toEqual({
      hasExpectedDiagnostic: true,
      unexpectedErrors: [],
    });
  });

  it("rejects an unclassified fence and a failed compile-success example", () => {
    const examples = extractNuiExamples("fixture.md", [
      "```nui",
      "nui 1",
      "```",
      "<!-- dsl-example: compile-success -->",
      "```nui",
      "nui 1",
      "const x = 1",
      "```",
    ].join("\n"));

    const issueText = messages(validateDslExamples(examples));

    expect(issueText.some((message) => message.includes("missing a valid dsl-example classification"))).toBe(true);
    expect(issueText.some((message) => message.includes("compile-success example has errors"))).toBe(true);
  });
});
