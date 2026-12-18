import { existsSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import * as ts from "typescript";
import { describe, expect, it, vi } from "vitest";

const repositoryRoot = path.resolve(".");
const rootSourceRoot = path.join(repositoryRoot, "src");

const consumerSourceRoots = [
  rootSourceRoot,
  path.join(repositoryRoot, "test"),
  path.join(repositoryRoot, "vscode-extension", "src"),
  path.join(repositoryRoot, "mcp-server", "src"),
  path.join(repositoryRoot, "mcp-server", "test"),
  path.join(repositoryRoot, "scripts")
].filter((root) => existsSync(root));

const sourceFilesUnder = (root: string): string[] => {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const file = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(file);
      else if (/\.(?:m|c)?tsx?$/.test(entry.name)) files.push(file);
    }
  };
  visit(root);
  return files.sort();
};

const sourceFiles = consumerSourceRoots.flatMap(sourceFilesUnder).sort();

const moduleSpecifiersIn = (sourceText: string, fileName: string): string[] => {
  const sourceFile = ts.createSourceFile(
    fileName,
    sourceText,
    ts.ScriptTarget.Latest,
    true,
    fileName.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const specifiers: string[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      if (node.moduleSpecifier && ts.isStringLiteral(node.moduleSpecifier)) {
        specifiers.push(node.moduleSpecifier.text);
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const [argument] = node.arguments;
      if (argument && ts.isStringLiteral(argument)) specifiers.push(argument.text);
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument) && ts.isStringLiteral(node.argument.literal)) {
      specifiers.push(node.argument.literal.text);
    }
    ts.forEachChild(node, visit);
  };
  visit(sourceFile);
  return specifiers;
};

const resolvedModulePath = (importingFile: string, specifier: string): string | undefined => {
  if (!specifier.startsWith(".")) return undefined;
  const base = path.resolve(path.dirname(importingFile), specifier);
  const candidates = [
    base,
    `${base}.ts`,
    `${base}.tsx`,
    `${base}.mts`,
    `${base}.cts`,
    path.join(base, "index.ts"),
    path.join(base, "index.tsx"),
    path.join(base, "index.mts"),
    path.join(base, "index.cts")
  ];
  return candidates.find((candidate) => existsSync(candidate) && statSync(candidate).isFile());
};

const isWithin = (file: string, directory: string): boolean => {
  const relative = path.relative(directory, file);
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
};

const isForwardingOnlyLanguageCoreShim = (file: string, sourceRoot = rootSourceRoot): boolean => {
  if (!isWithin(file, sourceRoot)) return false;
  const sourceFile = ts.createSourceFile(
    file,
    readFileSync(file, "utf8"),
    ts.ScriptTarget.Latest,
    true,
    file.endsWith(".tsx") ? ts.ScriptKind.TSX : ts.ScriptKind.TS
  );
  const statements = [...sourceFile.statements];
  return statements.length > 0 && statements.every((statement) =>
    ts.isExportDeclaration(statement) &&
    statement.moduleSpecifier !== undefined &&
    ts.isStringLiteral(statement.moduleSpecifier) &&
    statement.moduleSpecifier.text.includes("packages/nui-language/src/")
  );
};

const boundaryViolationFor = (
  importingFile: string,
  specifier: string,
  isForwardingShim: (file: string) => boolean = isForwardingOnlyLanguageCoreShim
): string | undefined => {
  if (
    specifier.includes("packages/nui-language/src/") ||
    specifier.startsWith("@nuinuicad/nui-language/src/")
  ) {
    return `direct Language Core package-internal import: ${specifier}`;
  }
  const resolved = resolvedModulePath(importingFile, specifier);
  if (resolved && isForwardingShim(resolved)) {
    return `forwarding-only Language Core shim: ${specifier} -> ${path.relative(repositoryRoot, resolved)}`;
  }
  return undefined;
};

const violationsIn = (
  files: readonly string[],
  sourceRoot = rootSourceRoot,
  classifyShim = isForwardingOnlyLanguageCoreShim
): string[] => {
  // These source files are stable within one scan, but not across scans.
  const shimByPath = new Map<string, boolean>();
  const isForwardingShim = (file: string): boolean => {
    if (!isWithin(file, sourceRoot)) return false;
    const cached = shimByPath.get(file);
    if (cached !== undefined) return cached;
    const result = classifyShim(file, sourceRoot);
    shimByPath.set(file, result);
    return result;
  };

  return files.flatMap((file) =>
    moduleSpecifiersIn(readFileSync(file, "utf8"), file).flatMap((specifier) => {
      const violation = boundaryViolationFor(file, specifier, isForwardingShim);
      return violation ? [`${path.relative(repositoryRoot, file)}: ${violation}`] : [];
    })
  );
};

describe("Language Core host import boundary", () => {
  it("does not let checked-in repository consumers reach package internals or forwarding shims", () => {
    expect(violationsIn(sourceFiles)).toEqual([]);
  }, 30000);

  it("has no forwarding-only Language Core root shim remaining", () => {
    expect(sourceFilesUnder(rootSourceRoot).filter((file) => isForwardingOnlyLanguageCoreShim(file))).toEqual([]);
  });

  it("classifies each resolved root file once per scan without hiding changed files on rescan", () => {
    const fixture = mkdtempSync(path.join(tmpdir(), "nui-import-boundary-"));
    try {
      const sourceRoot = path.join(fixture, "src");
      mkdirSync(sourceRoot);
      const forwarded = path.join(sourceRoot, "forwarded.ts");
      const runtime = path.join(sourceRoot, "runtime.ts");
      const first = path.join(fixture, "first.ts");
      const second = path.join(fixture, "second.ts");
      const internal = "@nuinuicad/nui-language/src/dsl/dslDocument";
      writeFileSync(forwarded, 'export * from "../packages/nui-language/src/dsl/dslDocument";');
      writeFileSync(runtime, "export const current = true;");
      writeFileSync(first, `import "./src/forwarded";
import "./src/runtime";
import "${internal}";`);
      writeFileSync(second, `void import("./src/forwarded.ts");
void import("./src/runtime");`);

      const classify = vi.fn(isForwardingOnlyLanguageCoreShim);
      const relative = (file: string): string => path.relative(repositoryRoot, file);
      const direct = `${relative(first)}: direct Language Core package-internal import: ${internal}`;
      expect(violationsIn([first, second], sourceRoot, classify)).toEqual([
        `${relative(first)}: forwarding-only Language Core shim: ./src/forwarded -> ${relative(forwarded)}`,
        direct,
        `${relative(second)}: forwarding-only Language Core shim: ./src/forwarded.ts -> ${relative(forwarded)}`
      ]);
      expect(classify.mock.calls).toEqual([[forwarded, sourceRoot], [runtime, sourceRoot]]);

      writeFileSync(forwarded, "export const current = true;");
      classify.mockClear();
      expect(violationsIn([first, second], sourceRoot, classify)).toEqual([direct]);
      expect(classify.mock.calls).toEqual([[forwarded, sourceRoot], [runtime, sourceRoot]]);
    } finally {
      rmSync(fixture, { recursive: true, force: true });
    }
  });

  it("rejects direct package-internal reach-through", () => {
    const hostFile = path.join(repositoryRoot, "vscode-extension", "src", "fixture.ts");
    expect(boundaryViolationFor(hostFile, "../../packages/nui-language/src/dsl/dslDocument")).toContain(
      "package-internal"
    );
  });

  it("does not resolve a relative fallback through a removed forwarding-only root shim", () => {
    const hostFile = path.join(repositoryRoot, "vscode-extension", "src", "fixture.ts");
    expect(boundaryViolationFor(hostFile, "../../src/dsl/dslDocument")).toBeUndefined();
  });

  it("allows genuine root runtime implementations", () => {
    const hostFile = path.join(repositoryRoot, "mcp-server", "src", "fixture.ts");
    expect(boundaryViolationFor(hostFile, "../../src/geometry/evaluationPayload")).toBeUndefined();
  });

  it("allows supported Language Core package entries", () => {
    const hostFile = path.join(repositoryRoot, "mcp-server", "src", "fixture.ts");
    expect(boundaryViolationFor(hostFile, "@nuinuicad/nui-language")).toBeUndefined();
    expect(boundaryViolationFor(hostFile, "@nuinuicad/nui-language/document")).toBeUndefined();
    expect(boundaryViolationFor(hostFile, "@nuinuicad/nui-language/workspace")).toBeUndefined();
  });
});
