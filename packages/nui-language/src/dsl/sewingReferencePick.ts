import { scanScalarSourceLiteral } from "../scalars/literalScanner";
import { selectDslCaretTarget } from "./dslCaretTarget";
import type { CompiledDslDocument } from "./dslDocument";
import type { DslReferencePickTarget } from "./dslReferencePickQuery";
import { parseDslSourceReferenceAt } from "./dslReferenceTokens";
import { physicalSpanForLogicalRange } from "./logicalStatementSourceMap";
import {
  bindSewingSource,
  sewingCallee,
  sewingGeometryReference,
  sewingPublishedGeometry,
  sewingReference,
  type SewingSource,
  type SewingBinding,
} from "./sewingBindings";
import { texturePickNames } from "./sewingArtwork";
import { sewingCompletion } from "./sewingCompletion";
import {
  acceptsAssemblyTarget,
  panelForPiece,
  sewingDocument,
  sewingLookupIndex,
  sewingMemberGroup,
  visitSewingOperands,
  type SewingRole,
} from "./sewingLanguage";
import {
  resolveSourceLexicalDeclaration,
  resolveSourceLexicalPath,
  type SourceLexicalNamespaceIndex,
} from "./sourceLexicalNamespaceIndex";

/** The drawing program precedes output validation. It stays private to
 * editor projections and must never satisfy sewing export admission. */
export const sewingPickDrawing = (compiled: CompiledDslDocument) =>
  compiled.unassignedReferenceDraft?.sewingOnly ? compiled.unassignedReferenceDraft.compiled : compiled;

export type SewingPickSlot = {
  span: { from: number; to: number };
  start: number;
  allLayers?: true;
  key: string;
  role: SewingRole;
  geometry?: "point" | "path";
};

/** Starting at a bare layer placeholder, a private instance layer
 * requires an all selector. Existing selectors retain their own prefix. */
export function sewingPickValueOffset(slot: SewingPickSlot | undefined, replacement: string) {
  return slot?.role === "layers" && !slot.allLayers && replacement.startsWith("all ") ? 4 : 0;
}

/** Only a value leaf of the actual parsed statement is replaceable. In
 * particular reverse(), the layer selector and pair delimiters stay put. */
export function sewingPickSlotAt(compiled: CompiledDslDocument, index: number, position: number) {
  const statement = compiled.statements[index];
  if (statement?.kind !== "sewing") return;
  const logical = compiled.spans.logicalStatementByRangeFrom.get(statement.documentRange.from);
  if (!logical) return;
  const map = compiled.spans.sourceMap;
  const slots: SewingPickSlot[] = [];
  visitSewingOperands(
    statement,
    (raw, offset, role, key) => {
      const prefix = role === "layers" ? /^all\s+/u.exec(raw)?.[0] : undefined;
      const start = offset + (prefix?.length ?? 0);
      const value = raw.slice(start - offset);
      if (!value) return;
      const physical = physicalSpanForLogicalRange(map, logical, { start, end: start + value.length });
      if (physical?.segments.length !== 1) return;
      const { from, to } = physical.segments[0];
      if (position < from || position > to || map.source.slice(from, to) !== value) return;
      if (value !== "<?>") {
        const literal = scanScalarSourceLiteral(value.replace(/^-\s*/u, ""), true);
        const parsed = parseDslSourceReferenceAt(value, 0, value.length, { rolePostfix: true });
        if (
          !(role === "number" && literal?.kind === "number") &&
          !((role === "choice" || key === "width") && literal?.kind === "choice") &&
          (parsed.kind !== "valid" || parsed.end !== value.length || role === "choice")
        )
          return;
      }
      const geometry =
        role === "point" || role === "marks"
          ? "point"
          : ["geometry", "outline", "internal", "root", "host", "panel", "piece", "order"].includes(role)
            ? "path"
            : undefined;
      slots.push({
        span: { from, to },
        key,
        role,
        start,
        geometry,
        ...(prefix ? { allLayers: true as const } : {}),
      });
    },
    true
  );
  return selectDslCaretTarget(slots, position, map.source.length);
}

export type SewingPickOption = {
  text: string;
  /** A panel may be used by several cuts, each with its own spelling. */
  geometry?: string[];
};

function resolvedDrawing(
  compiled: CompiledDslDocument,
  ns: SourceLexicalNamespaceIndex,
  index: number,
  text: string
) {
  const ref = sewingGeometryReference(text);
  if (!ref) return;
  const found = resolveSourceLexicalPath(ns, index, ref.path, { authoredRolePath: true });
  if (found.kind !== "resolved") return;
  // A captured geometry value has no stroke of its own. In particular
  // the source path of from(...) may have changed since the capture.
  const row = found.declaration.statement;
  if (row.kind === "typedDeclaration") return;
  if (row.kind === "moduleInstance") {
    const member = ref.postfix?.[0];
    if (
      member?.kind !== "member" ||
      ns !== compiled.sourceLexicalNamespace ||
      !sewingPublishedGeometry(compiled, found.declaration.statementId, member.name)?.drawable
    )
      return;
  }
  return { id: found.declaration.statementId, suffix: text.slice(ref.pathRange.end) };
}

const drawingKey = (id: string, suffix: string) => JSON.stringify([id, suffix]);

/** Resolve the member inside its defining document. Across a Module
 * boundary only an actual export on the same instance is selectable. */
function panelDrawingKeys(compiled: CompiledDslDocument, ns: SourceLexicalNamespaceIndex) {
  const doc = sewingDocument(compiled);
  const indices = new Map(ns.allDeclarations.map((d) => [d.statementId, d.statementIndex]));
  return (panel: SewingBinding, value: string): string[] => {
    const instance = panel.instanceId;
    const callee = instance ? sewingCallee(doc, instance) : undefined;
    const owner =
      callee?.foreign && callee.documentId
        ? doc.graph?.nodes.get(callee.documentId)?.artifact.sourceLexicalNamespace
        : ns;
    const index = instance
      ? callee?.definition.sourceExportEntries?.find((s) => s.targetStatementId === panel.statementId)
          ?.targetStatementIndex
      : indices.get(panel.statementId);
    if (!owner || index === undefined) return [];
    const ref = resolvedDrawing(compiled, owner, index, value);
    if (!ref) return [];
    if (!instance) return [drawingKey(ref.id, ref.suffix)];
    return (
      callee?.definition.exports.flatMap((entry) =>
        entry.kind === "geometry" &&
        entry.exportedStatementId === ref.id &&
        !entry.sourceSlot?.conditionalPoint &&
        !entry.sourceSlot?.geometryOperand &&
        !entry.sourceSlot?.directParameter &&
        sewingPublishedGeometry(compiled, instance, entry.name)?.drawable
          ? [drawingKey(instance, "." + entry.name + ref.suffix)]
          : []
      ) ?? []
    );
  };
}

/** The other leg of a dart, the other sections on a seam side and its
 * corresponding match/insert marks must belong to the same cut. An
 * unfilled neighbor contributes no constraint. */
function requiredCut(
  source: SewingSource,
  slot: SewingPickSlot,
  seamFor: (name: string) => SewingSource | undefined
) {
  const cells = (row: SewingSource, field: string) => {
    const items: { value: string; start: number }[] = [];
    visitSewingOperands(row, (value, start, _, key) => {
      if (key === field) items.push({ value, start });
    });
    return items;
  };
  let owner = source;
  let seamSide: string | undefined;
  let key = slot.key;
  if (source.operation === "dart" && (key === "left" || key === "right")) {
    key = key === "left" ? "right" : "left";
  } else if (source.operation === "tuck") {
    key = key === "edge" ? "stack" : "edge";
  } else if (source.operation === "sew" && key === "match") {
    const member = cells(source, key).findIndex((c) => c.start === slot.start);
    if (member < 0) return;
    key = member % 2 === 0 ? "a" : "b";
  } else if (source.operation === "insert" && key === "center") {
    const into = sewingReference(cells(source, "into")[0]?.value ?? "");
    const seam = into && seamFor(into.path.segments[0]);
    if (!seam) return;
    owner = seam;
    seamSide = into?.members[0];
    key = seam.operation === "dart" ? "left" : "a";
  } else if (source.operation !== "sew" || (key !== "a" && key !== "b")) return;
  for (const item of cells(owner, key)) {
    if (owner === source && item.start === slot.start) continue;
    const reference = sewingReference(item.value);
    if (reference?.members.length && reference.path.segments.length === 1)
      return {
        piece: reference.path.segments[0],
        side: reference.members.length === 2 ? reference.members[0] : seamSide,
      };
  }
}

export function sewingPickOptions(
  compiled: CompiledDslDocument,
  target: DslReferencePickTarget
): SewingPickOption[] {
  const slot = target.sewing;
  const ns = compiled.sourceLexicalNamespace;
  if (!slot || !ns) return [];
  const index = target.sourceAnchor.statementIndex;
  const doc = sewingDocument(compiled);
  const source = doc.statements[index];
  if (source?.kind !== "sewing") return [];
  const lookup = sewingLookupIndex(doc, index);
  const { role, key } = slot;
  const keys = panelDrawingKeys(compiled, ns);
  const panelOutline = (panel?: SewingBinding) =>
    panel?.declaration.members.flatMap((m) => (m.group === "outline" ? keys(panel, m.value) : []));
  if (["outline", "internal", "marks", "root", "piece", "sew", "host"].includes(role)) {
    const repeated = (i: number) => {
      const owner = doc.statements[i].enclosing?.statementIndex;
      const parent = owner === undefined ? undefined : doc.statements[owner];
      return parent?.kind === "sewing" && parent.operation === "bothSides";
    };
    const inside = repeated(index);
    const required = requiredCut(source, slot, (name) => {
      const found = resolveSourceLexicalDeclaration(ns, lookup, name);
      const row = found.kind === "resolved" ? found.declaration.statement : undefined;
      return row?.kind === "sewing" && acceptsAssemblyTarget("host", row) ? row : undefined;
    });
    const result: SewingPickOption[] = [];
    for (const d of ns.allDeclarations) {
      const row = d.statement;
      if (row.kind !== "sewing" || !acceptsAssemblyTarget(role, row)) continue;
      const resolved = resolveSourceLexicalDeclaration(ns, lookup, d.name);
      if (resolved.kind !== "resolved" || resolved.declaration.statementId !== d.statementId) continue;
      if (required && required.piece !== d.name) continue;
      if (role === "host" && row.operation === "piece" && !source.attrs.some(a => a.key === "rangeMm")) continue;
      const pair = repeated(d.statementIndex);
      const panel = row.operation === "piece" ? panelForPiece(doc, d) : undefined;
      const member = row.operation === "piece" && role !== "piece";
      const symmetric = member && panel?.declaration.attrs.some((a) => a.key === "symmetry");
      const sides = pair || symmetric ? [".L", ".R"] : [];
      if (!sides.length || inside || key === "parts" || key === "targets" || (!pair && role === "marks"))
        sides.unshift("");
      for (const side of sides) {
        // An implicit cut inside bothSides follows each iteration. A fixed
        // L/R here would pick the opposite cloth on the other iteration.
        if (pair && required && side !== (required.side ? "." + required.side : "")) continue;
        const name = d.name + side;
        if (!member) result.push({ text: name, geometry: panelOutline(panel) });
        else if (panel)
          for (const field of panel.declaration.members) {
            if (field.group !== sewingMemberGroup(role)) continue;
            result.push({ text: name + "." + field.name, geometry: keys(panel, field.value) });
          }
      }
    }
    return result;
  }
  const logical = compiled.spans.logicalStatementByRangeFrom.get(source.documentRange.from);
  if (!logical) return [];
  const options =
    sewingCompletion(
      compiled,
      logical.logicalText,
      slot.start,
      slot.span.from,
      slot.allLayers ? "allLayers" : "value"
    )?.candidates ?? [];
  if (role === "layers" || role === "order")
    return texturePickNames(
      compiled,
      index,
      source,
      role,
      !!slot.allLayers,
      options.map((o) => o.label)
    ).map((text) => ({ text }));
  return options.map(({ label }) => ({
    text: label,
    geometry: role === "panel" ? panelOutline(bindSewingSource(doc, index, label, "panel")) : undefined,
  }));
}

/** Compare declaration identities in their actual lexical scopes. A drawing
 * name alone cannot distinguish homonyms, generated members or endpoints. */
export function sewingPickSpellings(compiled: CompiledDslDocument, target: DslReferencePickTarget) {
  const direct = target.sewing?.role === "geometry" || target.sewing?.role === "point";
  const options = direct ? [] : sewingPickOptions(compiled, target);
  const ns = compiled.sourceLexicalNamespace;
  const members = new Map<string, string[]>();
  const identity = (text: string) => {
    const ref = ns && resolvedDrawing(compiled, ns, target.sourceAnchor.statementIndex, text);
    return ref && drawingKey(ref.id, ref.suffix);
  };
  for (const { text, geometry } of options) {
    for (const key of geometry ?? (target.sewing?.role === "order" ? [identity(text)] : [])) {
      if (!key) continue;
      const rows = members.get(key) ?? [];
      if (!rows.includes(text)) rows.push(text);
      members.set(key, rows);
    }
  }
  return (reference: string) => {
    if (direct) {
      const ref = sewingGeometryReference(reference);
      if (!ref || (ref.property && target.sewing?.role !== "point")) return [];
      return [reference];
    }
    const id = identity(reference);
    return id ? (members.get(id) ?? []) : [];
  };
}
