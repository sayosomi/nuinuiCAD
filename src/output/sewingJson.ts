import {
  bindingIdForStableStatementId, createNuiDiagnosticSourceProjection, parseDslSourceReference,
  resolveSourceLexicalPath, resolveTransformationStageSelection,
  scanCallArgs, scanScalarSourceLiteral, type DslStatement
} from "@nuinuicad/nui-language";
import type { LastGoodDslDocument } from "@nuinuicad/nui-language/document";
import type { EvaluationResult } from "../geometry/evaluationTypes";
import { runtimeDrawableAtStage } from "../geometry/runtimeDrawablePublication";
import { runtimeIssueMessage } from "../scalars/runtimeIssueMessages";
import { sewingOutline } from "./sewingOutline";

type Source = Extract<DslStatement, { kind: "sewing" }>;
const attr = (source: Source, key: string) => source.attrs.find(a => a.key === key)?.value;

// Escape the prefix itself as well, so an authored ASCII name can never
// collide with the encoding of a non-ASCII name.
function id(name: string) {
  if (/^[A-Za-z_][A-Za-z0-9._-]*$/.test(name) && !name.startsWith("_u_")) return name;
  return "_u_" + Array.from(name, c => c.codePointAt(0)!.toString(16)).join("_");
}

function validField(key: string, n: number) {
  if (!Number.isFinite(n)) return false;
  if (key === "pitchMm") return n >= 0.1 && n <= 100;
  if (key === "roughness") return n >= 0 && n <= 1;
  if (key === "bend" || key === "toleranceMm") return n >= 0;
  return key === "weftDeg" || n > 0;
}

function sewingValues(doc: LastGoodDslDocument, result: EvaluationResult) {
  const where = (source: Source, key?: string) => {
    const span = (key && source.payloadPhysicalSpans?.[key]) || source.namePhysicalSpan || source.physicalSpan;
    const start = createNuiDiagnosticSourceProjection(doc.spans.sourceMap.source)
      .fromOffsets(span.segments[0] ?? source.documentRange)?.start;
    const line = start ? start.line + 1 : source.line;
    return line + " 行目 " + source.name;
  };
  const declaration = (source: Source, value: string, key: string) => {
    const index = doc.statements.indexOf(source);
    const ref = parseDslSourceReference(value);
    if (index >= 0 && doc.sourceLexicalNamespace && ref.kind === "valid" &&
        !ref.reference.property && !ref.reference.occurrenceRange && !ref.reference.postfix?.length) {
      const found = resolveSourceLexicalPath(doc.sourceLexicalNamespace, index, ref.reference.path);
      if (found.kind === "resolved") return found.declaration;
    }
    throw new Error(where(source, key) + " から「" + value + "」を参照できません。現在は同一ファイル内の直接参照が必要です。");
  };
  function number(source: Source, value: string, key: string) {
    const negative = value.startsWith("-");
    const literal = scanScalarSourceLiteral(negative ? value.slice(1).trim() : value, true);
    if (literal?.kind === "number") return negative ? -literal.value : literal.value;
    const target = declaration(source, value, key);
    const scalar = result.computedScalarBindings?.get(bindingIdForStableStatementId(target.statementId));
    if (target.statement.kind === "typedDeclaration" && scalar?.status === "ok" && scalar.value.kind === "number") {
      return scalar.value.value;
    }
    throw new Error(where(source, key) + " の「" + value + "」には数値または数値の const を指定してください。");
  }
  function field(source: Source, key: string, fallback?: number) {
    const raw = attr(source, key);
    const n = raw === undefined ? fallback : number(source, raw, key);
    if (n === undefined || !validField(key, n)) {
      throw new Error(where(source, key) + " の " + key + " が範囲外です。");
    }
    return n;
  }
  function rgb(source: Source) {
    const raw = attr(source, "linearRGB") ?? "";
    const scan = scanCallArgs(raw, { start: 1, end: raw.length - 1 });
    if (raw.startsWith("(") && raw.endsWith(")") && !scan.errors.length &&
        scan.args.length === 3 && scan.args.every(a => !a.key)) {
      const channels = scan.args.map(a => number(source, a.value, "linearRGB"));
      if (channels.every(c => c >= 0 && c <= 1)) return channels;
    }
    throw new Error(where(source, "linearRGB") + " の linearRGB は 0～1 の数値 3 個を (R, G, B) と指定してください。");
  }
  function edge(panel: Source, member: Source["members"][number]) {
    const target = declaration(panel, member.value, "outline");
    const key = doc.statementMap.elementIdByStatementIndex.get(target.statementIndex);
    // A panel captures each drawable at its own use site.
    const geometry = key && runtimeDrawableAtStage(result, key, resolveTransformationStageSelection({
      ownerId: key, members: [], useStatementIndex: doc.statements.indexOf(panel),
      recipes: doc.runtimeTransformationRecipes ?? doc.transformationRecipes ?? []
    }).stagePath);
    if (!geometry || (geometry.kind !== "line" && geometry.kind !== "arcLine")) {
      throw new Error(where(panel, "outline") + "." + member.name + " は評価済みの直線または円弧を指定してください。");
    }
    return { id: id(member.name), geometry };
  }
  return { field, rgb, edge, where };
}

/** Build a self-contained 0.1 document from one canonical compilation and its
 * production evaluation. Reject unsupported sewing features before any write. */
export function planSewingJson(doc: LastGoodDslDocument, result: EvaluationResult) {
  const error = [...doc.diagnostics, ...doc.bindingIssueDiagnostics ?? []].find(d => d.severity === "error");
  if (error) throw new Error(error.line + ": " + error.message);
  const drawing = result.errors[0];
  const immutable = result.geometryValueErrors?.[0];
  if (drawing || immutable) {
    const info = drawing ? doc.statementMap.byElementId.get(drawing.elementId)
      : doc.statementMap.statementRangeById.get(immutable!.occurrence.sourceStatementId);
    const location = info ? info.line + " 行目 " : "";
    throw new Error(location + (drawing?.message ?? immutable!.message));
  }
  for (const [id, scalar] of result.computedScalarBindings ?? []) {
    if (scalar.status !== "error") continue;
    const decl = doc.sourceLexicalNamespace?.allDeclarations.find(d => bindingIdForStableStatementId(d.statementId) === id);
    const location = decl ? decl.statement.line + " 行目 " + decl.name + " " : "";
    throw new Error(location + runtimeIssueMessage(scalar.issueCode));
  }
  const plans = doc.sewingAssemblies ?? [];
  if (plans.length !== 1) throw new Error("出力する assembly を 1 件指定してください。");
  const plan = plans[0];
  const { pieces, front, chambers } = plan;
  const { field, rgb, edge, where } = sewingValues(doc, result);
  const panel = front.panel.declaration;
  const cloth = front.fabric.declaration;
  if (pieces.length !== 2 || pieces.some(p => p.panel.declaration !== panel || p.fabric.declaration !== cloth ||
      p.panel.instanceId || p.side || attr(p.source, "facing")) || !doc.statements.includes(cloth) ||
      attr(panel, "symmetry") || attr(panel, "marks") || chambers.length !== 1 || chambers[0].parts.length !== 2 ||
      plan.darts.length || plan.inserts.length || plan.attachments.length || plan.free.length || plan.textures.length) {
    throw new Error(where(plan.source) + " について、現在は同じ panel と fabric で作る 2 枚の袋に対応しています。左右展開・合印・ダーツ・取付・模様は未対応です。");
  }
  const pitchMm = field(plan.source, "pitchMm", 4);
  const edges = panel.members.map(m => edge(panel, m));
  let outline;
  try {
    outline = sewingOutline(edges, pitchMm);
  } catch (error) {
    if (!(error instanceof Error)) throw error;
    throw new Error(where(panel, "outline") + " の輪郭　" + error.message, { cause: error });
  }
  const fabric = {
    weftStiffness: field(cloth, "weftStiffness"), warpStiffness: field(cloth, "warpStiffness"),
    shearStiffness: field(cloth, "shearStiffness"), bend: field(cloth, "bend"),
    densityKgM2: field(cloth, "densityKgM2"), roughness: field(cloth, "roughness")
  };
  const surfaces = pieces.map(piece => {
    const colors = plan.colors.filter(c => c.targets.includes(piece));
    if (colors.length > 1) throw new Error(where(piece.source) + " の color が重複しています。");
    const linearRGB = colors.length ? rgb(colors[0].source) : [1, 1, 1];
    return [id(piece.name), { fabric: id(cloth.name), weftDeg: field(cloth, "weftDeg"), linearRGB, outline }] as const;
  });
  const seams = plan.seams.map(({ name, a, b, source }) => {
    // The two cuts share the same panel. Matching section identities fix
    // both endpoints. If one traversal is explicit the other follows it.
    if (a.length !== 1 || b.length !== 1 || a[0].piece === b[0].piece || a[0].name !== b[0].name ||
        attr(source, "match") || !["@none", "@stretchShorter"].includes(attr(source, "ease") ?? "@none")) {
      throw new Error(where(source, "a") + " は表裏の同じ 1 区間ずつを指定してください。");
    }
    const sections = [{ id: id(a[0].name), reverse: a[0].reverse || b[0].reverse }];
    return [id(name), {
      a: { piece: id(a[0].piece.name), sections }, b: { piece: id(b[0].piece.name), sections },
      matchMm: [], toleranceMm: field(source, "toleranceMm", 0.2), bend: field(source, "bend", fabric.bend),
      ease: attr(source, "ease") === "@stretchShorter" ? "stretchShorter" : "none"
    }] as const;
  });
  const chamber = chambers[0];
  return {
    format: "nuinuiCAD.sewing", version: "0.1", name: plan.source.name,
    units: { length: "mm", angle: "deg", pressure: "Pa", yAxis: "up" }, front: id(front.name),
    fabrics: { [id(cloth.name)]: fabric }, pieces: Object.fromEntries(surfaces),
    darts: {}, seams: Object.fromEntries(seams), inserts: {}, free: [], attachments: {},
    chambers: { [id(chamber.name)]: {
      pieces: chamber.parts.map(p => id(p.name)), pressurePa: field(chamber.source, "pressurePa"), fill: chamber.fill
    } },
    simulation: { profile: "newton-style3d-1", pitchMm }, images: {}
  };
}
