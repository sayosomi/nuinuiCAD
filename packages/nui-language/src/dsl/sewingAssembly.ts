import { matchingDslDelimiter, scanCallArgs } from "./dslArgScanner";
import { createNuiDiagnosticSourceProjection } from "../nuiDiagnostics";
import { forwardRootPrefix } from "./dslSewingSyntax";
import type { DslDiagnostic } from "./dslTypes";
import { bindSewingSource, sewingReference, type SewingBinding, type SewingDocument, type SewingSource } from "./sewingBindings";
import { resolveSourceLexicalDeclaration } from "./sourceLexicalNamespaceIndex";

type Side = "L" | "R";
type Row = { source: SewingSource; index: number; side?: Side; name: string };
type Piece = Row & { panel: SewingBinding; fabric: SewingBinding; shapedInsert?: true; pairedInsert?: true; insertError?: string };
type Member = { piece: Piece; name: string; side?: Side; reverse: boolean };
type Seam = Row & { a: Member[]; b: Member[]; matches: [Member, Member][]; bend?: string; bindingErrors?: Partial<Record<"a" | "b" | "match", string>> };
type Dart = Row & { left: Member; right: Member };
type Fill = "afterSewing" | "beforeInsert" | "beforeAttach";
type Fold = { fold: [Seam, Seam] };
type Chamber = Row & { parts: Piece[]; pressurePa: string; fill: Fill; foldedRoot?: Fold; splitRoot?: true };
export type SewingAssembly = {
  source: SewingSource;
  front: Piece;
  pieces: Piece[];
  seams: Seam[];
  chambers: Chamber[];
  unfilled: (Row & { parts: Piece[] })[];
  tucks: (Row & { edge: Member; stack: Member[]; tip: Member; layTo: Member })[];
  diamonds: (Row & { diamond: Member })[];
  darts: Dart[];
  incompleteDarts?: (Row & { left?: Member; right?: Member; bindingError: string })[];
  // For a sewn root, absence selects automatic direction. Explicit
  // false and true follow and oppose the resolved a bank, respectively.
  inserts: (Row & { root: Seam | Member | Fold; bindingError?: string; reverseRoot?: boolean; into: Seam | Dart | Member; center?: Member })[];
  attachments: (Row & { part: Member; to: Member })[];
  free: Member[];
  colors: (Row & { targets: Piece[] })[];
  textures: (Row & { target: Piece })[];
};

const arg = (source: SewingSource, key: string) => source.attrs.find(a => a.key === key)?.value;
// Preserve authored quoting and empty fields until the reference reader has
// checked them. String-list helpers intentionally normalize both.
const operands = (value: string) => {
  const scan = scanCallArgs(value, { start: 1, end: value.length - 1 });
  return scan.errors.length || scan.args.some(entry => entry.key) ? [] : scan.args.map(entry => entry.value);
};
const list = (row: Row, key: string) => operands(arg(row.source, key) ?? "[]");
const sides: Side[] = ["L", "R"];
const isSide = (name: string | undefined): name is Side => name === "L" || name === "R";
const nameFor = (name: string, side?: Side) => side ? `${name}.${side}` : name;
const sectionKey = (member: Member) => [member.piece.name, member.side, member.name].filter(Boolean).join(".");

function adjacentSections(piece: Piece, roots: Member[]) {
  const panel = piece.panel.declaration;
  const outline = panel.members.filter(m => m.group === "outline");
  const keys = (side?: Side) => outline.map(({ name }) => sectionKey({ piece, name, side, reverse: false }));
  const ring = arg(panel, "symmetry") ? [...keys("L"), ...keys("R").reverse()] : keys();
  const [a, b] = roots.map(m => ring.indexOf(sectionKey(m)));
  return (a + 1) % ring.length === b || (b + 1) % ring.length === a;
}

/** Expand source identities before reading references. bothSides is a repetition
 * in the enclosing assembly's lexical scope, not a namespace or a CAD group. */
export function analyzeSewingAssemblies(compiled: SewingDocument) {
  const diagnostics: DslDiagnostic[] = [];
  const assemblies: SewingAssembly[] = [];
  const inspection: SewingAssembly[] = [];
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
    if (plan) inspection.push(plan);
    if (plan && diagnostics.length === before) assemblies.push(plan);
  }
  return { assemblies, diagnostics, inspection };
}

function analyzeAssembly(compiled: SewingDocument, header: Row, rows: Row[], repeated: Set<number>, diagnostics: DslDiagnostic[]): SewingAssembly | undefined {
  let projection: ReturnType<typeof createNuiDiagnosticSourceProjection> | undefined;
  const error = (row: Row, key: string, message: string, code = "invalid-sewing-reference") => {
    const { source } = row;
    const physicalSpan = source.payloadPhysicalSpans?.[key] ?? source.namePhysicalSpan ?? source.keywordPhysicalSpan ?? source.physicalSpan;
    projection ??= createNuiDiagnosticSourceProjection(compiled.sourceText);
    const position = projection.fromOffsets(physicalSpan.segments[0] ?? source.documentRange)?.start;
    diagnostics.push({ severity: "error", code, message: `${row.name || source.operation} の ${key}: ${message}`,
      line: position ? position.line + 1 : source.line, column: position ? position.character + 1 : 1,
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
  function selected(row: Row, key: string, raw: string, op: "piece" | "sew" | "host", many = false, member = false) {
    const ref = sewingReference(raw);
    const name = ref?.path.segments[0];
    const lookup = namespace && name && ref?.path.segments.length === 1 && !ref.path.absolute
      ? resolveSourceLexicalDeclaration(namespace, row === header ? rows[0]?.index ?? row.index : row.index, name) : undefined;
    const target = lookup?.kind === "resolved" ? lookup.declaration : undefined;
    const parts = ref?.members ?? [];
    const side = parts.length > (member ? 1 : 0) && isSide(parts[0]) ? parts[0] : undefined;
    if (!name || target?.statement.kind !== "sewing" || (op === "host"
          ? target.statement.operation !== "sew" && (target.statement.operation !== "dart" || arg(target.statement, "diamond") !== undefined)
          : target.statement.operation !== op) ||
        parts.length !== Number(member) + Number(!!side)) {
      error(row, key, `「${raw}」に対応する ${op === "host" ? "sew または外周ダーツ" : op} がありません。`);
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
  const seam = (row: Row, key: string, value = arg(row.source, key) ?? "") => seams.get(selected(row, key, value, "sew")[0]?.name);
  const front = one(header, "front");
  const used = new Set<string>();
  const rootPieces = new Map<Row, Piece>();
  const member = (row: Row, key: string, raw: string, group: SewingSource["members"][number]["group"]): Member | undefined => {
    const reversed = group === "outline" && /^reverse\s*\((.*)\)$/s.exec(raw);
    const item = selected(row, key, reversed ? reversed[1].trim() : raw, "piece", false, true)[0];
    if (!item) return;
    const piece = pieces.get(item.name);
    if (!piece) {
      // A declaration may exist without a resolved panel or fabric.
      // Keep the failure on this operand so its bank cannot become a subtotal.
      error(row, key, `「${raw}」の布「${item.name}」の型紙または生地を解決できません。`);
      return;
    }
    if (key === "root") rootPieces.set(row, piece);
    const panel = piece.panel.declaration;
    const name = item.field;
    if (!name || !panel.members.some(entry => entry.group === group && entry.name === name)) {
      error(row, key, `「${raw}」は ${panel.name} の ${group} にありません。`);
      return;
    }
    // An axis mark can be shared. Its exact position is known only after evaluation.
    const symmetric = !!arg(panel, "symmetry");
    const side = item.side ?? (symmetric ? row.side : undefined);
    if (side && !symmetric || symmetric && !side && group !== "marks") {
      error(row, key, `「${raw}」の左右指定が symmetry と一致しません。`, "ambiguous-sewing-side");
      return;
    }
    const result = { piece, name, side, reverse: !!reversed };
    if (group !== "marks" && row.source.operation !== "tuck") {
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
    const errors: Seam["bindingErrors"] = {};
    const bank = (key: "a" | "b") => {
      const offset = diagnostics.length;
      const path = sections(row, key);
      if (path.some(s => s.piece !== path[0].piece)) error(row, key, "片側の区間は同じ 1 枚の布に指定してください。");
      if (diagnostics.length > offset) errors[key] = diagnostics[offset].message;
      return path;
    };
    const a = bank("a"), b = bank("b");
    const matches: [Member, Member][] = [];
    const before = diagnostics.length;
    for (const pair of list(row, "match")) {
      const fields = pair.startsWith("(") && matchingDslDelimiter(pair, 0) === pair.length - 1
        ? operands(pair) : [];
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
    if (diagnostics.length > before) errors.match = diagnostics[before].message;
    seams.set(row.name, { ...row, a, b, matches, bend: arg(row.source, "bend"),
      ...(Object.keys(errors).length ? { bindingErrors: errors } : {}) });
  }
  if (!front) return;
  const plan: SewingAssembly = { source: header.source, front, pieces: [...pieces.values()], seams: [...seams.values()],
    chambers: [], unfilled: [], tucks: [], attachments: [], inserts: [], free: [], darts: [], diamonds: [], colors: [], textures: [] };
  const pairs = new Map<Piece, SewingAssembly["unfilled"][number]>();
  for (const row of rows) {
    if (row.source.operation !== "unfilled") continue;
    const parts = many(row, "parts");
    if (parts.length !== 2 || parts[0] === parts[1] || parts.some(p => p === front || pairs.has(p))) {
      error(row, "parts", "unfilled には主室に属さない別々の2枚を、前布、後ろ布の順で指定してください。");
      continue;
    }
    const pair = { ...row, parts };
    for (const p of parts) pairs.set(p, pair);
    plan.unfilled.push(pair);
  }
  // Bind each dart once, even when inserts precede their host.
  const darts = new Map<string, Dart>();
  for (const row of rows) {
    if (row.source.operation !== "dart") continue;
    const raw = arg(row.source, "diamond");
    if (raw !== undefined) {
      const diamond = member(row, "diamond", raw, "internal");
      if (diamond) plan.diamonds.push({ ...row, diamond });
      continue;
    }
    const before = diagnostics.length;
    const left = section(row, "left"), right = section(row, "right");
    if (left && right) {
      if (left.piece !== right.piece) error(row, "right", "ダーツの両脚は同じ布に指定してください。");
      const dart = { ...row, left, right };
      darts.set(row.name, dart);
      plan.darts.push(dart);
    } else {
      // Only inspection can use a partial pair. It cannot close the rim or host an insert.
      (plan.incompleteDarts ??= []).push({ ...row, left, right, bindingError: diagnostics[before].message });
    }
  }
  const roles = new Map<Piece, { owner: Row; fill: Fill }>();
  const mounts = new Set<Piece>();
  const role = (row: Row, piece: Piece, fill: Fill) => {
    if (roles.has(piece)) error(row, "fill", `${piece.name} の取付方法が重複または矛盾しています。`);
    roles.set(piece, { owner: row, fill });
  };
  role(header, front, "afterSewing");
  const flat = new Map<Piece, (Row & { root: Member })[]>();
  const folds = new Map<Row, Fold>();
  const bagRoots = new Map<Piece, { row: Row; seam: Seam; into: Seam | Dart }[]>();
  function refersToPiece(row: Row, raw: string) {
    const ref = sewingReference(raw);
    const receiver = namespace && ref && resolveSourceLexicalDeclaration(namespace, row.index, ref.path.segments[0]);
    return receiver?.kind === "resolved" && receiver.declaration.statement.kind === "sewing" &&
      receiver.declaration.statement.operation === "piece";
  }
  function insertHost(row: Row) {
    const raw = arg(row.source, "into") ?? "";
    if (refersToPiece(row, raw)) {
      if (!arg(row.source, "rangeMm")) error(row, "into", "内部の切り込みには rangeMm で取付範囲を指定してください。");
      return member(row, "into", raw, "internal");
    }
    const name = selected(row, "into", raw, "host")[0]?.name;
    return seams.get(name) ?? darts.get(name);
  }
  function foldedRoot(row: Row, target: string): Fold | undefined {
    const refs = matchingDslDelimiter(target, 0) === target.length - 1 ? operands(target) : [];
    if (refs.length !== 2) {
      error(row, "root", "肩口には折り位置から順に2本の縫い目を指定してください。");
      return;
    }
    const [first, second] = refs.map(ref => seam(row, "root", ref));
    if (!first || !second) return;
    for (const s of [first, second]) {
      if (!s.a.length || !s.b.length || s.a[0].piece !== s.b[0].piece) {
        error(row, "root", `肩口の ${s.name} は同じ布の2辺を縫い合わせてください。`);
        return;
      }
    }
    if (first.a[0].piece === second.a[0].piece) {
      error(row, "root", "肩口の2本の縫い目は別々の布に指定してください。");
      return;
    }
    return { fold: [first, second] };
  }
  for (const row of rows) {
    switch (row.source.operation) {
      case "tuck": {
        const before = diagnostics.length;
        const edge = section(row, "edge"), tip = mark(row, "tip"), layTo = mark(row, "layTo");
        const stack = list(row, "stack").flatMap(raw => member(row, "stack", raw, "marks") ?? []);
        if (!edge) break;
        if (tip && layTo && stack.length === 3) {
          if (pairs.get(edge.piece)?.parts[0] !== edge.piece || edge.reverse)
            error(row, "edge", "unfilled の前布の区間を指定してください。");
          if (plan.tucks.some(t => t.edge.piece === edge.piece))
            error(row, "edge", "前布のタックは1本までです。");
          for (const [key, items] of [["stack", stack], ["tip", [tip]], ["layTo", [layTo]]] as const) {
            if (items.some(m => m.piece !== edge.piece)) error(row, key, "合印は edge と同じ前布に指定してください。");
          }
          plan.tucks.push({ ...row, edge, stack, tip, layTo });
        }
        // A known edge still depends on the fold when a mark fails to bind.
        // Never measure its unfolded length as the finished seam length.
        if (diagnostics.length > before) {
          const key = sectionKey(edge);
          for (const sew of plan.seams) {
            for (const bank of ["a", "b"] as const) {
              if (sew[bank].some(m => sectionKey(m) === key))
                (sew.bindingErrors ??= {})[bank] ??= diagnostics[before].message;
            }
          }
        }
        break;
      }
      case "insert": {
        const before = diagnostics.length;
        const into = insertHost(row);
        const center = arg(row.source, "center") ? mark(row, "center") : undefined;
        if (center && into && !("piece" in into) && center.piece !== ("left" in into ? into.left.piece : into.a[0]?.piece))
          error(row, "center", "left" in into ? "取付先のダーツの合印を指定してください。" : "取付先の a 側にある合印を指定してください。");
        const raw = arg(row.source, "root") ?? "";
        const forward = raw.endsWith(")") ? forwardRootPrefix(raw) : undefined;
        const reversed = /^reverse\s*\((.*)\)$/s.exec(raw);
        const target = reversed ? reversed[1].trim() : raw;
        const root = forward ? seam(row, "root", raw.slice(forward.length, -1).trimEnd()) :
          target.startsWith("[") ? foldedRoot(row, target) :
          refersToPiece(row, target) ? section(row, "root") : seam(row, "root", target);
        if (!root || !into) {
          // Binding can fail after identifying a cut. Its other roots
          // still depend on the missing neighbour for their direction.
          const known = rootPieces.get(row);
          const cuts = known ? [known] : !root || "piece" in root ? [] :
            ("fold" in root ? root.fold : [root]).flatMap(s => [...s.a, ...s.b].map(m => m.piece));
          for (const cut of cuts)
            cut.insertError ??= diagnostics[before]?.message ?? row.name + " の取付先を確認してください。";
        } else {
          const half = arg(row.source, "halfFold");
          if (half && (half !== "@start" && half !== "@end" || !("a" in into) ||
              !("a" in root) || !pairs.has(root.a[0]?.piece)))
            error(row, "halfFold", "halfFold は unfilled を通常の縫い目に挟むときに @start または @end で指定してください。");
          const start = arg(row.source, "slitStart");
          if (start && (start !== "@boundary" || !("piece" in into)))
            error(row, "slitStart", "slitStart は切り込みの口を外周に置くときに @boundary を指定してください。");
          if ("piece" in root) {
            const roots = flat.get(root.piece) ?? [];
            roots.push({ ...row, root });
            flat.set(root.piece, roots);
          } else if ("piece" in into) {
            error(row, "root", "内部の切り込みには単布の根元を指定してください。");
          } else if ("fold" in root) {
            folds.set(row, root);
            for (const s of root.fold) role(row, s.a[0].piece, "beforeInsert");
          } else if (root.a.length && root.a[0].piece === root.b[0]?.piece) {
            error(row, "root", "取付方法が矛盾しています。袋の根元は表裏の別々の布を縫い合わせてください。");
          } else for (const path of [root.a, root.b]) {
            const piece = path[0]?.piece;
            if (!piece || pairs.has(piece)) continue;
            const roots = bagRoots.get(piece) ?? [];
            roots.push({ row, seam: root, into });
            bagRoots.set(piece, roots);
          }
          if ("a" in into && into.a.length) mounts.add(into.a[0].piece);
          plan.inserts.push({ ...row, root, into, center, bindingError: diagnostics[before]?.message,
            ...(forward || reversed ? { reverseRoot: !!reversed } : {}) });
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
  // The first insert identifies the mount on both cuts, regardless of
  // declaration order or which cut is bank a. Check actual joins at export.
  for (const [piece, roots] of bagRoots) {
    const [first, second] = roots;
    role(first.row, piece, "beforeInsert");
    if (!second) continue;
    const banks = roots.map(({ seam }) => seam.a[0]?.piece === piece ? seam.a : seam.b);
    if (roots.length !== 2 || first.seam === second.seam ||
        banks.some(bank => bank.length !== 1) || !adjacentSections(piece, banks.map(bank => bank[0])))
      error(second.row, "root", `${piece.name} の先詰め袋には隣り合う異なる2区間の縫い目を指定してください。`);
    if (!("a" in first.into) || !("a" in second.into) || first.into === second.into)
      error(second.row, "into", "先詰め袋の二つの根元には別々の sew を指定してください。");
  }
  const owners = new Map<Piece, Chamber>();
  for (const row of rows) {
    if (row.source.operation !== "chamber") continue;
    const parts = many(row, "parts");
    if (parts.some(p => pairs.has(p))) {
      error(row, "parts", "unfilled の布を加圧できません。");
      continue;
    }
    // Distinct mounts can share a fill time, but not a chamber.
    const rolesInChamber = parts.map(p => roles.get(p)).filter(r => r !== undefined);
    const inferred = new Set(rolesInChamber.map(r => r.owner));
    const fill = rolesInChamber[0]?.fill;
    const explicit = arg(row.source, "fill");
    if (inferred.size !== 1 || !fill || explicit && explicit !== `@${fill}`) {
      error(row, "fill", "正面の布・挟み込み・外付けの関係と綿を詰める順序を確認してください。", "invalid-sewing-fill");
      continue;
    }
    const pressurePa = arg(row.source, "pressurePa") ?? "";
    const foldedRoot = folds.get(rolesInChamber[0].owner);
    if (foldedRoot && (parts.length !== 2 || foldedRoot.fold.some(s => !parts.includes(s.a[0].piece))))
      error(row, "parts", "肩口を折る袋の室には、指定した2枚だけを含めてください。");
    const chamber: Chamber = { ...row, parts, fill, pressurePa, foldedRoot };
    if (parts.some(p => bagRoots.get(p)?.length === 2)) {
      if (parts.length !== 2 || parts.some(p => bagRoots.get(p)?.length !== 2))
        error(row, "parts", "二つの根元を同じ袋の表裏2枚に指定してください。");
      chamber.splitRoot = true;
    }
    for (const piece of parts) {
      if (flat.has(piece) || owners.has(piece)) error(row, "parts", `${piece.name} は平たい布か、すでに別の室に含まれています。`, "invalid-sewing-chamber");
      owners.set(piece, chamber);
    }
    plan.chambers.push(chamber);
  }
  // A second root, an unfilled pair or the chamber itself may be declared later.
  for (const item of plan.inserts) {
    if (item.reverseRoot !== false) continue;
    const { root, into } = item;
    const bag = "a" in root && owners.get(root.a[0]?.piece);
    if (!bag || bag.fill !== "beforeInsert" || bag.parts.length !== 2 || bag.splitRoot || bag.foldedRoot ||
        !("a" in into) || owners.get(into.a[0]?.piece)?.fill !== "afterSewing") {
      const reason = "forward は主室の縫い目に挟む先詰め袋の直線の根元1本にだけ指定できます。";
      error(item, "root", reason);
      item.bindingError ??= reason;
    }
  }
  for (const pair of plan.unfilled) {
    if (pair.parts.some(p => roles.has(p) || flat.has(p)))
      error(pair, "parts", "unfilled の2枚は縫い合わせた根元で挟み込んでください。");
    const roots = plan.inserts.flatMap(({ root }) => "a" in root && pairs.get(root.a[0]?.piece) === pair ? [root] : []);
    if (!roots.length || roots.length > 2 || new Set(roots).size !== roots.length)
      error(pair, "parts", "unfilled の根元には異なる1本か2本の縫い目を指定してください。");
    const half = plan.inserts.find(({ source, root }) =>
      arg(source, "halfFold") && "a" in root && roots.includes(root));
    if (half && (roots.length !== 1 || plan.tucks.some(t => t.edge.piece === pair.parts[0])))
      error(half, "halfFold", "halfFold はタックのない根元1本だけに指定してください。");
    for (const t of plan.tucks) {
      if (t.edge.piece !== pair.parts[0]) continue;
      if (!roots.some(s => [...s.a, ...s.b].some(m => sectionKey(m) === sectionKey(t.edge))))
        error(t, "edge", "タックは挟み込む根元の区間に指定してください。");
    }
  }
  for (const piece of plan.pieces) {
    if (!owners.has(piece) && !flat.has(piece) && !pairs.has(piece)) error(piece, "panel", "布を chamber の parts に追加してください。", "missing-sewing-chamber");
    const panel = piece.panel.declaration;
    for (const entry of panel.members) {
      if (entry.group !== "outline") continue;
      for (const side of arg(panel, "symmetry") ? sides : [undefined]) {
        const id = sectionKey({ piece, name: entry.name, side, reverse: false });
        if (!used.has(id)) {
          const reason = `区間「${id}」に縫い目または自由端が必要です。`;
          error(piece, "panel", reason, "unassigned-sewing-section");
          // Even the receiver name may be absent mid-edit. An unbound
          // edge can be the neighbour that determines this cut's travel.
          if (flat.has(piece)) piece.insertError ??= reason;
        }
      }
    }
  }
  for (const row of plan.inserts) {
    if ("piece" in row.into && owners.get(row.into.piece)?.fill !== "afterSewing")
      error(row, "into", "切り込みは主室の布の内部線を指定してください。");
    if ("left" in row.into && owners.get(row.into.left.piece)?.fill !== "afterSewing")
      error(row, "into", "取付先には主室の外周ダーツを指定してください。");
  }
  for (const piece of mounts) {
    if (owners.get(piece)?.fill !== "afterSewing") error(piece, "panel", "取付先には主室の布が必要です。");
  }
  for (const item of plan.free) if (!flat.has(item.piece)) error(item.piece, "panel", "加圧する布に自由端は指定できません。");
  for (const row of plan.diamonds) {
    if (owners.get(row.diamond.piece)?.fill !== "afterSewing")
      error(row, "diamond", "ひし形ダーツは主室の布に指定してください。");
  }
  // Classify after expanding all rows. A dart or centre seam can follow the inserts.
  for (const { left } of plan.darts) if (flat.has(left.piece)) left.piece.shapedInsert = true;
  for (const item of seams.values()) {
    if (!item.a.length || !item.b.length) continue;
    const a = item.a[0].piece, b = item.b[0].piece;
    if (a === b && flat.has(a)) {
      a.shapedInsert = true;
      continue;
    }
    if (pairs.has(a) || pairs.has(b)) {
      if (a === b || pairs.get(a) !== pairs.get(b))
        error(item, "b", "unfilled は同じ組の前布と後ろ布を縫い合わせてください。");
      item.bend ??= "0";
      continue;
    }
    const owner = owners.get(a);
    if (!owner || owner !== owners.get(b)) error(item, "b", "同じ室の布同士、または同じ単布の区間同士を縫い合わせてください。");
    if (owner?.fill === "beforeInsert") item.bend ??= "0";
  }
  const withFreeEdge = new Set(plan.free.map(item => item.piece));
  for (const [piece, roots] of flat) {
    if (!withFreeEdge.has(piece))
      error(roots[0], "root", `${piece.name} は単布です。自由端を残してください。`);
    if (!piece.shapedInsert && roots.length > 1) {
      if (roots.length !== 2 || !adjacentSections(piece, roots.map(r => r.root)))
        error(roots[1], "root", "同じ布の根元を複数挟み込むには隣り合う2区間を指定してください。");
      else piece.pairedInsert = true;
    }
  }
  return plan;
}
