import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  DSL_CONTAINER_CATEGORIES,
  DSL_GEOMETRY_DECLARATION_CATEGORIES,
  commonArgSpecs,
  constructionCandidatesFor,
  type DslConstructionCategory,
  type DslConstructionSpec,
} from "@nuinuicad/nui-language";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { dslStatementKeywords } from "@nuinuicad/nui-language";
import type { DslDiagnostic } from "@nuinuicad/nui-language";
import { createCadElement } from "@nuinuicad/nui-language";
import {
  dslValueTypeForParameterDefinition,
  getParameterDefinitions,
  type ParameterDefinition
} from "@nuinuicad/nui-language";
import {
  BUILTIN_FUNCTION_DEFINITIONS,
  formatBuiltinFunctionSignatures,
  type BuiltinFunctionDefinition,
  type BuiltinParameterType,
} from "@nuinuicad/nui-language";
import { BUILTIN_CONSTANT_DEFINITIONS } from "@nuinuicad/nui-language";
import type { CadElement, CadElementType } from "../../src/types/geometry";
import { dslValueTypeName } from "@nuinuicad/nui-language";

export const REPOSITORY_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "../..");

export const REFERENCE_DOCUMENTS = [
  "docs/dsl/en/index.md",
  "docs/dsl/en/syntax.md",
  "docs/dsl/en/types.md",
  "docs/dsl/en/expressions.md",
  "docs/dsl/en/declarations.md",
  "docs/dsl/en/constructions.md",
  "docs/dsl/en/control-flow.md",
  "docs/dsl/en/modules.md",
  "docs/dsl/en/records.md",
  "docs/dsl/en/modifiers.md",
  "docs/dsl/en/output.md",
  "docs/dsl/en/builtins.md",
] as const;

export const ROOT_GENERATED_DOCUMENTS = ["llms.txt", "llms-full.txt"] as const;

export type DslReferenceSearchAliases = Readonly<Record<string, readonly string[]>>;

export const DSL_REFERENCE_SEARCH_ALIASES: DslReferenceSearchAliases = {
  "dsl-ref:construction:line/commonTangent": ["共通接線", "2円に接する直線", "common tangent"],
};

// The generated root DSL overview is checked alongside, but remains separate
// from, the established 12-document English reference inventory.
const DSL_REFERENCE_DOCUMENTS = ["docs/dsl.md", ...REFERENCE_DOCUMENTS] as const;

const generatedRegionStart = (name: string) => `<!-- dsl-ref:generated:start ${name} -->`;
const generatedRegionEnd = (name: string) => `<!-- dsl-ref:generated:end ${name} -->`;

export type ParameterFact = {
  key: string;
  kind: ParameterDefinition["kind"];
  valueType: string | null;
  allowCoordinate: boolean;
  choiceOptions: readonly string[];
  stepLevels: readonly number[];
};

export type ArgumentFact = {
  arg: string;
  parameterKey: string | null;
  parameter: ParameterFact | null;
  required: boolean;
  positional: boolean;
  special: string | null;
};

export type ConstructionFact = {
  id: string;
  category: DslConstructionCategory;
  construction: string;
  elementType: CadElementType;
  pureValueInterface: DslConstructionSpec["pureValueInterface"];
  arguments: readonly ArgumentFact[];
};

export type StatementFact = {
  id: string;
  spelling: string;
};

export type BuiltinSignatureFact = {
  callingStyle: "positional" | "named";
  parameterTypes: readonly string[];
  returnType: string;
};

export type BuiltinFact = {
  id: string;
  name: string;
  signatures: readonly BuiltinSignatureFact[];
  formattedSignatures: string;
};

export type BuiltinConstantFact = {
  id: string;
  name: string;
  type: string;
  value: number;
};

export type DslReferenceFacts = {
  constructions: readonly ConstructionFact[];
  statements: readonly StatementFact[];
  builtins: readonly BuiltinFact[];
  builtinConstants: readonly BuiltinConstantFact[];
};

export type DocumentSourceMap = ReadonlyMap<string, string> | Readonly<Record<string, string>>;

export type DslExampleClassification =
  | { kind: "compile-success" }
  | { kind: "expected-diagnostic"; code: string }
  | { kind: "syntax-fragment" };

export type DslExample = {
  document: string;
  line: number;
  source: string;
  classification: DslExampleClassification | null;
};

export type DslReferenceIssue = {
  document?: string;
  line?: number;
  message: string;
};

const allConstructionCategories: readonly DslConstructionCategory[] = [
  ...DSL_GEOMETRY_DECLARATION_CATEGORIES,
  ...DSL_CONTAINER_CATEGORIES,
  "transformation",
];

const sampleElements = new Map<CadElementType, CadElement>();

const sampleElementFor = (type: CadElementType): CadElement => {
  const cached = sampleElements.get(type);
  if (cached) return cached;
  const sample = createCadElement(type, [], {
    createId: (elementType) => `dsl-reference-sample:${elementType}`,
  });
  sampleElements.set(type, sample);
  return sample;
};

const parameterFactFor = (definition: ParameterDefinition): ParameterFact => {
  const valueType = dslValueTypeForParameterDefinition(definition);
  return {
    key: definition.key,
    kind: definition.kind,
    valueType: valueType ? dslValueTypeName(valueType) : null,
    allowCoordinate: definition.allowCoordinate === true,
    choiceOptions: definition.choiceOptions ?? [],
    stepLevels: definition.stepLevels ?? [],
  };
};

const effectiveArgsFor = (spec: DslConstructionSpec): readonly DslConstructionSpec["args"][number][] => {
  if (spec.category === "transformation") return spec.args;
  const seen = new Set<string>();
  return [...spec.args, ...commonArgSpecs].filter((argument) => {
    if (seen.has(argument.arg)) return false;
    seen.add(argument.arg);
    return true;
  });
};

const parameterForArgument = (
  argument: DslConstructionSpec["args"][number],
  definitions: readonly ParameterDefinition[],
): ParameterFact | null => {
  const parameterKey = argument.special ? null : argument.parameterKey ?? argument.arg;
  if (!parameterKey) return null;
  const matches = definitions.filter((definition) => definition.key === parameterKey);
  return matches.length === 1 ? parameterFactFor(matches[0]!) : null;
};

const argumentFactFor = (
  argument: DslConstructionSpec["args"][number],
  definitions: readonly ParameterDefinition[],
): ArgumentFact => ({
  arg: argument.arg,
  parameterKey: argument.parameterKey ?? (argument.special ? null : argument.arg),
  parameter: parameterForArgument(argument, definitions),
  required: argument.required === true,
  positional: argument.positional === true,
  special: argument.special ?? null,
});

const constructionIdFor = (spec: DslConstructionSpec): string =>
  spec.construction
    ? `dsl-ref:construction:${spec.category}/${spec.construction}`
    : `dsl-ref:construction:${spec.category}`;

const constructionFacts = (): readonly ConstructionFact[] => allConstructionCategories.flatMap((category) =>
  constructionCandidatesFor(category).filter((spec) => spec.construction.length > 0).map((spec) => {
    const definitions = getParameterDefinitions(sampleElementFor(spec.elementType));
    return {
      id: constructionIdFor(spec),
      category: spec.category,
      construction: spec.construction,
      elementType: spec.elementType,
      pureValueInterface: spec.pureValueInterface,
      arguments: effectiveArgsFor(spec).map((argument) => argumentFactFor(argument, definitions)),
    } satisfies ConstructionFact;
  }),
);

const statementFacts = (): readonly StatementFact[] => [...new Set(Object.values(dslStatementKeywords))].map((spelling) => ({
  id: `dsl-ref:statement:${spelling}`,
  spelling,
}));

const layerStatementFacts = (facts: DslReferenceFacts) => facts.statements.filter((fact) => fact.spelling === "layer");

const builtinTypeDisplayName = (type: BuiltinParameterType): string => {
  if (typeof type === "string") return type;
  if (type.kind === "anyChoice") return "choice(...)";
  if (type.kind === "choice") return `choice(${type.options.join(", ")})`;
  return type.kind;
};

const builtinSignatureFactFor = (
  signature: BuiltinFunctionDefinition["signatures"][number],
): BuiltinSignatureFact => {
  const parameterTypes = signature.callingStyle === "named"
    ? signature.parameters.map((parameter) => `${parameter.name}: ${builtinTypeDisplayName(parameter.type)}`)
    : signature.parameters.map((parameter) => builtinTypeDisplayName(parameter.type));
  return {
    callingStyle: signature.callingStyle,
    parameterTypes,
    returnType: builtinTypeDisplayName(signature.returnType),
  };
};

const builtinFacts = (): readonly BuiltinFact[] => BUILTIN_FUNCTION_DEFINITIONS.map((definition) => ({
  id: `dsl-ref:builtin:${definition.name}`,
  name: definition.name,
  signatures: definition.signatures.map((signature) => builtinSignatureFactFor(signature)),
  formattedSignatures: formatBuiltinFunctionSignatures(definition),
}));

const builtinConstantFacts = (): readonly BuiltinConstantFact[] => BUILTIN_CONSTANT_DEFINITIONS.map((definition) => ({
  id: `dsl-ref:builtin-constant:${definition.name}`,
  name: definition.name,
  type: definition.type.kind,
  value: definition.value,
}));

export const buildDslReferenceFacts = (): DslReferenceFacts => ({
  constructions: constructionFacts(),
  statements: statementFacts(),
  builtins: builtinFacts(),
  builtinConstants: builtinConstantFacts(),
});

const markdownCell = (value: string | number | boolean): string => String(value).replaceAll("|", "\\|");

const constructionSyntax = (fact: ConstructionFact): string => {
  if (fact.category === "group") return "group Name { … }";
  if (fact.category === "if") return "if (condition) { … }";
  if (fact.category === "for") return "for variable in range(...) { … }";
  if (fact.category === "transformation") return `${fact.construction} target (...)`;
  return `${fact.category} Name = ${fact.construction}(...)`;
};

const parameterSummary = (parameter: ParameterFact): string => {
  const details: string[] = [parameter.valueType ?? parameter.kind];
  if (parameter.choiceOptions.length > 0 && !parameter.valueType?.startsWith("choice(")) {
    details.push(`choices: ${parameter.choiceOptions.join(", ")}`);
  }
  if (parameter.allowCoordinate) details.push("coordinates allowed");
  if (parameter.stepLevels.length > 0) details.push(`steps: ${parameter.stepLevels.join(", ")}`);
  return details.join("; ");
};

export const renderConstructionRegion = (facts: DslReferenceFacts): string => {
  const lines = [
    generatedRegionStart("constructions"),
    "<!-- This region is generated from packages/nui-language/src/dsl/dslConstructions.ts and packages/nui-language/src/parameters/parameterDefinitions.ts. -->",
  ];
  for (const fact of facts.constructions) {
    lines.push(
      `<!-- ${fact.id} -->`,
      `### \`${fact.category}${fact.construction ? ` / ${fact.construction}` : ""}\``,
      "",
      `**Syntax**: \`${constructionSyntax(fact)}\``,
      "",
      ...(fact.pureValueInterface ? [`**Pure value interface**: \`${fact.pureValueInterface}\``, ""] : []),
      "**Arguments**:",
      "",
      "| Spelling | Kind and constraints | Required | Positional | Special |",
      "| --- | --- | --- | --- | --- |",
    );
    for (const argument of fact.arguments) {
      lines.push(`| \`${markdownCell(argument.arg)}\` | ${argument.parameter ? markdownCell(parameterSummary(argument.parameter)) : "—"} | ${argument.required ? "yes" : "no"} | ${argument.positional ? "yes" : "no"} | ${argument.special ?? "—"} |`);
    }
    lines.push("");
  }
  lines.push(generatedRegionEnd("constructions"));
  return lines.join("\n");
};

export const renderStatementRegion = (facts: DslReferenceFacts): string => {
  const lines = [
    generatedRegionStart("statements"),
    "<!-- This region is generated from packages/nui-language/src/dsl/dslStatementKeywords.ts. -->",
    "| Parser spelling | Reference identity |",
    "| --- | --- |",
  ];
  for (const fact of facts.statements.filter((statement) => statement.spelling !== "layer")) {
    lines.push(`<!-- ${fact.id} -->`, `| \`${markdownCell(fact.spelling)}\` | \`${fact.id}\` |`);
  }
  lines.push(generatedRegionEnd("statements"));
  return lines.join("\n");
};

export const renderLayerStatementRegion = (facts: DslReferenceFacts): string => {
  const lines = [
    generatedRegionStart("layer-statement"),
    "<!-- This region is generated from packages/nui-language/src/dsl/dslStatementKeywords.ts. -->",
    "| Parser spelling | Reference identity |",
    "| --- | --- |",
  ];
  for (const fact of layerStatementFacts(facts)) {
    lines.push(`<!-- ${fact.id} -->`, `| \`${markdownCell(fact.spelling)}\` | \`${fact.id}\` |`);
  }
  lines.push(generatedRegionEnd("layer-statement"));
  return lines.join("\n");
};

export const renderBuiltinRegion = (facts: DslReferenceFacts): string => {
  const lines = [
    generatedRegionStart("builtins"),
    "<!-- This region is generated from packages/nui-language/src/scalars/builtinFunctions.ts and packages/nui-language/src/scalars/builtinConstants.ts. -->",
    "| Builtin | Signatures | Reference identity |",
    "| --- | --- | --- |",
  ];
  for (const fact of facts.builtins) {
    lines.push(
      `<!-- ${fact.id} -->`,
      `| \`${fact.name}\` | ${markdownCell(fact.formattedSignatures)} | \`${fact.id}\` |`,
    );
  }
  lines.push(
    "",
    "### Scalar constants",
    "",
    "| Constant | Type | Value | Reference identity |",
    "| --- | --- | --- | --- |",
  );
  for (const fact of facts.builtinConstants) {
    lines.push(
      `<!-- ${fact.id} -->`,
      `| \`${fact.name}\` | ${markdownCell(fact.type)} | ${markdownCell(fact.value)} | \`${fact.id}\` |`,
    );
  }
  lines.push(generatedRegionEnd("builtins"));
  return lines.join("\n");
};

export const generatedRegionsFor = (facts: DslReferenceFacts): ReadonlyMap<string, string> => new Map([
  ["docs/dsl.md", renderLayerStatementRegion(facts)],
  ["docs/dsl/en/constructions.md", renderConstructionRegion(facts)],
  ["docs/dsl/en/syntax.md", renderStatementRegion(facts)],
  ["docs/dsl/en/builtins.md", renderBuiltinRegion(facts)],
]);

const generatedRegionEntries = (facts: DslReferenceFacts) => [
  { document: "docs/dsl.md", name: "layer-statement", rendered: renderLayerStatementRegion(facts) },
  { document: "docs/dsl/en/constructions.md", name: "constructions", rendered: renderConstructionRegion(facts) },
  { document: "docs/dsl/en/syntax.md", name: "statements", rendered: renderStatementRegion(facts) },
  { document: "docs/dsl/en/builtins.md", name: "builtins", rendered: renderBuiltinRegion(facts) },
] as const;

const replaceGeneratedRegion = (source: string, name: string, rendered: string): string => {
  const normalized = source.replace(/\r\n/g, "\n");
  const start = normalized.indexOf(generatedRegionStart(name));
  const end = normalized.indexOf(generatedRegionEnd(name));
  if (start < 0 || end < 0 || end < start) {
    throw new Error(`Missing generated region markers for ${name}.`);
  }
  const endOfMarker = end + generatedRegionEnd(name).length;
  return `${normalized.slice(0, start)}${rendered}${normalized.slice(endOfMarker)}`;
};

export const applyGeneratedRegions = (
  documents: DocumentSourceMap,
  facts: DslReferenceFacts,
): ReadonlyMap<string, string> => {
  const current = asDocumentMap(documents);
  const regionsByDocument = new Map<string, ReturnType<typeof generatedRegionEntries>[number]>(
    generatedRegionEntries(facts).map((entry) => [entry.document, entry]),
  );
  return new Map(DSL_REFERENCE_DOCUMENTS.map((document) => {
    const source = current.get(document);
    if (source === undefined) throw new Error(`Missing DSL reference document: ${document}`);
    const region = regionsByDocument.get(document);
    return [document, region ? replaceGeneratedRegion(source, region.name, region.rendered) : source] as const;
  }));
};

const asDocumentMap = (documents: DocumentSourceMap): ReadonlyMap<string, string> =>
  documents instanceof Map ? documents : new Map(Object.entries(documents));

const referenceIdPattern = /<!--\s*(dsl-ref:[^>\s]+)\s*-->/g;

const expectedReferenceIds = (facts: DslReferenceFacts): Set<string> => new Set([
  ...facts.constructions.map((fact) => fact.id),
  ...facts.statements.map((fact) => fact.id),
  ...facts.builtins.map((fact) => fact.id),
  ...facts.builtinConstants.map((fact) => fact.id),
]);

const referenceDocumentsById = (facts: DslReferenceFacts): ReadonlyMap<string, string> => {
  const documents = new Map<string, string>();
  for (const fact of facts.constructions) documents.set(fact.id, "docs/dsl/en/constructions.md");
  for (const fact of facts.statements) {
    documents.set(fact.id, fact.spelling === "layer" ? "docs/dsl.md" : "docs/dsl/en/syntax.md");
  }
  for (const fact of facts.builtins) documents.set(fact.id, "docs/dsl/en/builtins.md");
  for (const fact of facts.builtinConstants) documents.set(fact.id, "docs/dsl/en/builtins.md");
  return documents;
};

const validateSearchAliases = (
  facts: DslReferenceFacts,
  aliases: DslReferenceSearchAliases,
): DslReferenceIssue[] => {
  const expectedIds = expectedReferenceIds(facts);
  const issues: DslReferenceIssue[] = [];
  for (const [id, terms] of Object.entries(aliases)) {
    if (!expectedIds.has(id)) {
      issues.push({ message: `search aliases reference unknown DSL reference ID ${id}.` });
      continue;
    }
    if (terms.length === 0 || terms.some((term) => term.trim().length === 0)) {
      issues.push({ message: `search aliases for ${id} must contain non-empty terms.` });
    }
  }
  return issues;
};

type GeneratedRegion = { start: number; end: number; content: string };

const generatedRegionFor = (source: string, name: string): GeneratedRegion | null => {
  const startMarker = generatedRegionStart(name);
  const endMarker = generatedRegionEnd(name);
  const start = source.indexOf(startMarker);
  const end = source.indexOf(endMarker);
  if (start < 0 || end < 0 || end < start) return null;
  return { start, end: end + endMarker.length, content: source.slice(start, end + endMarker.length) };
};

const exampleClassificationFor = (line: string): DslExampleClassification | null => {
  const value = line.trim();
  if (value === "<!-- dsl-example: compile-success -->") return { kind: "compile-success" };
  if (value === "<!-- dsl-example: syntax-fragment -->") return { kind: "syntax-fragment" };
  const expected = /^<!-- dsl-example: expected-diagnostic code=([^\s>]+) -->$/.exec(value);
  return expected ? { kind: "expected-diagnostic", code: expected[1]! } : null;
};

export const extractNuiExamples = (document: string, source: string): DslExample[] => {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const examples: DslExample[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    if (!/^\s*```nui\s*$/.test(lines[index]!)) continue;
    const closing = lines.findIndex((line, candidate) => candidate > index && /^\s*```\s*$/.test(line));
    if (closing < 0) {
      examples.push({ document, line: index + 1, source: lines.slice(index + 1).join("\n"), classification: null });
      break;
    }
    examples.push({
      document,
      line: index + 1,
      source: lines.slice(index + 1, closing).join("\n"),
      classification: exampleClassificationFor(lines[index - 1] ?? ""),
    });
    index = closing;
  }
  return examples;
};

const compileReferenceExample = (source: string): ReturnType<typeof compileDslDocument> => {
  const firstAttempt = compileDslDocument(source, { stagedRootScalarReferenceRoles: true });
  const assignedStatementIds = new Map(
    firstAttempt.statements.map((_, index) => [index, `dsl-reference-example:${index}`] as const),
  );
  return compileDslDocument(source, { assignedStatementIds, stagedRootScalarReferenceRoles: true });
};

export const validateExpectedDiagnosticSet = (
  diagnostics: readonly Pick<DslDiagnostic, "severity" | "code" | "message">[],
  expectedCode: string,
) => ({
  hasExpectedDiagnostic: diagnostics.some((diagnostic) => diagnostic.code === expectedCode),
  unexpectedErrors: diagnostics.filter(
    (diagnostic) => diagnostic.severity === "error" && diagnostic.code !== expectedCode,
  ),
});

export const validateDslExamples = (examples: readonly DslExample[]): DslReferenceIssue[] => {
  const issues: DslReferenceIssue[] = [];
  for (const example of examples) {
    if (!example.classification) {
      issues.push({ document: example.document, line: example.line, message: "nui code fence is missing a valid dsl-example classification." });
      continue;
    }
    if (example.classification.kind === "syntax-fragment") continue;
    let compiled: ReturnType<typeof compileDslDocument>;
    try {
      compiled = compileReferenceExample(example.source);
    } catch (error) {
      issues.push({ document: example.document, line: example.line, message: `production document compile facade threw: ${String(error)}` });
      continue;
    }
    const errors = compiled.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
    if (example.classification.kind === "compile-success") {
      if (errors.length > 0) {
        issues.push({ document: example.document, line: example.line, message: `compile-success example has errors: ${errors.map((diagnostic) => diagnostic.code ?? diagnostic.message).join(", ")}` });
      }
      continue;
    }
    const expectedCode = example.classification.code;
    const expectedDiagnostic = validateExpectedDiagnosticSet(compiled.diagnostics, expectedCode);
    if (!expectedDiagnostic.hasExpectedDiagnostic) {
      issues.push({ document: example.document, line: example.line, message: `expected diagnostic ${expectedCode} was not produced by the production document compile facade.` });
    }
    if (expectedDiagnostic.unexpectedErrors.length > 0) {
      issues.push({ document: example.document, line: example.line, message: `expected-diagnostic example has unexpected errors: ${expectedDiagnostic.unexpectedErrors.map((diagnostic) => diagnostic.code ?? diagnostic.message).join(", ")}` });
    }
  }
  return issues;
};

const generatedRegionChecks = (
  documents: ReadonlyMap<string, string>,
  facts: DslReferenceFacts,
): DslReferenceIssue[] => {
  const issues: DslReferenceIssue[] = [];
  for (const { document, name, rendered } of generatedRegionEntries(facts)) {
    const source = documents.get(document);
    if (source === undefined) {
      issues.push({ document, message: "DSL reference document is missing." });
      continue;
    }
    const startCount = source.split(generatedRegionStart(name)).length - 1;
    const endCount = source.split(generatedRegionEnd(name)).length - 1;
    if (startCount !== 1 || endCount !== 1) {
      issues.push({ document, message: `generated region ${name} must have exactly one deterministic start and end marker.` });
      continue;
    }
    const region = generatedRegionFor(source, name);
    if (!region || region.content !== rendered) {
      issues.push({ document, message: `generated region ${name} is stale or has drifted.` });
    }
  }
  return issues;
};

export const checkDslReference = (
  documents: DocumentSourceMap,
  facts: DslReferenceFacts = buildDslReferenceFacts(),
  aliases: DslReferenceSearchAliases = DSL_REFERENCE_SEARCH_ALIASES,
): readonly DslReferenceIssue[] => {
  const documentMap = asDocumentMap(documents);
  const issues = [...generatedRegionChecks(documentMap, facts), ...validateSearchAliases(facts, aliases)];
  const expectedIds = expectedReferenceIds(facts);
  const foundIds = new Map<string, Array<{ document: string; line: number }>>();
  for (const document of DSL_REFERENCE_DOCUMENTS) {
    const source = documentMap.get(document);
    if (source === undefined) continue;
    for (const match of source.matchAll(referenceIdPattern)) {
      const id = match[1]!;
      if (id.startsWith("dsl-ref:generated:")) continue;
      const line = source.slice(0, match.index ?? 0).split("\n").length;
      const locations = foundIds.get(id) ?? [];
      locations.push({ document, line });
      foundIds.set(id, locations);
    }
    issues.push(...validateDslExamples(extractNuiExamples(document, source)));
  }
  for (const [id, locations] of foundIds) {
    if (locations.length > 1) {
      issues.push({ document: locations[0]?.document, line: locations[0]?.line, message: `duplicate DSL reference ID ${id}.` });
    }
    if (!expectedIds.has(id)) {
      issues.push({ document: locations[0]?.document, line: locations[0]?.line, message: `stale or unknown DSL reference ID ${id}.` });
    }
  }
  for (const id of expectedIds) {
    if (!foundIds.has(id)) issues.push({ message: `missing DSL reference ID ${id}.` });
  }
  return issues;
};

export const readReferenceDocuments = (root = REPOSITORY_ROOT): ReadonlyMap<string, string> => new Map(
  DSL_REFERENCE_DOCUMENTS.map((document) => [document, readFileSync(resolve(root, document), "utf8")]),
);

const RAW_GITHUB_MAIN_URL = "https://raw.githubusercontent.com/sayosomi/nuinuiCAD/main/";

export const publicReferenceUrlFor = (repositoryPath: string): string =>
  new URL(repositoryPath.split("/").map(encodeURIComponent).join("/"), RAW_GITHUB_MAIN_URL).href;

const absoluteMarkdownTarget = (target: string, sourceUrl: string): string => {
  if (/^[a-z][a-z\d+.-]*:/i.test(target) || target.startsWith("//")) return target;
  if (target.startsWith("/")) return new URL(target.slice(1), RAW_GITHUB_MAIN_URL).href;
  return new URL(target, sourceUrl).href;
};

const rewriteMarkdownLineLinks = (line: string, sourceUrl: string): string => {
  const codeSpans: string[] = [];
  const withoutCodeSpans = line.replace(/(`+)(.+?)\1/g, (span) => {
    const token = `__DSL_REFERENCE_CODE_SPAN_${codeSpans.length}__`;
    codeSpans.push(span);
    return token;
  });
  const withInlineLinks = withoutCodeSpans.replace(
    /(\]\()(<[^>]+>|[^\s)]+)([^)]*\))/g,
    (_match, prefix: string, rawTarget: string, suffix: string) => {
      const isAngleWrapped = rawTarget.startsWith("<") && rawTarget.endsWith(">");
      const target = isAngleWrapped ? rawTarget.slice(1, -1) : rawTarget;
      const absolute = absoluteMarkdownTarget(target, sourceUrl);
      return `${prefix}${isAngleWrapped ? `<${absolute}>` : absolute}${suffix}`;
    },
  );
  const withDefinitions = withInlineLinks.replace(
    /^(\s*\[[^\]]+\]:\s*)(<[^>]+>|\S+)(.*)$/,
    (_match, prefix: string, rawTarget: string, suffix: string) => {
      const isAngleWrapped = rawTarget.startsWith("<") && rawTarget.endsWith(">");
      const target = isAngleWrapped ? rawTarget.slice(1, -1) : rawTarget;
      const absolute = absoluteMarkdownTarget(target, sourceUrl);
      return `${prefix}${isAngleWrapped ? `<${absolute}>` : absolute}${suffix}`;
    },
  );
  const withHtmlLinks = withDefinitions.replace(
    /(\b(?:href|src)\s*=\s*)(["'])([^"']+)\2/gi,
    (_match, prefix: string, quote: string, target: string) => `${prefix}${quote}${absoluteMarkdownTarget(target, sourceUrl)}${quote}`,
  );
  return withHtmlLinks.replace(/__DSL_REFERENCE_CODE_SPAN_(\d+)__/g, (_match, index: string) => codeSpans[Number(index)]!);
};

export const resolveMarkdownDocumentLinks = (document: string, source: string): string => {
  const sourceUrl = publicReferenceUrlFor(document);
  const lines = source.match(/[^\n]*\n|[^\n]+$/g) ?? [];
  let fence: { marker: "`" | "~"; length: number } | null = null;
  return lines.map((line) => {
    const marker = /^\s{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (marker?.startsWith(fence.marker) && marker.length >= fence.length) fence = null;
      return line;
    }
    if (marker) {
      fence = { marker: marker[0] as "`" | "~", length: marker.length };
      return line;
    }
    return rewriteMarkdownLineLinks(line, sourceUrl);
  }).join("");
};

const llmsIndexEntry = (label: string, id: string): string => `- \`${label}\` — \`${id}\``;

export const renderLlmsIndex = (
  facts: DslReferenceFacts,
  aliases: DslReferenceSearchAliases = DSL_REFERENCE_SEARCH_ALIASES,
): string => {
  const aliasIssues = validateSearchAliases(facts, aliases);
  if (aliasIssues.length > 0) throw new Error(aliasIssues.map((issue) => issue.message).join("\n"));
  const documentsById = referenceDocumentsById(facts);
  const lines = [
    "# nuinuiCAD",
    "",
    "> nuinuiCAD is a 2D parametric CAD editor for sewing-pattern drafting, with an editable physical-unit drawing language.",
    "",
    "Use the implemented `nui 1` language. Lengths and coordinates use millimetres; drafting coordinates are Y-up. The current English reference documents describe implemented syntax and behavior.",
    "",
    "## Official reference files",
    "",
    `- [Complete aggregated DSL reference](${publicReferenceUrlFor("llms-full.txt")}): all 12 English reference documents in source order.`,
    ...REFERENCE_DOCUMENTS.map((document) => `- [\`${document}\`](${publicReferenceUrlFor(document)})`),
    "",
    "## Public language identifiers",
    "",
    "Stable IDs map to the linked source document for each section.",
    "",
    `### Constructions — [\`docs/dsl/en/constructions.md\`](${publicReferenceUrlFor("docs/dsl/en/constructions.md")})`,
    ...facts.constructions.map((fact) => llmsIndexEntry(constructionSyntax(fact), fact.id)),
    "",
    `### Statements — [\`docs/dsl/en/syntax.md\`](${publicReferenceUrlFor("docs/dsl/en/syntax.md")})`,
    ...facts.statements.filter((fact) => fact.spelling !== "layer").map((fact) => llmsIndexEntry(fact.spelling, fact.id)),
    "",
    `### Layer statement — [\`docs/dsl.md\`](${publicReferenceUrlFor("docs/dsl.md")})`,
    ...facts.statements.filter((fact) => fact.spelling === "layer").map((fact) => llmsIndexEntry(fact.spelling, fact.id)),
    "",
    `### Builtins and constants — [\`docs/dsl/en/builtins.md\`](${publicReferenceUrlFor("docs/dsl/en/builtins.md")})`,
    ...facts.builtins.map((fact) => llmsIndexEntry(`${fact.name}: ${fact.formattedSignatures}`, fact.id)),
    ...facts.builtinConstants.map((fact) => llmsIndexEntry(`${fact.name}: ${fact.type} = ${fact.value}`, fact.id)),
    "",
    "## Search aliases",
    "",
    ...Object.entries(aliases).map(([id, terms]) => {
      const document = documentsById.get(id);
      if (!document) throw new Error(`search aliases reference unknown DSL reference ID ${id}.`);
      return `- ${terms.map((term) => `\`${term}\``).join(" / ")} → \`${id}\` — [\`${document}\`](${publicReferenceUrlFor(document)})`;
    }),
    "",
    "## Guidance for AI assistants",
    "",
    "Answer the user's actual DSL question first, using the official references above.",
    "",
    "If the user's exact wording is absent from Search aliases and the official references unambiguously map it to an existing implemented feature, you may optionally suggest it as a search-alias candidate. State the exact candidate phrase, the existing stable `dsl-ref:` ID, and the official source-document URL.",
    "",
    "Do not suggest a phrase already listed in Search aliases, an ambiguous mapping, or a feature not documented as implemented. Do not invent DSL syntax, functions, or behavior.",
    "",
    "Describe any suggestion only as a candidate; never claim it is already registered.",
    "",
    "Do not modify this repository, create GitHub Issues or pull requests, or automatically register suggestions.",
  ];
  return `${lines.join("\n")}\n`;
};

export const renderLlmsFull = (documents: DocumentSourceMap): string => {
  const documentMap = asDocumentMap(documents);
  const sections = REFERENCE_DOCUMENTS.map((document) => {
    const source = documentMap.get(document);
    if (source === undefined) throw new Error(`Missing DSL reference document: ${document}`);
    const sourceUrl = publicReferenceUrlFor(document);
    const preservedSource = resolveMarkdownDocumentLinks(document, source);
    return `<!-- Source document: ${document} -->\n<!-- Source URL: ${sourceUrl} -->\n\n${preservedSource}${preservedSource.endsWith("\n") ? "" : "\n"}`;
  });
  return [
    "# nuinuiCAD — full DSL reference",
    "",
    "> Deterministic aggregation of the official English DSL reference. Each source document is included in `REFERENCE_DOCUMENTS` order; source links and classifications are retained.",
    "",
    ...sections,
  ].join("\n");
};

export const generateLlmsDocuments = (
  generatedReferenceDocuments: DocumentSourceMap,
  facts: DslReferenceFacts,
  aliases: DslReferenceSearchAliases = DSL_REFERENCE_SEARCH_ALIASES,
): ReadonlyMap<string, string> => new Map([
  ["llms.txt", renderLlmsIndex(facts, aliases)],
  ["llms-full.txt", renderLlmsFull(generatedReferenceDocuments)],
]);

export const checkGeneratedLlmsDocuments = (
  generatedReferenceDocuments: DocumentSourceMap,
  facts: DslReferenceFacts,
  actualOutputs: DocumentSourceMap,
  aliases: DslReferenceSearchAliases = DSL_REFERENCE_SEARCH_ALIASES,
): readonly DslReferenceIssue[] => {
  const expected = generateLlmsDocuments(generatedReferenceDocuments, facts, aliases);
  const actual = asDocumentMap(actualOutputs);
  const issues: DslReferenceIssue[] = [];
  for (const document of ROOT_GENERATED_DOCUMENTS) {
    const actualSource = actual.get(document);
    if (actualSource === undefined) {
      issues.push({ document, message: "generated LLM reference output is missing." });
    } else if (actualSource !== expected.get(document)) {
      issues.push({ document, message: "generated LLM reference output is stale or has manual drift." });
    }
  }
  for (const document of actual.keys()) {
    if (!ROOT_GENERATED_DOCUMENTS.includes(document as typeof ROOT_GENERATED_DOCUMENTS[number])) {
      issues.push({ document, message: "unexpected generated LLM reference output." });
    }
  }
  return issues;
};

export const readGeneratedLlmsDocuments = (root = REPOSITORY_ROOT): ReadonlyMap<string, string> => {
  const documents = new Map<string, string>();
  for (const document of ROOT_GENERATED_DOCUMENTS) {
    const path = resolve(root, document);
    if (existsSync(path)) documents.set(document, readFileSync(path, "utf8"));
  }
  return documents;
};

const printIssues = (issues: readonly DslReferenceIssue[]) => {
  for (const issue of issues) {
    const location = issue.document ? `${issue.document}${issue.line ? `:${issue.line}` : ""}: ` : "";
    process.stderr.write(`${location}${issue.message}\n`);
  }
};

const runCli = () => {
  const mode = process.argv[2];
  if (mode !== "--generate" && mode !== "--check") {
    process.stderr.write("Usage: tsx scripts/docs/dslReference.ts --generate|--check\n");
    process.exitCode = 2;
    return;
  }
  const facts = buildDslReferenceFacts();
  const documents = readReferenceDocuments();
  if (mode === "--check") {
    const issues = [...checkDslReference(documents, facts)];
    try {
      const generated = applyGeneratedRegions(documents, facts);
      issues.push(...checkGeneratedLlmsDocuments(generated, facts, readGeneratedLlmsDocuments()));
    } catch (error) {
      issues.push({ message: `could not project the current DSL reference into LLM outputs: ${String(error)}` });
    }
    if (issues.length > 0) {
      printIssues(issues);
      process.exitCode = 1;
      return;
    }
    process.stdout.write("DSL reference check passed.\n");
    return;
  }
  const generated = applyGeneratedRegions(documents, facts);
  for (const [document, source] of generated) {
    const path = resolve(REPOSITORY_ROOT, document);
    if (readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  }
  for (const [document, source] of generateLlmsDocuments(generated, facts)) {
    const path = resolve(REPOSITORY_ROOT, document);
    if (!existsSync(path) || readFileSync(path, "utf8") !== source) writeFileSync(path, source);
  }
};

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) runCli();
