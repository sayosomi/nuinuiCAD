import { matchingDslDelimiter } from "./dslArgScanner";
import type { CompiledDslDocument } from "./dslDocument";
import { splitDslList } from "./dslTokens";
import type { DslDiagnostic } from "./dslTypes";
import { bindSewingSource, sewingReference, type SewingBinding, type SewingSource } from "./sewingBindings";
import { resolveSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

type Side = "L" | "R";
type Row = { source: SewingSource; index: number; side?: Side; name: string };
type Piece = Row & { panel: SewingBinding; fabric: SewingBinding };
type Member = { piece: Piece; name: string; side?: Side; reverse: boolean };
type Seam = Row & { a: Member[]; b: Member[]; matches: [Member, Member][]; bend?: string };
type Fill = "afterSewing" | "beforeInsert" | "beforeAttach";
type Chamber = Row & { parts: Piece[]; pressurePa: string; fill: Fill };
export type SewingAssembly = {
  source: SewingSource;
  front: Piece;
  pieces: Piece[];
  seams: Seam[];
  chambers: Chamber[];
  darts: (Row & { left: Member; right: Member })[];
  inserts: (Row & { root: Seam | Member; into: Seam; center?: Member })[];
  attachments: (Row & { part: Member; to: Member })[];
  free: Member[];
  colors: (Row & { targets: Piece[] })[];
  textures: (Row & { target: Piece })[];
};

const arg = (source: SewingSource, key: string) => source.attrs.find(a => a.key === key)?.value;
const list = (row: Row, key: string) => splitDslList(arg(row.source, key) ?? "");
const sides: Side[] = ["L", "R"];
const isSide = (name: string | undefined): name is Side => name === "L" || name === "R";
const nameFor = (name: string, side?: Side) => side ? `${name}.${side}` : name;
const sectionKey = (member: Member) => [member.piece.name, member.side, member.name].filter(Boolean).join(".");

/** Expand source identities before reading references. bothSides is a repetition
 * in the enclosing assembly's lexical scope, not a namespace or a CAD group. */
export function analyzeSewingAssemblies(compiled: CompiledDslDocument) {
  const diagnostics: DslDiagnostic[] = [];
  const assemblies: SewingAssembly[] = [];
  const groups = new Map<number, Row[]>();
  const repeated = new Set<number>();
  compiled.statements.forEach((source, index) => {
    if (source.kind !== "sewing") return;
    if (source.operation === "assembly") {
      groups.set(index, []);
      return;
    }
    const owner = source.enclosing?.statementIndex;
    if (owner === undefined || source.operation === "bothSides") return;
    const parent = compiled.statements[owner];
    if (parent.kind === "sewing" && parent.operation === "bothSides" && parent.enclosing) {
      repeated.add(index);
      for (const side of sides) groups.get(parent.enclosing.statementIndex)?.push({ source, index, side, name: nameFor(source.name, side) });
    } else groups.get(owner)?.push({ source, index, name: source.name });
  });
  for (const [index, rows] of groups) {
    const source = compiled.statements[index] as SewingSource;
    const before = diagnostics.length;
    const plan = analyzeAssembly(compiled, { source, index, name: source.name }, rows, repeated, diagnostics);
    if (plan && diagnostics.length === before) assemblies.push(plan);
  }
  return { assemblies, diagnostics };
}

function analyzeAssembly(compiled: CompiledDslDocument, header: Row, rows: Row[], repeated: Set<number>, diagnostics: DslDiagnostic[]): SewingAssembly | undefined {
  const error = (row: Row, key: string, message: string, code = "invalid-sewing-reference") => {
    const { source } = row;
    const physicalSpan = source.payloadPhysicalSpans?.[key] ?? source.namePhysicalSpan ?? source.keywordPhysicalSpan ?? source.physicalSpan;
    const offset = physicalSpan.segments[0]?.from ?? source.documentRange.from;
    let line = source.line;
    let lineStart = source.documentRange.from;
    while (line < source.endLine && lineStart + compiled.sourceLines[line - 1].length < offset) {
      lineStart += compiled.sourceLines[line - 1].length + 1;
      line++;
    }
    diagnostics.push({ severity: "error", code, message: `${row.name || source.operation} の ${key}: ${message}`,
      line, column: offset - lineStart + 1,
      physicalSpan, sourceRevision: source.sourceRevision });
  };
  const binding = (row: Row, key: string, operation: "fabric" | "panel") => {
    const value = arg(row.source, key) ?? "";
    const result = bindSewingSource(compiled, row.index, value, operation);
    if (!result) error(row, key, `${operation}「${value}」を参照できません。宣言名と公開範囲を確認してください。`);
    return result;
  };
  const fabric = binding(header, "fabric", "fabric");
  const pieces = new Map<string, Piece>();
  const seams = new Map<string, Seam>();
  const namespace = compiled.sourceLexicalNamespace;
  for (const row of rows) {
    if (row.source.operation !== "piece") continue;
    const panel = binding(row, "panel", "panel");
    const material = arg(row.source, "fabric") ? binding(row, "fabric", "fabric") : fabric;
    if (panel && material) pieces.set(row.name, { ...row, panel, fabric: material });
  }
  // Resolve a reference at its authored use site. A header's front is a
  // forward reference into its own body, including when the first row repeats.
  function selected(row: Row, key: string, raw: string, op: "piece" | "sew", many = false, member = false) {
    const ref = sewingReference(raw);
    const name = ref?.path.segments[0];
    const lookup = namespace && name && ref?.path.segments.length === 1 && !ref.path.absolute
      ? resolveSourceLexicalDeclaration(namespace, row === header ? rows[0]?.index ?? row.index : row.index, name) : undefined;
    const target = lookup?.kind === "resolved" ? lookup.declaration : undefined;
    const parts = ref?.members ?? [];
    const side = parts.length > (member ? 1 : 0) && isSide(parts[0]) ? parts[0] : undefined;
    if (!name || target?.statement.kind !== "sewing" || target.statement.operation !== op ||
        parts.length !== Number(member) + Number(!!side)) {
      error(row, key, `「${raw}」に対応する ${op} がありません。`);
      return [];
    }
    if (!repeated.has(target.statementIndex)) {
      if (side && !member) {
        error(row, key, `「${name}」は左右別の布・縫い目ではありません。`);
        return [];
      }
      return [{ name, side, field: parts.at(-1) }];
    }
    const chosen = side ?? row.side;
    if (!chosen && !many) {
      error(row, key, `「${name}.L」と「${name}.R」のどちらかを指定してください。`, "ambiguous-sewing-side");
      return [];
    }
    return (chosen ? [chosen] : sides).map(s => ({ name: nameFor(name, s), field: parts.at(-1), side: undefined }));
  }
  const one = (row: Row, key: string) => pieces.get(selected(row, key, arg(row.source, key) ?? "", "piece")[0]?.name);
  const many = (row: Row, key: string) => list(row, key).flatMap(raw =>
    selected(row, key, raw, "piece", true).flatMap(item => pieces.get(item.name) ?? []));
  const seam = (row: Row, key: string) => seams.get(selected(row, key, arg(row.source, key) ?? "", "sew")[0]?.name);
  const front = one(header, "front");
  const used = new Set<string>();
  const member = (row: Row, key: string, raw: string, group: "outline" | "marks"): Member | undefined => {
    const reversed = group === "outline" && /^reverse\s*\((.*)\)$/s.exec(raw);
    const item = selected(row, key, reversed ? reversed[1].trim() : raw, "piece", false, true)[0];
    const piece = item && pieces.get(item.name);
    if (!piece) return;
    const panel = piece.panel.declaration;
    const name = item.field;
    if (!name || !panel.members.some(entry => entry.group === group && entry.name === name)) {
      error(row, key, `「${raw}」は ${panel.name} の ${group} にありません。`);
      return;
    }
    // An axis mark can be shared. Its exact position is known only after evaluation.
    const symmetric = !!arg(panel, "symmetry");
    const side = item.side ?? (symmetric ? row.side : undefined);
    if (side && !symmetric || symmetric && !side && group === "outline") {
      error(row, key, `「${raw}」の左右指定が symmetry と一致しません。`, "ambiguous-sewing-side");
      return;
    }
    const result = { piece, name, side, reverse: !!reversed };
    if (group === "outline") {
      const id = sectionKey(result);
      if (used.has(id)) error(row, key, `区間「${id}」が二重に使われています。`, "duplicate-sewing-section");
      used.add(id);
    }
    return result;
  };
  const section = (row: Row, key: string) => member(row, key, arg(row.source, key) ?? "", "outline");
  const mark = (row: Row, key: string) => member(row, key, arg(row.source, key) ?? "", "marks");
  const sections = (row: Row, key: string) => list(row, key).flatMap(raw => member(row, key, raw, "outline") ?? []);
  for (const row of rows) {
    if (row.source.operation !== "sew") continue;
    const a = sections(row, "a"), b = sections(row, "b");
    for (const [key, path] of [["a", a], ["b", b]] as const) {
      if (path.some(s => s.piece !== path[0].piece)) error(row, key, "片側の区間は同じ 1 枚の布に指定してください。");
    }
    const matches: [Member, Member][] = [];
    for (const pair of list(row, "match")) {
      const fields = pair.startsWith("(") && matchingDslDelimiter(pair, 0) === pair.length - 1
        ? splitDslList(pair.slice(1, -1)) : [];
      if (fields.length !== 2) {
        error(row, "match", "合印は (a 側の印, b 側の印) の組で指定してください。");
        continue;
      }
      const left = member(row, "match", fields[0], "marks");
      const right = member(row, "match", fields[1], "marks");
      if (!left || !right) continue;
      if (left.piece !== a[0]?.piece || right.piece !== b[0]?.piece) {
        error(row, "match", "a 側と b 側の布に対応する合印を指定してください。");
      } else matches.push([left, right]);
    }
    seams.set(row.name, { ...row, a, b, matches, bend: arg(row.source, "bend") });
  }
  if (!front) return;
  const plan: SewingAssembly = { source: header.source, front, pieces: [...pieces.values()], seams: [...seams.values()],
    chambers: [], attachments: [], inserts: [], free: [], darts: [], colors: [], textures: [] };
  const roles = new Map<Piece, Fill>();
  const mounts = new Set<Piece>();
  const role = (row: Row, piece: Piece, fill: Fill) => {
    if (roles.has(piece)) error(row, "fill", `${piece.name} の取付方法が重複または矛盾しています。`);
    roles.set(piece, fill);
  };
  role(header, front, "afterSewing");
  const flat = new Set<Piece>();
  for (const row of rows) {
    switch (row.source.operation) {
      case "dart": {
        const left = section(row, "left"), right = section(row, "right");
        if (left && right) {
          if (left.piece !== right.piece) error(row, "right", "ダーツの両脚は同じ布に指定してください。");
          plan.darts.push({ ...row, left, right });
        }
        break;
      }
      case "insert": {
        const into = seam(row, "into");
        const center = arg(row.source, "center") ? mark(row, "center") : undefined;
        if (center && into && center.piece !== into.a[0]?.piece) error(row, "center", "取付先の a 側にある合印を指定してください。");
        const rootRef = sewingReference(arg(row.source, "root") ?? "");
        const last = rootRef?.members.at(-1);
        const root = last && !isSide(last) ? section(row, "root") : seam(row, "root");
        if (root && into) {
          if ("piece" in root) {
            if (flat.has(root.piece)) error(row, "root", "同じ布の根元は一度だけ挟み込めます。");
            flat.add(root.piece);
          }
          else for (const path of [root.a, root.b]) if (path.length) role(row, path[0].piece, "beforeInsert");
          if (into.a.length) mounts.add(into.a[0].piece);
          plan.inserts.push({ ...row, root, into, center });
        }
        break;
      }
      case "attach": {
        const part = mark(row, "part"), to = mark(row, "to");
        if (part && to) {
          role(row, part.piece, "beforeAttach");
          mounts.add(to.piece);
          plan.attachments.push({ ...row, part, to });
        }
        break;
      }
      case "free": plan.free.push(...sections(row, "sections")); break;
      case "color": plan.colors.push({ ...row, targets: many(row, "targets") }); break;
      case "texture": {
        const target = one(row, "target");
        if (!target) break;
        const side = arg(row.source, "side") ?? "@outside";
        if (side !== "@inside" && side !== "@outside") error(row, "side", "面は @inside または @outside です。");
        if (plan.textures.some(t => t.target === target && (arg(t.source, "side") ?? "@outside") !== side)) {
          error(row, "side", "同じ布の両面に模様を指定できません。");
        }
        plan.textures.push({ ...row, target });
        break;
      }
    }
  }
  const owners = new Map<Piece, Chamber>();
  for (const row of rows) {
    if (row.source.operation !== "chamber") continue;
    const parts = many(row, "parts");
    const inferred = new Set(parts.map(p => roles.get(p)).filter(f => f !== undefined));
    const fill = [...inferred][0];
    const explicit = arg(row.source, "fill");
    if (inferred.size !== 1 || !fill || explicit && explicit !== `@${fill}`) {
      error(row, "fill", "正面の布・挟み込み・外付けの関係と綿を詰める順序を確認してください。", "invalid-sewing-fill");
      continue;
    }
    const pressurePa = arg(row.source, "pressurePa") ?? "";
    const chamber = { ...row, parts, fill, pressurePa };
    for (const piece of parts) {
      if (flat.has(piece) || owners.has(piece)) error(row, "parts", `${piece.name} は平たい布か、すでに別の室に含まれています。`, "invalid-sewing-chamber");
      owners.set(piece, chamber);
    }
    plan.chambers.push(chamber);
  }
  for (const piece of plan.pieces) {
    if (!owners.has(piece) && !flat.has(piece)) error(piece, "panel", "布を chamber の parts に追加してください。", "missing-sewing-chamber");
    const panel = piece.panel.declaration;
    for (const entry of panel.members) {
      if (entry.group !== "outline") continue;
      for (const side of arg(panel, "symmetry") ? sides : [undefined]) {
        const id = sectionKey({ piece, name: entry.name, side, reverse: false });
        if (!used.has(id)) error(piece, "panel", `区間「${id}」に縫い目または自由端が必要です。`, "unassigned-sewing-section");
      }
    }
  }
  for (const piece of mounts) {
    if (owners.get(piece)?.fill !== "afterSewing") error(piece, "panel", "取付先には主室の布が必要です。");
  }
  for (const item of plan.free) if (!flat.has(item.piece)) error(item.piece, "panel", "加圧する布に自由端は指定できません。");
  for (const item of seams.values()) {
    if (!item.a.length || !item.b.length) continue;
    const owner = owners.get(item.a[0].piece);
    if (!owner || owner !== owners.get(item.b[0].piece)) error(item, "b", "同じ室の布を縫い合わせてください。");
    if (owner?.fill === "beforeInsert") item.bend ??= "0";
  }
  return plan;
}
