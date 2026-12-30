import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { encodeIdentityTuple } from "../document/identityTuple";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
import { forwardRootPrefix, isPanelGroup } from "./dslSewingSyntax";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReferenceAt, readDslReferencePathSegments } from "./dslReferenceTokens";
import type { DslSemanticIdentity } from "./dslSemanticOccurrenceIndex";
import type { DslSpan } from "./dslTypes";
import { publicSlotTarget } from "./moduleSemanticEditor";
import { bindSewingSource, sewingCallee, type SewingDocument, type SewingSource } from "./sewingBindings";
import {
  resolveSourceGeneratedPart,
  resolveSourceLexicalDeclaration,
  resolveSourceLexicalPathSegments,
  resolveSourceOutputLayerPath,
  type SourceLexicalDeclaration
} from "./sourceLexicalNamespaceIndex";

export type SewingRole =
  | "panel"
  | "fabric"
  | "piece"
  | "sew"
  | "host"
  | "internal"
  | "outline"
  | "marks"
  | "root"
  | "geometry"
  | "point"
  | "source"
  | "layers"
  | "order"
  | "number"
  | "choice";
const roles: ReadonlyMap<string, SewingRole> = new Map([
  ["panel", "panel"],
  ["fabric", "fabric"],
  ["front", "piece"],
  ["target", "piece"],
  ["parts", "piece"],
  ["targets", "piece"],
  ["into", "host"],
  ["root", "root"],
  ["internal", "geometry"],
  ["diamond", "internal"],
  ["left", "outline"],
  ["right", "outline"],
  ["a", "outline"],
  ["b", "outline"],
  ["sections", "outline"],
  ["edge", "outline"],
  ["stack", "marks"],
  ["tip", "marks"],
  ["layTo", "marks"],
  ["match", "marks"],
  ["center", "marks"],
  ["part", "marks"],
  ["to", "marks"],
  ["outline", "geometry"],
  ["marks", "point"],
  ["symmetry", "point"],
  ["source", "source"],
  ["layers", "layers"],
  ["order", "order"],
  ["join", "choice"],
  ["side", "choice"],
  ["direction", "choice"],
  ["bendProfile", "choice"],
  ["facing", "choice"],
  ["fill", "choice"],
  ["halfFold", "choice"],
  ["slitStart", "choice"],
  ["ease", "choice"]
]);
export const sewingRole = (key: string) => roles.get(key) ?? "number";
export const sewingMemberGroup = (role: SewingRole) =>
  role === "root" ? "outline" : role === "host" ? "internal" : role;

export function acceptsAssemblyTarget(role: SewingRole, { operation, attrs }: SewingSource) {
  if (role === "host") return operation === "piece" || operation === "sew" || (operation === "dart" && !attrs.some(a => a.key === "diamond"));
  if (operation === "piece") return role === "piece" || isPanelGroup(role) || role === "root";
  return operation === "sew" && (role === "sew" || role === "root");
}

export const sewingDocument = (compiled: CompiledDslDocument): SewingDocument => ({
  sourceText: compiled.spans.sourceMap.source,
  statements: compiled.statements,
  sourceLexicalNamespace: compiled.sourceLexicalNamespace,
  moduleSemanticAnalysis: compiled.moduleSemanticAnalysis,
  graph: compiled.moduleRuntimeContext?.graph,
  documentId: compiled.moduleRuntimeContext?.rootDocumentId
});

// Member names are editable. Their identity is the owning declaration plus
// the authored slot, shared by all instances and both sides of that panel.
export const panelMemberId = (panelId: string, slot: number) =>
  encodeIdentityTuple(["panel-member", panelId, String(slot)]);

export function findPanelField(declarations: readonly SourceLexicalDeclaration[], statementId: string) {
  for (const owner of declarations) {
    if (owner.statement.kind !== "sewing" || owner.statement.operation !== "panel") continue;
    const field = owner.statement.members.find((_, slot) => panelMemberId(owner.statementId, slot) === statementId);
    if (field) return { owner, field };
  }
}

export function panelForPiece(doc: SewingDocument, piece: SourceLexicalDeclaration) {
  const s = piece.statement;
  if (s.kind !== "sewing" || s.operation !== "piece") return;
  const ref = s.attrs.find((a) => a.key === "panel");
  return ref && bindSewingSource(doc, piece.statementIndex, ref.value, "panel");
}

// The header can refer forward into its own body. bothSides doesn't open
// another name scope, including when it contains the first piece.
export function sewingLookupIndex(doc: SewingDocument, index: number) {
  const row = doc.statements[index];
  if (row.kind !== "sewing" || row.operation !== "assembly") return index;
  const first = doc.statements.findIndex(
    (child) => child.enclosing?.statementIndex === index && child.kind === "sewing"
  );
  return first < 0 ? index : first;
}

type Visit = (value: string, start: number, role: SewingRole, key: string) => void;
export function visitSewingOperands(source: SewingSource, visit: Visit, includeChoices = false) {
  for (const member of source.members) visit(member.value, member.valueSpan.start, sewingRole(member.group), member.group);
  for (const attr of source.attrs) {
    const forward = attr.key === "root" && forwardRootPrefix(attr.value);
    if (forward && attr.value.endsWith(")")) {
      visit(attr.value.slice(forward.length, -1).trimEnd(), attr.valueStart + forward.length, "sew", attr.key);
      continue;
    }
    const wrapper = attr.key === "root" && /^reverse\s*\(\s*(?=\[)/u.exec(attr.value);
    const role = wrapper || (attr.key === "root" && attr.value.startsWith("[")) ? "sew" : sewingRole(attr.key);
    if ((!includeChoices && role === "choice") || isPanelGroup(attr.key)) continue;
    const operand = (value: string, start: number) => {
      const reverse = (role === "outline" || role === "root") && /^reverse\s*\(\s*/u.exec(value);
      if (reverse && value.endsWith(")"))
        visit(value.slice(reverse[0].length, -1).trimEnd(), start + reverse[0].length, role, attr.key);
      else visit(value, start, role, attr.key);
    };
    const list = (value: string, start: number, pairs: boolean) => {
      if (matchingDslDelimiter(value, 0) !== value.length - 1) return;
      const { args, errors } = scanCallArgs(value, { start: 1, end: value.length - 1 });
      if (errors.length) return;
      for (const arg of args) {
        if (arg.key) continue;
        const offset = start + arg.valueSpan.start;
        if (pairs && arg.value.startsWith("(")) list(arg.value, offset, false);
        else operand(arg.value, offset);
      }
    };
    if (wrapper && attr.value.endsWith(")"))
      list(attr.value.slice(wrapper[0].length, -1).trimEnd(), attr.valueStart + wrapper[0].length, false);
    else if (attr.value.startsWith("[") || (attr.key === "linearRGB" && attr.value.startsWith("(")))
      list(attr.value, attr.valueStart, attr.key === "match");
    else operand(attr.value, attr.valueStart);
  }
}

export function addSewingOccurrences(
  compiled: CompiledDslDocument,
  identify: (decl: SourceLexicalDeclaration) => DslSemanticIdentity | null,
  emit: (index: number, span: DslSpan, identity: DslSemanticIdentity | null, declaration?: boolean) => void
) {
  const namespace = compiled.sourceLexicalNamespace;
  if (!namespace?.allDeclarations.some((d) => d.kind === "sewing")) return;
  const doc = sewingDocument(compiled);
  const local = (statementId: string, owner?: DocumentId): DslSemanticIdentity => ({
    kind: "source",
    statementId,
    ...(owner && owner !== doc.documentId ? { documentId: owner } : {})
  });
  for (const declaration of namespace.allDeclarations) {
    const row = declaration.statement;
    if (row.kind !== "sewing") continue;
    row.members.forEach((member, slot) =>
      emit(declaration.statementIndex, member.nameSpan, local(panelMemberId(declaration.statementId, slot)), true)
    );
  }
  compiled.statements.forEach((row, index) => {
    if (row.kind !== "sewing") return;
    const lookupIndex = sewingLookupIndex(doc, index);
    visitSewingOperands(row, (value, start, role) => {
      if (
        !value ||
        value.startsWith("@") ||
        (role === "number" &&
          scanScalarSourceLiteral(value.startsWith("-") ? value.slice(1).trim() : value, true)?.kind === "number")
      )
        return;
      const parsed = parseDslSourceReferenceAt(value, 0, value.length, { rolePostfix: true });
      if (parsed.kind !== "valid" || parsed.end !== value.length) return;
      const ref = parsed.reference;
      const segments = readDslReferencePathSegments(value, ref.pathRange.start, ref.pathRange.end);
      if (segments.kind !== "valid" || segments.end !== ref.pathRange.end) return;
      const read = (span: DslSpan, identity: DslSemanticIdentity | null) =>
        emit(index, { start: start + span.start, end: start + span.end }, identity);
      const members = (ref.postfix ?? []).flatMap((p) => (p.kind === "member" && !p.optional ? [p] : []));
      if (role === "piece" || role === "host" || role === "sew" || isPanelGroup(role) || role === "root") {
        if (segments.segments.length !== 1 || ref.path.absolute) return;
        const resolved = resolveSourceLexicalDeclaration(namespace, lookupIndex, ref.path.segments[0]);
        if (resolved.kind !== "resolved") return;
        const target = resolved.declaration;
        if (target.statement.kind !== "sewing" || !acceptsAssemblyTarget(role, target.statement)) return;
        read(segments.segments[0], local(target.statementId));
        if (role === "piece" || role === "sew" || target.statement.operation !== "piece") return;
        const field = members.at(-1);
        if (!field || members.length > 2 || (members.length === 2 && !["L", "R"].includes(members[0].name))) return;
        const panel = panelForPiece(doc, target);
        const slot = panel?.declaration.members.findIndex(
          (m) => m.name === field.name && m.group === sewingMemberGroup(role)
        );
        if (panel && slot !== undefined && slot >= 0)
          read(field.nameRange, local(panelMemberId(panel.statementId, slot), panel.documentId));
        return;
      }
      if (role === "fabric" && ref.path.segments.length > 1) {
        const fabric = bindSewingSource(doc, index, value, "fabric");
        if (!fabric?.importId || segments.segments.length !== 2) return;
        read(segments.segments[0], local(fabric.importId));
        read(segments.segments[1], local(fabric.statementId, fabric.documentId));
        return;
      }
      const path =
        role === "layers"
          ? resolveSourceOutputLayerPath(namespace, doc.statements, index, ref.path)
          : resolveSourceLexicalPathSegments(namespace, index, ref.path, { authoredRolePath: true });
      if (path.lookup.kind !== "resolved" || path.segments.length !== segments.segments.length) return;
      const target = path.lookup.declaration;
      if (role === "number" && target.kind !== "typedDeclaration") return;
      if ((role === "fabric" || role === "panel") && !bindSewingSource(doc, index, value, role)) return;
      path.segments.forEach((decl, i) =>
        read(
          segments.segments[i],
          decl.kind === "moduleInstance"
            ? { kind: "module", target: { kind: "moduleInstance", statementId: decl.statementId } }
            : identify(decl)
        )
      );
      if (members.length !== 1) return;
      if (target.kind === "extract") {
        const part = resolveSourceGeneratedPart(namespace, target, members[0].name);
        if (part.kind === "resolved") read(members[0].nameRange, identify(part.declaration));
        return;
      }
      if (target.kind !== "moduleInstance") return;
      const callee = sewingCallee(doc, target.statementId);
      const slot = callee?.definition.sourceExportEntries?.find(
        (item) => item.name === members[0].name && !item.layerKeywordSpan
      );
      if (slot && callee)
        read(members[0].nameRange, {
          kind: "module",
          target: publicSlotTarget(slot, callee.definition.statementId, callee.foreign ? callee.documentId : undefined)
        });
    });
  });
}
