import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolve, dirname, relative, isAbsolute } from "node:path";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { pathToFileURL } from "node:url";
import ts from "typescript";
import { groupOperationFamily, reviewedNativeRegistrationSites } from "./groupOperationReview";
import {
  parseDsl, parseDslSourceReference, scanDslSource, parseGeometryArrayExpression, type GeometryArrayExpression, type DslValueType,
  compileDslDocument, createModuleRuntimeContext, createDslSemanticOccurrenceIndex, dslSemanticIdentityKey,
  parseScalarExpression, type ScalarExpressionAst,
  type DslStatement
} from "@nuinuicad/nui-language";
import { buildMultiDocumentImportGraph, analyzeMultiDocumentModuleSemantics, documentIdFromHost,
  savedSourceFingerprintFromHost, moduleDeclarationContributor } from "@nuinuicad/nui-language/workspace";

/** Search candidates are deliberately not claims of semantic use. In
 * particular Rust paths, comments, editor fixtures and arbitrary strings may
 * contain the same punctuation. Keep the full candidate ledger separately. */
const candidatePatterns = {
  naming: /\b(?:group|groupId|namespace|apply|module::|parentGroupId|groupPath|GroupElement|scopeDepth|groupDepth|groupScopes|groupsById)\b|::/i,
  membership: /\b(?:parentGroupId|groupId|descendantIds|ancestorGroupIds|ForGroup|groupMembers|subtreeIds)\b/i,
  layerStyle: /\b(?:layer|style|modifier|layerReference|modifierNames|effectiveDrawableLayer)\b/i,
  gates: /\b(?:enabled|visible|activity|hidden|disabled|conditionalGroup|forGroup)\b/i,
  placement: /\b(?:place|placement|origin|layout|print|svg|groupId)\b/i,
  operations: /\b(?:pick|reveal|rename|definition|references|drag|selection|copy|shorten|expand|stepValue|refactor|fold|outline)\b/i,
  boundary: /\b(?:import|export|mirrorCopy|baseLines|if|for|extract|transformCopy)\b/,
  fixedDepthCandidate: /(?:(?:group|scope)?depth|(?:group|scope|path|segment)(?:s|Ids|Path|Depth|Chain)?\.length)\s*(?:===?|!==?|<=?|>=?)\s*\d+\b|\b(?:parentGroupId|parentId)\b.*\b(?:parentGroupId|parentId)\b/i
} as const;
type SearchRole = keyof typeof candidatePatterns;

export const candidateRoles = (line: string): SearchRole[] =>
  (Object.keys(candidatePatterns) as SearchRole[]).filter(role => candidatePatterns[role].test(line));

type ParsedRole = string;
const qualifiedReferenceRole = (text: string): string[] => {
  const parsed = parseDslSourceReference(text.trim());
  if (parsed.kind !== "valid") return [];
  const { path } = parsed.reference;
  if (path.absolute) return ["absolute-reference"];
  if (path.moduleBody) return ["module-qualified-reference"];
  if (path.segments.length > 1) return ["qualified-reference"];
  return [];
};

const expressionReferenceRoles = (raw: string): string[] => {
  const text = raw.trim();
  const parsed = parseScalarExpression(text, { start: 0, end: text.length },
    { rolePostfix: true, allowPointOffsetPair: true });
  if (!parsed.ast) {
    // The separate canonical collection grammar owns value-for, typed lists
    // and collection conditionals. Reuse its source spans and binders.
    const collection = parseGeometryArrayExpression(text, { start: 0, end: text.length }, true).expression;
    if (!collection) return qualifiedReferenceRole(text);
    const arrayRoles = (node: GeometryArrayExpression): string[] => {
      switch (node.kind) {
        case "none": return [];
        case "reference": return qualifiedReferenceRole(node.text);
        case "literal": return node.members.flatMap(member => expressionReferenceRoles(member.text));
        case "valueFor": return [
          "value-for", ...(["namespace", "apply"].includes(node.binder) ? ["new-keyword-collision"] : []),
          ...expressionReferenceRoles(node.sourceText), ...expressionReferenceRoles(text.slice(node.bodySpan.start, node.bodySpan.end))
        ];
        case "if": return ["value-if", ...expressionReferenceRoles(node.conditionText), ...arrayRoles(node.thenBranch),
          ...(node.elseBranch ? arrayRoles(node.elseBranch) : [])];
        case "match": return ["value-match", ...expressionReferenceRoles(node.scrutineeText), ...node.arms.flatMap(arm => [
          ...(arm.binder && ["namespace", "apply"].includes(arm.binder) ? ["new-keyword-collision"] : []),
          ...arrayRoles(arm.expression)
        ])];
        case "coalesce": return [...arrayRoles(node.left), ...arrayRoles(node.right)];
        default: {
          const unhandled: never = node;
          throw Error("Unclassified collection AST: " + JSON.stringify(unhandled));
        }
      }
    };
    return arrayRoles(collection);
  }
  const roles: string[] = [];
  const addName = (name: string) => roles.push(...qualifiedReferenceRole(name));
  // The audit needs syntactic occurrences, including geometry receivers and
  // unused local binders. The scalar dependency collector intentionally
  // omits some of these. Traverse the canonical AST exhaustively instead of
  // using a second tokenizer or assuming every reference is a scalar read.
  const visit = (node: ScalarExpressionAst): void => {
    switch (node.kind) {
      case "reference": addName(node.name); return;
      case "geometryProperty":
        addName(node.elementName);
        if (node.authoredCollectionMember) addName(node.authoredCollectionMember.receiver.name);
        if (node.occurrenceIndex) visit(node.occurrenceIndex);
        return;
      case "collectionIndex":
        addName(node.name);
        if (node.authoredMember) addName(node.authoredMember.receiver.name);
        visit(node.index); return;
      case "referenceAccess":
        visit(node.receiver);
        for (const part of node.postfix) if (part.kind === "index") visit(part.index);
        return;
      case "recordFieldCollectionIndex": visit(node.receiver); visit(node.index); return;
      case "optionalMember": visit(node.receiver); return;
      case "unary": visit(node.operand); return;
      case "binary": visit(node.left); visit(node.right); return;
      case "pointOffset": visit(node.from); visit(node.dx); visit(node.dy); return;
      case "group": visit(node.expression); return;
      case "valueIf":
        roles.push("value-if");
        visit(node.condition); visit(node.thenBranch);
        if (node.elseBranch) visit(node.elseBranch);
        return;
      case "valueMatch":
        roles.push("value-match");
        visit(node.scrutinee);
        for (const arm of node.arms) {
          if (arm.binder && ["namespace", "apply"].includes(arm.binder)) roles.push("new-keyword-collision");
          visit(arm.expression);
        }
        return;
      case "call": for (const argument of node.args) visit(argument.expression); return;
      case "numberLiteral": case "stringLiteral": case "booleanLiteral": case "noneLiteral":
      case "unresolvedChoiceLiteral": return;
      default: {
        const unhandled: never = node;
        throw Error("Unclassified expression AST: " + JSON.stringify(unhandled));
      }
    }
  };
  visit(parsed.ast);
  return roles;
};

const typeReferenceRoles = (type: DslValueType | null | undefined): string[] => {
  if (!type) return [];
  if (type.kind === "array") return typeReferenceRoles(type.elementType);
  if (type.kind === "optional") return typeReferenceRoles(type.valueType);
  return type.kind === "record" ? qualifiedReferenceRole(type.name) : [];
};

/** Only use canonical parser fields, not the mere presence of keywords in
 * text. Expression interiors and dynamically generated snippets which cannot
 * be reconstructed remain search candidates, not inferred syntax. */
export const statementRoles = (statement: DslStatement): ParsedRole[] => {
  const roles = new Set<ParsedRole>();
  const add = (items: readonly string[]) => items.forEach(item => roles.add(item));
  if (statement.kind === "group") roles.add(statement.name ? "named-group" : "unnamed-group");
  if (statement.name === "namespace" || statement.name === "apply") roles.add("new-keyword-collision");
  if (statement.kind === "element") {
    if (statement.type === "forGroup") {
      roles.add("for");
      // The canonical iteration slot is the parser's variable attribute,
      // not the unnamed container's statement.name.
      if (statement.attrs.some(attr => attr.key === "variable" && ["namespace", "apply"].includes(attr.value))) {
        roles.add("new-keyword-collision");
      }
    }
    if (statement.forCarries?.some(carry => ["namespace", "apply"].includes(carry.name))) roles.add("new-keyword-collision");
    if (statement.type === "conditionalGroup") roles.add("if");
    if (statement.construction === "mirrorCopy") roles.add("mirror-copy");
  }
  if (statement.kind === "extract" || statement.kind === "transformation") roles.add("generated-or-transformation");
  if (statement.kind === "import" || statement.kind === "fileReExport") roles.add("import-export");
  if (statement.kind === "fileReExport") {
    if (["namespace", "apply"].includes(statement.exportedName)) roles.add("new-keyword-collision");
    add(qualifiedReferenceRole(statement.targetReference));
  }
  if (statement.kind === "transformation" && statement.stageName && ["namespace", "apply"].includes(statement.stageName)) roles.add("new-keyword-collision");
  if (statement.kind === "moduleDefinition" || statement.kind === "moduleInstance" || statement.kind === "moduleExportBlock") {
    roles.add("module-boundary");
  }
  if (statement.kind === "moduleDefinition") {
    if (statement.parameters.some(parameter => ["namespace", "apply"].includes(parameter.name))) roles.add("new-keyword-collision");
    for (const parameter of statement.parameters) {
      add(typeReferenceRoles(parameter.valueType));
      if (parameter.defaultValue !== null) add(expressionReferenceRoles(parameter.defaultValue));
    }
  }
  if (statement.kind === "recordDefinition") {
    if (statement.fields.some(field => ["namespace", "apply"].includes(field.name)) ||
        statement.computedFields?.some(field => ["namespace", "apply"].includes(field.name))) roles.add("new-keyword-collision");
    for (const field of statement.fields) {
      add(typeReferenceRoles(field.type));
      if (field.defaultInitializer) add(expressionReferenceRoles(field.defaultInitializer.text));
    }
    for (const field of statement.computedFields ?? []) add(expressionReferenceRoles(field.initializer));
  }
  if (statement.kind === "moduleExportBlock") {
    for (const entry of statement.entries) {
      if (["namespace", "apply"].includes(entry.name)) roles.add("new-keyword-collision");
      if (entry.targetSegments.length > 1) roles.add("qualified-export");
      if (entry.moduleBodyPath) roles.add("module-qualified-reference");
    }
  }
  if (statement.kind === "moduleInstance") {
    add(qualifiedReferenceRole(statement.moduleName));
    for (const argument of statement.arguments) add(expressionReferenceRoles(argument.value));
    for (const option of statement.options) {
      if (option.name === "enabled" || option.name === "visible") roles.add(option.name);
      add(expressionReferenceRoles(option.value));
    }
  }
  if (statement.kind === "layerDeclaration" || statement.layerReference) roles.add("layer");
  if (statement.layerReference) add(qualifiedReferenceRole(statement.layerReference));
  if (statement.kind === "layerDeclaration" && statement.configuration?.kind === "public") add(qualifiedReferenceRole(statement.configuration.reference));
  for (const modifier of statement.modifierNames ?? []) add(qualifiedReferenceRole(modifier));
  if (statement.kind === "modifierDefinition" || statement.modifierNames?.length) roles.add("style");
  if (statement.kind === "layout" || statement.kind === "place" || statement.kind === "print" || statement.kind === "svg") {
    roles.add(statement.kind);
  }
  if (statement.kind === "place") add(qualifiedReferenceRole(statement.group));
  for (const attr of statement.attrs) {
    if (attr.key === "enabled" || attr.key === "visible") {
      roles.add(statement.kind === "layerDeclaration" && attr.key === "visible" ? "layer-visibility" : attr.key);
    }
    if (attr.key === "baseLines") roles.add("base-lines");
    if (attr.key === "origin" && statement.kind === "place") roles.add("placement-origin");
    add(expressionReferenceRoles(attr.value));
  }
  if (statement.kind === "typedDeclaration" || statement.kind === "recordComputedField") add(expressionReferenceRoles(statement.initializer));
  if (statement.kind === "typedDeclaration") add(typeReferenceRoles(statement.valueType));
  if (statement.kind === "next") add(expressionReferenceRoles(statement.expression));
  if (statement.kind === "element") {
    if (statement.forSource) add(expressionReferenceRoles(statement.forSource));
    for (const carry of statement.forCarries ?? []) { add(typeReferenceRoles(carry.valueType)); add(expressionReferenceRoles(carry.initializer)); }
  }
  if (statement.kind === "extract") for (const part of statement.parts) {
    if (["namespace", "apply"].includes(part.name)) roles.add("new-keyword-collision");
    if (part.kind === "source") add(expressionReferenceRoles(part.source));
    else {
      add(expressionReferenceRoles(part.left));
      add(expressionReferenceRoles(part.right));
    }
  }
  if (statement.kind === "modifierDefinition") for (const property of statement.properties) {
    add(expressionReferenceRoles(property.value));
    if (property.key === "visible") roles.add("style-visibility");
  }
  if (statement.kind === "transformation") {
    for (const target of statement.targets) add(qualifiedReferenceRole(target.source));
  }
  return [...roles].sort();
};

/** Migration triage, not an automatic converter or a promise of semantic
 * equivalence. A declaration-only rewrite still requires whole-graph proof. */
export const migrationReviewForRoles = (roles: readonly string[]) => {
  const decisions = [];
  if (roles.includes("absolute-reference")) decisions.push("old-vs-new-root-binding");
  if (roles.includes("new-keyword-collision")) decisions.push("reserved-name");
  if (roles.includes("unnamed-group")) decisions.push("anonymous-scope");
  if (roles.some(role => role === "enabled" || role === "visible" || role === "style-visibility")) decisions.push("removed-gate");
  if (roles.some(role => role === "for" || role === "if" || role === "value-for" || role === "value-if" || role === "value-match" || role === "generated-or-transformation")) decisions.push("occurrence-census");
  if (roles.includes("base-lines")) decisions.push("ordered-line-selection");
  if (roles.includes("layer") || roles.includes("style") || roles.includes("layer-visibility")) decisions.push("attribute-precedence");
  if (roles.includes("place") || roles.includes("placement-origin")) decisions.push("independent-placement-origin");
  if (roles.includes("module-boundary") || roles.includes("import-export") || roles.includes("qualified-export") ||
      roles.includes("module-qualified-reference")) decisions.push("definition-root-and-public-boundary");
  return decisions.length ? { classification: "requires-proof", decisions } :
    { classification: "structural-candidate", decisions: ["compare-canonical-binding-and-occurrences"] };
};

export type ExtractedSource = { location: string; source: string; kind: "document" | "literal" | "join" | "fence" | "json" | "rust-raw" };
const documentHeader = /^\s*nui\s+\d+\b/;
const candidateSource = (source: string, location: string, kind: ExtractedSource["kind"]): ExtractedSource[] =>
  documentHeader.test(source) ? [{ source: source.replace(/\r\n?/g, "\n"), location, kind }] : [];

const staticString = (node: ts.Node): string | undefined => {
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) {
    const left = staticString(node.left); const right = staticString(node.right);
    return left === undefined || right === undefined ? undefined : left + right;
  }
  if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
      node.expression.name.text === "join" && ts.isArrayLiteralExpression(node.expression.expression)) {
    const delimiter = node.arguments.length === 0 ? "," : staticString(node.arguments[0]!);
    const members = node.expression.expression.elements.map(staticString);
    if (delimiter !== undefined && members.every(member => member !== undefined)) return members.join(delimiter);
  }
  return undefined;
};

export const extractGroupAuditSources = (path: string, content: string): ExtractedSource[] => {
  if (path.endsWith(".nui")) return [{ location: path, source: content.replace(/\r\n?/g, "\n"), kind: "document" }];
  const sources: ExtractedSource[] = [];
  if (/\.[cm]?[jt]sx?$/.test(path)) {
    const file = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
    const visit = (node: ts.Node) => {
      const value = staticString(node);
      if (value !== undefined && documentHeader.test(value) && value.trim().split("\n").length > 1) {
        const line = file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
        const kind = ts.isCallExpression(node) ? "join" : "literal";
        sources.push(...candidateSource(value, path + ":" + line, kind));
        return;
      }
      ts.forEachChild(node, visit);
    };
    visit(file);
  } else if (/\.json$/.test(path)) {
    const visit = (value: unknown, location: string) => {
      if (typeof value === "string") sources.push(...candidateSource(value, location, "json"));
      else if (Array.isArray(value) && value.every(item => typeof item === "string") && documentHeader.test(value.join("\n"))) {
        sources.push(...candidateSource(value.join("\n"), location, "json"));
      } else if (value && typeof value === "object") {
        for (const [key, child] of Object.entries(value)) visit(child, location + "/" + key.replace(/~/g, "~0").replace(/\//g, "~1"));
      }
    };
    visit(JSON.parse(content), path + "#");
  } else if (/\.(?:md|txt)$/.test(path)) {
    for (const match of content.matchAll(/^\s*```(nui|nui1)?[^\S\n]*\n([\s\S]*?)^\s*```/gm)) {
      const location = path + ":" + (content.slice(0, match.index).split("\n").length + 1);
      // Explicit nui fences can be partial DSL examples without a version.
      if (match[1] || documentHeader.test(match[2]!)) sources.push({ source: match[2]!, location, kind: "fence" });
    }
  } else if (/\.rs$/.test(path)) {
    for (const match of content.matchAll(/\br(#*)"([\s\S]*?)"\1/g)) {
      const location = path + ":" + content.slice(0, match.index).split("\n").length;
      sources.push(...candidateSource(match[2]!, location, "rust-raw"));
    }
  }
  return sources;
};

export const parsedGroupResponsibilities = (input: ExtractedSource) => {
  const parsed = parseDsl(input.source);
  return {
    location: input.location, sourceKind: input.kind,
    parseStatus: parsed.diagnostics.some(diagnostic => diagnostic.severity === "error") ? "partial" : "parsed",
    diagnostics: parsed.diagnostics.map(({ line, code, severity }) => ({ line, code, severity })),
    statements: parsed.statements.flatMap((statement, index) => {
      const roles = statementRoles(statement);
      return roles.length ? [{ index, line: statement.line, kind: statement.kind, name: statement.name,
        range: { from: statement.documentRange.from, to: statement.documentRange.to },
        enclosing: statement.enclosing,
        ...(statement.kind === "element" ? { type: statement.type, construction: statement.construction } : {}),
        roles, migration: migrationReviewForRoles(roles) }] : [];
    }),
    // Lexical occurrences in canonical comment-free view. These still are
    // candidates when inside string literals or incomplete expressions.
    lexicalCandidates: scanDslSource(input.source).lines.flatMap((line, index) => {
      const roles = candidateRoles(line.code).filter(role => role === "naming" || role === "fixedDepthCandidate");
      return roles.length ? [{ line: index + 1, roles }] : [];
    })
  };
};

export type FixedGroupDepthGuard = { path: string; expression: string };
const explicitGroupDepthOperand = /\bgroupDepth\b|\b(?:groups|groupPath|groupScopes|ancestorGroupIds|groupAncestors)\.length\b|\.filter\([^)]*["']group["'][^)]*\)\.length/i;
const directGroupAncestorOperand = /^(?:parent\.parentGroupId|group\.enclosing)$/;
const groupWord = /\bgroup\b/i;
const genericDepthWord = /\bdepth\b/i;
// Every accepted AST match must contain one of these exact source-text
// fragments (getText reads the original script). This is a negative proof,
// not a replacement parser: ambiguous candidates still enter the same AST
// traversal, and comments/strings can only cause extra parsing, not a guard.
const couldContainGroupDepthGuard = (content: string): boolean =>
  explicitGroupDepthOperand.test(content) ||
  /(?:parent\.parentGroupId|group\.enclosing)/.test(content) ||
  (genericDepthWord.test(content) && groupWord.test(content));
/** Deliberately narrow guard: exact Group-depth comparisons in TS production
 * code. Ambiguous path/physical-segment counts remain in the broad search
 * ledger; a one-segment physical range check is not a hierarchy limit. */
export const fixedGroupDepthGuards = (path: string, content: string): FixedGroupDepthGuard[] => {
  if (!/\.[cm]?tsx?$/.test(path) || /\.(?:test|spec)\./.test(path) ||
      !/^(?:packages\/nui-language\/src|src|vscode-extension\/src)\//.test(path) ||
      !couldContainGroupDepthGuard(content)) return [];
  const file = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const guards: FixedGroupDepthGuard[] = [];
  const comparisons = new Set([ts.SyntaxKind.EqualsEqualsToken, ts.SyntaxKind.EqualsEqualsEqualsToken,
    ts.SyntaxKind.ExclamationEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken, ts.SyntaxKind.LessThanToken,
    ts.SyntaxKind.LessThanEqualsToken, ts.SyntaxKind.GreaterThanToken, ts.SyntaxKind.GreaterThanEqualsToken]);
  const visit = (node: ts.Node) => {
    if (ts.isBinaryExpression(node) && comparisons.has(node.operatorToken.kind)) {
      const positiveInteger = /^\d+$/;
      // getText on both sides of every comparison is expensive in bulk
      // compiler files. A bare integer literal is a necessary token kind.
      const numeric = (operand: ts.Expression) =>
        ts.isNumericLiteral(operand) && positiveInteger.test(operand.getText(file));
      const operand = numeric(node.right) ? node.left.getText(file)
        : numeric(node.left) ? node.right.getText(file) : null;
      const explicitGroupDepth = operand && explicitGroupDepthOperand.test(operand);
      const genericDepth = operand && /^(?:\+\+)?depth$/i.test(operand) &&
        groupWord.test(node.parent.getText(file));
      if (explicitGroupDepth || genericDepth) guards.push({ path, expression: node.getText(file).replace(/\s+/g, " ").trim() });
    }
    if (ts.isPropertyAccessExpression(node) &&
        (node.name.text === "parentGroupId" || node.name.text === "enclosing") &&
        directGroupAncestorOperand.test(node.getText(file))) {
      // A direct Boolean test of the next ancestor is a one-hop admission
      // candidate, unlike reading that edge to continue iterative traversal.
      const parent = node.parent;
      const directTest = ts.isPrefixUnaryExpression(parent) && parent.operator === ts.SyntaxKind.ExclamationToken ||
        ts.isBinaryExpression(parent) &&
          (parent.operatorToken.kind === ts.SyntaxKind.AmpersandAmpersandToken ||
           parent.operatorToken.kind === ts.SyntaxKind.BarBarToken) ||
        ts.isIfStatement(parent) && parent.expression === node;
      if (directTest) guards.push({ path, expression: node.getText(file) });
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return guards;
};

export const unclassifiedGroupDepthGuards = (
  actual: readonly FixedGroupDepthGuard[], reviewed: readonly FixedGroupDepthGuard[]
) => {
  const key = (guard: FixedGroupDepthGuard) => JSON.stringify([guard.path, guard.expression]);
  const counts = new Map<string, number>();
  for (const guard of reviewed) counts.set(key(guard), (counts.get(key(guard)) ?? 0) + 1);
  return actual.filter(guard => {
    const count = counts.get(key(guard)) ?? 0;
    if (count <= 0) return true;
    counts.set(key(guard), count - 1);
    return false;
  });
};

export type NativeRegistrationSite = { path: string; method: string; argument: string };
/** Enumerate actual native registration sites, including hidden commands,
 * provider aliases and dynamically expanded command registrations. The
 * manifest alone does not describe these. Arguments are source expressions,
 * not guessed command IDs. */
export const nativeRegistrationSites = (path: string, content: string): NativeRegistrationSite[] => {
  if (!path.startsWith("vscode-extension/src/") || !/\.tsx?$/.test(path) ||
      /\.(?:test|spec)\./.test(path) || path.endsWith("/extensionTestFixture.ts")) return [];
  const file = ts.createSourceFile(path, content, ts.ScriptTarget.Latest, true);
  const sites: NativeRegistrationSite[] = [];
  const visit = (node: ts.Node) => {
    if (ts.isPropertyAccessExpression(node)) {
      const method = node.name.text;
      if (/^register(?:Command|[A-Za-z]+Provider)$/.test(method) &&
          /(?:^|\.)(?:commands|languages|workspace)$/.test(node.expression.getText(file))) {
        const parent = node.parent;
        const arg = ts.isCallExpression(parent) && parent.expression === node
          ? parent.arguments[0]?.getText(file) ?? "<no-argument>" : "<access-alias>";
        sites.push({ path, method, argument: arg.replace(/\s+/g, " ").trim() });
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return sites;
};

export const groupAuditFilePaths = (root: string) => execFileSync("git", ["ls-files", "-z"], { cwd: root, maxBuffer: 8 * 1024 * 1024 })
  .toString("utf8").split("\0").filter(Boolean).sort();

/** Full semantic analysis for actual tracked .nui documents. The graph loader
 * admits only tracked saved sources. Embedded fragments have no invented
 * caller directory or semantic import context and remain parser evidence. */
export const semanticGroupDocument = async (
  root: string, path: string, source: string, tracked: ReadonlySet<string>
) => {
  const graph = await buildMultiDocumentImportGraph({
    root: { kind: "root-current", documentId: documentIdFromHost(path),
      sourceRevision: 1, normalizedSource: source.replace(/\r\n?/g, "\n") },
    stagedAuthoredEndpoint: true,
    declarationContributors: [moduleDeclarationContributor],
    loader: { async loadSavedDependency(importer, target) {
      const own = relative(root, resolve(root, dirname(importer), target));
      if (isAbsolute(own) || !tracked.has(own) || !own.endsWith(".nui")) return { status: "failed", reason: "missing" };
      const normalizedSource = readFileSync(resolve(root, own), "utf8").replace(/\r\n?/g, "\n");
      return { status: "loaded", snapshot: { kind: "dependency-saved", documentId: documentIdFromHost(own),
        savedSourceFingerprint: savedSourceFingerprintFromHost(createHash("sha256").update(normalizedSource).digest("hex")), normalizedSource } };
    } }
  });
  const artifact = graph.nodes.get(graph.rootDocumentId)!.artifact;
  const context = createModuleRuntimeContext(graph, analyzeMultiDocumentModuleSemantics(graph));
  const compiled = compileDslDocument(graph.rootSource.normalizedSource, {
    preparsed: artifact.parsed, assignedStatementIds: artifact.statementIdByStatementIndex,
    sourceRevision: 1, moduleRuntimeContext: context, stagedRootScalarReferenceRoles: true
  });
  const occurrences = createDslSemanticOccurrenceIndex(compiled);
  return {
    kind: "semantic-document", path, graphValid: graph.valid,
    graphDiagnostics: graph.diagnostics.map(diagnostic => ({ code: diagnostic.code })),
    diagnostics: compiled.diagnostics.map(diagnostic => ({ line: diagnostic.line, code: diagnostic.code, severity: diagnostic.severity })),
    executable: compiled.document !== null, documents: [...graph.nodes.keys()],
    // These IDs are the graph's own current-run opaque IDs. Cross-run
    // equivalence is compared by document, range, kind and occurrence links.
    declarations: compiled.sourceLexicalNamespace?.allDeclarations.map(declaration => ({
      name: declaration.name, kind: declaration.kind, id: declaration.statementId, index: declaration.statementIndex,
      scopeId: declaration.scopeId, range: declaration.statement.namePhysicalSpan?.segments
    })) ?? [],
    occurrences: occurrences.occurrences.map(occurrence => ({
      from: occurrence.from, to: occurrence.to, role: occurrence.kind, identityKind: occurrence.identity.kind,
      identity: dslSemanticIdentityKey(occurrence.identity),
      declarations: occurrences.declarationsByIdentity.get(dslSemanticIdentityKey(occurrence.identity)) ?? []
    })),
    runtime: compiled.document?.elements.map(element => ({
      id: element.id, type: element.type, parentId: element.parentGroupId,
      origin: compiled.moduleMaterialization?.originByRuntimeElementId.get(element.id)
    })) ?? []
  };
};

export const auditGroupRepository = async (root: string, emit: (row: unknown) => void) => {
  const tracked = new Set(groupAuditFilePaths(root));
  const manifest = JSON.parse(readFileSync(resolve(root, "vscode-extension/package.json"), "utf8")) as {
    contributes: { commands: { command: string; enablement?: string }[]; menus?: { commandPalette?: { command: string; when?: string }[] } }
  };
  for (const command of manifest.contributes.commands) emit({ kind: "registered-command", ...command,
    palette: manifest.contributes.menus?.commandPalette?.filter(entry => entry.command === command.command) ?? [],
    families: groupOperationFamily(command.command) });
  for (const path of tracked) {
    const uncompressed = path.endsWith(".gz") ? path.slice(0, -3) : path;
    if (!/\.(?:nui|[cm]?[jt]sx?|rs|json|md|txt|py|sh|ya?ml|toml|log|jsonl|ndjson|tsv)$/.test(uncompressed)) {
      emit({ kind: "excluded", path, reason: "non-source-or-unsupported-format" });
      continue;
    }
    if (/\.log$/.test(uncompressed)) {
      emit({ kind: "excluded", path, reason: "historical-test-log-not-source" });
      continue;
    }
    const bytes = readFileSync(resolve(root, path));
    const content = (path.endsWith(".gz") ? gunzipSync(bytes) : bytes).toString("utf8");
    // Do not treat historical log matches as live implementation evidence.
    const searchCandidates = content.split("\n").flatMap((line, index) => {
      const roles = candidateRoles(line);
      return roles.length ? [{ line: index + 1, roles }] : [];
    });
    emit({ kind: "search", path, hits: searchCandidates });
    for (const guard of fixedGroupDepthGuards(path, content)) emit({ kind: "fixed-group-depth", ...guard });
    for (const site of nativeRegistrationSites(path, content)) emit({ kind: "native-registration", ...site,
      families: reviewedNativeRegistrationSites.filter(reviewed =>
        reviewed.path === site.path && reviewed.method === site.method && reviewed.argument === site.argument)
        .map(reviewed => reviewed.family) });
    try {
      for (const source of extractGroupAuditSources(uncompressed, content)) {
        emit({ kind: "parsed", path, ...parsedGroupResponsibilities(source) });
      }
      if (path.endsWith(".nui")) emit(await semanticGroupDocument(root, path, content, tracked));
    } catch (error) {
      emit({ kind: "unclassified", path, reason: String(error) });
    }
  }
};

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  await auditGroupRepository(process.cwd(), row => process.stdout.write(JSON.stringify(row) + "\n"));
}
