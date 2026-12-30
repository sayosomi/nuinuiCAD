import type { DslCompletionCandidate, DslCompletionQueryResult } from "./dslCompletionQuery";
import type { CompiledDslDocument } from "./dslDocument";
import { scanCallArgs, scanDslNesting } from "./dslArgScanner";
import { forwardRootPrefix, isPanelGroup, sewingArguments, sewingKeywords, type SewingOperation } from "./dslSewingSyntax";
import type { DslStatement } from "./dslTypes";
import { isDslGeometryValueType } from "./dslValueTypes";
import { moduleGeometryInterfaceTypeOfElement } from "./moduleGeometryInterfaces";
import { isAuthoredDslIdentifierChar } from "./dslTokens";
import { bindSewingSource, sewingCallee, sewingPublishedGeometry } from "./sewingBindings";
import { acceptsAssemblyTarget, panelForPiece, sewingDocument, sewingLookupIndex, sewingMemberGroup, sewingRole } from "./sewingLanguage";
import {
  sourceNamedScopePath,
  resolveSourceGeneratedPart,
  resolveSourceLexicalDeclaration,
  resolveSourceLexicalPath,
  resolveSourceOutputLayerPath
} from "./sourceLexicalNamespaceIndex";
import { parseDslReferenceToken } from "./dslReferenceTokens";

const choices = new Map<string, string[]>([
  ["fill", ["afterSewing", "beforeInsert", "beforeAttach"]],
  ["sew.ease", ["none", "stretchShorter", "aIntoB", "bIntoA"]],
  ["dart.ease", ["none", "stretchShorter", "leftIntoRight", "rightIntoLeft"]],
  ["insert.ease", ["none", "stretchShorter"]],
  ["halfFold", ["start", "end"]],
  ["slitStart", ["boundary"]],
  ["facing", ["front", "back"]],
  ["join", ["surfacePoint"]],
  ["side", ["outside", "inside"]],
  ["direction", ["up", "down", "left", "right"]],
  ["bendProfile", ["circular"]],
  ["width", ["rootLength"]]
]);

function panelGeometryType(row: DslStatement) {
  if (row.kind === "typedDeclaration" && isDslGeometryValueType(row.valueType)) return row.valueType.kind;
  return moduleGeometryInterfaceTypeOfElement(row);
}

function surrounding(compiled: CompiledDslDocument, position: number) {
  const rows = compiled.statements;
  const index = rows.findIndex((s) => s.documentRange.from <= position && position <= s.documentRange.to);
  let previous = rows.length - 1;
  while (previous >= 0 && rows[previous].documentRange.to >= position) previous--;
  const prior = rows[previous];
  const parent =
    index >= 0
      ? rows[index].enclosing?.statementIndex
      : prior?.opensBlock
        ? previous
        : prior?.kind === "blockEnd" && prior.enclosing
          ? rows[prior.enclosing.statementIndex].enclosing?.statementIndex
          : prior?.enclosing?.statementIndex;
  const container = parent === undefined ? undefined : rows[parent];
  return { index, parent, container };
}

export function sewingStatementOptions(
  options: readonly string[],
  compiled: CompiledDslDocument | undefined,
  position: number
) {
  if (!compiled || !options.includes("assembly")) return options;
  const { container } = surrounding(compiled, position);
  return options.filter((key) => {
    if (container?.kind === "sewing")
      return (
        Object.hasOwn(sewingKeywords, key) &&
        !["fabric", "panel", "assembly"].includes(key) &&
        (key !== "bothSides" || container.operation === "assembly")
      );
    if (!Object.hasOwn(sewingKeywords, key)) return true;
    return container
      ? container.kind === "moduleDefinition" && key === "panel"
      : ["fabric", "panel", "assembly"].includes(key);
  });
}

/** Complete the current field even if its list or call has no closing
 * delimiter yet. All lookups use the current compiler's lexical scope. */
export function sewingCompletion(
  compiled: CompiledDslDocument,
  text: string,
  offset: number,
  position: number,
  pick?: "value" | "allLayers"
): DslCompletionQueryResult | undefined {
  const map = compiled.spans.sourceMap;
  const head = /^(?:export\s+)?([a-zA-Z]+)\s+/u.exec(text);
  if (!head || !Object.hasOwn(sewingKeywords, head[1])) return;
  const operation = head[1] as SewingOperation;
  if (operation === "bothSides") return;
  const free = operation === "free";
  const open = text.indexOf(free ? "[" : "(", head[0].length);
  if (open < 0 || offset <= open) return;
  const nesting = scanDslNesting(text, { start: open + 1, end: offset });
  if (nesting.unmatchedClosers.length) return;
  const start = (nesting.topLevelCommas.at(-1) ?? open) + 1;
  const current = text.slice(start, offset);
  const key = free ? "sections" : /^\s*([^\s:,]+)\s*:(?!:)/u.exec(current)?.[1];
  const isLetter = (char: string) => !!char && char !== "." && char !== "@" && isAuthoredDslIdentifierChar(char);
  let from = offset,
    to = offset;
  while (from > start && isLetter(text[from - 1])) from--;
  while (to < text.length && isLetter(text[to])) to++;
  const prefix = text.slice(from, offset);
  const range = { from: position - (offset - from), to: position + (to - offset) };
  if (map.source.slice(range.from, range.to) !== text.slice(from, to)) return;
  const candidates = new Map<string, DslCompletionCandidate>();
  const add = (
    label: string,
    detail: string,
    kind: DslCompletionCandidate["kind"] = "binding",
    sourceText?: string
  ) => {
    if (label.replace(/^@/, "").startsWith(prefix))
      candidates.set(label, { label, detail, kind, ...(sourceText !== undefined ? { sourceText } : {}) });
  };
  let saved = false;
  const result = (): DslCompletionQueryResult => ({
    category: "keyword",
    context: { kind: "keyword", ...range, options: [...candidates.keys()] },
    replacementRange: range,
    candidates: [...candidates.values()],
    ...(saved ? { requireCurrentSavedGraph: true } : {})
  });
  const usedKeys = () => {
    const close = scanDslNesting(text).matchedDelimiters.find((m) => m.open.index === open)?.close.index ?? text.length;
    const args = scanCallArgs(text, { start: open + 1, end: close }).args;
    return new Set(args.filter((a) => a.keySpan?.start !== from).map((a) => a.key));
  };
  if (!key) {
    if (free || text.slice(start, from).trim()) return;
    const spec = sewingArguments[operation];
    const used = usedKeys();
    for (const name of [...spec.required, ...(spec.optional ?? [])]) {
      if (
        used.has(name) ||
        (operation === "dart" &&
          (name === "diamond" ? used.has("left") || used.has("right") || used.has("ease") : ["left", "right", "ease"].includes(name) && used.has("diamond"))) ||
        (operation === "insert" &&
          (name === "rangeMm"
            ? used.has("center") || used.has("width")
            : (name === "center" || name === "width") && used.has("rangeMm")))
      )
        continue;
      add(name, operation, "argumentName", /^\s*:/u.test(text.slice(to)) ? name : undefined);
    }
    return result();
  }
  if (!free) {
    const spec = sewingArguments[operation];
    if (!spec.required.includes(key) && !spec.optional?.includes(key)) return result();
  }
  const before = text.slice(start, from);
  const seamOnly = key === "root" && (before.includes("[") || forwardRootPrefix(before.slice(before.indexOf(":") + 1).trimStart()));
  const role = seamOnly ? "sew" : sewingRole(key);
  if (
    isPanelGroup(key) &&
    !/[^\s:,[]+\s*:(?!:)\s*[^,[]*$/u.test(before.slice(before.lastIndexOf("[") + 1))
  )
    return result();
  const literal = text[from - 1] === "@";
  for (const name of choices.get(key === "ease" ? operation + ".ease" : key) ?? []) {
    if (key !== "side" || operation === "texture" || name !== "inside") add("@" + name, key, "literal", "@" + name);
  }
  if (literal || role === "choice") return result();
  const ns = compiled.sourceLexicalNamespace;
  if (!ns) return result();
  const doc = sewingDocument(compiled);
  const { index, parent, container } = surrounding(compiled, position);
  const sibling = doc.statements.findIndex((s) => s.enclosing?.statementIndex === parent && s.kind !== "blockEnd");
  const site = index >= 0 ? index : sibling;
  if (site < 0) return result();
  const lookup = sewingLookupIndex(doc, site);
  const chain =
    /([^\s,[\]()]+(?:\.|::|#))$/u
      .exec(before)?.[1]
      ?.split(/(?<!:):(?!:)/u)
      .at(-1) ?? "";
  const repeated = (i: number) => {
    const owner = doc.statements[i].enclosing?.statementIndex;
    const parent = owner === undefined ? undefined : doc.statements[owner];
    return parent?.kind === "sewing" && parent.operation === "bothSides";
  };
  const hostKeys = role === "host" ? usedKeys() : undefined;
  const allowsSlit = !hostKeys?.has("center") && !hostKeys?.has("width");
  const inside = container?.kind === "sewing" && container.operation === "bothSides";
  if (chain.endsWith(".")) {
    const [receiver, side, ...extra] = chain.slice(0, -1).split(".");
    const found = resolveSourceLexicalPath(ns, lookup, parseDslReferenceToken(receiver));
    if (found.kind !== "resolved" || extra.length) return result();
    const declaration = found.declaration;
    if (declaration.statement.kind === "extract" && !side && ["point", "geometry"].includes(role)) {
      for (const { name } of declaration.statement.parts)
        if (resolveSourceGeneratedPart(ns, declaration, name).kind === "resolved") add(name, "geometry", "property");
      return result();
    }
    if (declaration.kind === "moduleInstance" && !side && ["panel", "point", "geometry"].includes(role)) {
      const callee = sewingCallee(doc, declaration.statementId);
      const def = callee?.definition;
      saved = callee?.foreign ?? false;
      if (role === "panel") {
        for (const entry of def?.sourceExportEntries ?? [])
          if (bindSewingSource(doc, site, chain + entry.name, "panel")) add(entry.name, "panel", "property");
      } else
        for (const entry of def?.exports ?? []) {
          if (
            entry.kind === "geometry" &&
            !entry.sourceSlot?.conditionalPoint &&
            (role === "point" || entry.interfaceType !== "point")
          )
            add(entry.name, entry.category ?? "geometry", "property");
        }
      return result();
    }
    const row = declaration.statement;
    if (row.kind !== "sewing" || !acceptsAssemblyTarget(role, row)) return result();
    if (role === "host" && row.operation === "piece" && !allowsSlit) return result();
    const panel = panelForPiece(doc, declaration);
    saved = !!panel?.documentId && panel.documentId !== doc.documentId;
    const pair = repeated(declaration.statementIndex);
    const group = sewingMemberGroup(role);
    const select = isPanelGroup(group);
    const symmetric = select && panel?.declaration.attrs.some((a) => a.key === "symmetry");
    if (side && (!["L", "R"].includes(side) || !(pair || symmetric))) return result();
    if (!side && (pair || symmetric)) {
      for (const s of ["L", "R"]) add(s, "bothSides / symmetry", "property");
      if (!inside && (pair || group !== "marks")) return result();
    }
    if (panel && select) {
      for (const m of panel.declaration.members) if (m.group === group) add(m.name, m.group, "property");
    }
    return result();
  }
  if (chain.endsWith("#")) {
    if (role !== "point") return result();
    const token = chain.slice(0, -1);
    const [receiver, member, ...extra] = token.split(".");
    const found = resolveSourceLexicalPath(ns, site, parseDslReferenceToken(receiver), { authoredRolePath: true });
    if (found.kind !== "resolved" || extra.length) return result();
    const target = found.declaration;
    if (member && target.kind === "extract") {
      if (resolveSourceGeneratedPart(ns, target, member).kind !== "resolved") return result();
    } else if (member) {
      if (target.kind !== "moduleInstance") return result();
      const callee = sewingCallee(doc, target.statementId);
      const entry = callee?.definition.exports.find((e) => e.name === member && e.kind === "geometry");
      if (entry?.kind !== "geometry" || entry.interfaceType === "point" || entry.sourceSlot?.conditionalPoint)
        return result();
      saved = callee?.foreign ?? false;
    } else {
      const type = panelGeometryType(target.statement);
      if (!type || type === "point") return result();
    }
    for (const name of ["start", "end"]) add(name, "point", "property");
    return {
      ...result(),
      category: "elementParameter",
      context: {
        kind: "elementParameter",
        ...range,
        elementToken: token,
        tokenStart: range.from - chain.length,
        sigil: false,
        expectedScalarType: null,
        authoredGeometrySelectors: []
      }
    };
  }
  if (role === "fabric" && doc.graph && doc.documentId) {
    const root = doc.graph.nodes.get(doc.documentId);
    for (const edge of root?.imports ?? []) {
      const node = edge.targetDocumentId && doc.graph.nodes.get(edge.targetDocumentId);
      if (!node || !node.valid || edge.status !== "resolved") continue;
      for (const entry of node.publicApi.publicEntriesByName.values()) {
        const alias = (chain.startsWith("::") ? "::" : "") + edge.alias + "::";
        const qualified = alias + entry.name;
        if (entry.family !== "fabric" || !bindSewingSource(doc, site, qualified, "fabric")) continue;
        saved = true;
        if (!chain) add(qualified, "fabric");
        else if (chain === alias) add(entry.name, "fabric");
      }
    }
  }
  for (const d of ns.allDeclarations) {
    const row = d.statement;
    if (role === "piece" || isPanelGroup(role) || role === "root" || role === "sew" || role === "host") {
      if (chain || row.kind !== "sewing" || !acceptsAssemblyTarget(role, row)) continue;
      const resolved = resolveSourceLexicalDeclaration(ns, lookup, d.name);
      if (resolved.kind !== "resolved" || resolved.declaration.statementId !== d.statementId) continue;
      if (role === "host" && row.operation === "piece" &&
          (!allowsSlit || !panelForPiece(doc, d)?.declaration.members.some(m => m.group === "internal"))) continue;
      add(d.name, row.operation);
      continue;
    }
    // A picker replaces an entire field, so include qualified names that
    // completion normally offers only after the user types the namespace.
    const scopes = pick ? sourceNamedScopePath(doc.statements, ns, d.scopeId) : undefined;
    const name = scopes?.length ? [...scopes,d.name].join("::") : d.name;
    const path = parseDslReferenceToken(chain + name);
    const found =
      role === "layers"
        ? resolveSourceOutputLayerPath(ns, doc.statements, site, path).lookup
        : resolveSourceLexicalPath(ns, site, path);
    if (found.kind !== "resolved" || found.declaration.statementId !== d.statementId) continue;
    if (role === "panel" || role === "fabric") {
      if (bindSewingSource(doc, site, chain + name, role)) add(name, role);
      if (role === "panel" && d.kind === "moduleInstance") {
        const callee = sewingCallee(doc, d.statementId);
        for (const slot of callee?.definition.sourceExportEntries ?? []) {
          const qualified = name + "." + slot.name;
          if (bindSewingSource(doc, site, chain + qualified, "panel")) {
            saved ||= callee?.foreign ?? false;
            add(qualified, "panel");
          }
        }
      }
    } else if (role === "number") {
      if (row.kind === "typedDeclaration" && row.valueType?.kind === "number") add(name, "number");
    } else if (role === "layers") add(pick === "allLayers" ? d.name : name, "layer", "layer");
    else if (role === "source") {
      if (row.kind === "moduleInstance" && row.calculationOnly) continue;
      if ((!pick && d.kind === "namespace") || ["moduleInstance", "group", "geometrySet"].includes(d.kind))
        add(name, d.kind);
    } else if (["geometry", "point", "order"].includes(role)) {
      const type = panelGeometryType(row);
      if (pick && role !== "order") {
        // Ordinary drawables use Canvas. Immutable geometry is reachable
        // by name, with only its endpoints selectable for a point slot.
        const captured = (value: string, kind: string) => {
          if (role === "point" && kind !== "point") {
            for (const endpoint of ["start", "end"]) add(value + "#" + endpoint, "point", "geometry");
          } else if ((role === "point") === (kind === "point")) add(value, kind, "geometry");
        };
        if (type && row.kind === "typedDeclaration") captured(name, type);
        if (row.kind === "moduleInstance") {
          const callee = sewingCallee(doc, d.statementId);
          for (const entry of callee?.definition.exports ?? []) {
            if (entry.kind !== "geometry") continue;
            const slot = sewingPublishedGeometry(compiled, d.statementId, entry.name);
            if (!slot || slot.drawable) continue;
            saved ||= callee?.foreign ?? false;
            captured(name + "." + entry.name, slot.exported.interfaceType);
          }
        }
        continue;
      }
      // Only rendered elements have a drawing order. A typed geometry
      // value can supply a path or endpoint but has no stroke of its own.
      if (type && (role === "point" || type !== "point") && (role !== "order" || row.kind === "element"))
        add(name, row.kind === "element" ? row.category : type, "geometry");
      if ((!pick && d.kind === "namespace") || (role !== "order" && (d.kind === "moduleInstance" || d.kind === "extract")))
        add(name, d.kind, "module");
    }
  }
  return result();
}
