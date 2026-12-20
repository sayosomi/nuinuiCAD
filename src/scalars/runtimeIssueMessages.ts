// Shared evaluator issue messages for runtime diagnostics. TypeScript and
// Rust use the same known codes; unknown codes still produce a message.
import type { CadElement } from "../types/geometry";
import type { ScalarEvaluationErrorContext } from "@nuinuicad/nui-language";

const RUNTIME_ISSUE_MESSAGES: Readonly<Record<string, string>> = {
  "poisoned-binding": "評価に失敗し無効化されています。",
  "evaluation-binding-unavailable": "参照先のbindingを解決できません。",
  "evaluation-runtime-value-type-mismatch": "値の型が宣言と一致しません。",
  "evaluation-binding-cycle-guard": "循環参照が検出されました。",
  "evaluation-divide-by-zero": "0での除算が発生しました。",
  "evaluation-remainder-by-zero": "0での剰余が発生しました。",
  "evaluation-invalid-builtin-argument": "組み込み関数の引数が不正です。",
  "evaluation-geometry-builtin-unavailable": "組み込み関数のgeometry引数を評価できません。参照先のgeometryが有効で、正常に評価済みか確認してください。",
  "evaluation-geometry-builtin-disabled": "組み込み関数のgeometry引数がdisabledのため利用できません。",
  "evaluation-path-distance-invalid-source": "pathDistanceのpathまたはpointが非有限、退化、または連続した有効なパスではありません。入力geometryを確認してください。",
  "evaluation-path-distance-off-source-point1": "pathDistanceのpoint1はpath上にありません。参照する評価済み形状と点の座標を確認してください。",
  "evaluation-path-distance-off-source-point2": "pathDistanceのpoint2はpath上にありません。参照する評価済み形状と点の座標を確認してください。",
  "evaluation-path-distance-ambiguous-station-point1": "pathDistanceのpoint1はpath上の複数の通過位置に一致します。交差・折り返し以外の一意な点を指定してください。",
  "evaluation-path-distance-ambiguous-station-point2": "pathDistanceのpoint2はpath上の複数の通過位置に一致します。交差・折り返し以外の一意な点を指定してください。",
  "evaluation-tangent-angle-invalid-source": "tangentAngleのpathまたはpointが非有限、退化、または有効な図形ではありません。入力図形を確認してください。",
  "evaluation-tangent-angle-off-source": "tangentAngleのpointは評価済みのpath上にありません。延長上の点ではなく、path上の点を指定してください。",
  "evaluation-tangent-angle-ambiguous-station": "tangentAngleのpointは複数の通過位置に一致します。path上で一度だけ通る点を指定してください。",
  "evaluation-tangent-angle-unsupported-segments": "tangentAngleはこの区間構成または照会位置に対応していません。",
  "evaluation-tangent-angle-unsupported-membership": "点の通過位置または進行方向の一致を正確に確認できませんでした。",
  "evaluation-tangent-angle-ambiguous-direction": "この位置に入る方向と出る方向が異なるため、接線角度は一つに定まりません。",
  "evaluation-tangent-angle-unsupported-stationary": "指定位置では第一微分がゼロ、または丸め誤差と区別できません。tangentAngleが対応する、方向が明確な位置を指定してください。",
  "evaluation-zero-length-line": "lineDistanceでは長さ0のlineを利用できません。",
  "evaluation-geometry-endpoint-tangent-unavailable": "lineAngleのendpoint tangentを有限な角度として評価できません。",
  "evaluation-sqrt-negative-input": "sqrtの引数は0以上である必要があります。",
  "evaluation-round-to-non-positive-step": "roundToのstepは0より大きい必要があります。",
  "evaluation-is-close-negative-tolerance": "isCloseのtoleranceは0以上である必要があります。",
  "evaluation-tan-odd-multiple-of-90": "tanは90°+180°×nでは定義できません。別の角度を指定してください。",
  "evaluation-asin-out-of-range": "asinの引数は-1以上1以下である必要があります。",
  "evaluation-acos-out-of-range": "acosの引数は-1以上1以下である必要があります。",
  "evaluation-non-finite-result": "計算結果が数値として不正です。",
  "evaluation-static-type-null": "型を確定できませんでした。",
  "evaluation-numeric-adapter-failure": "数値の評価に失敗しました。",
  "evaluation-geometry-property-unavailable": "要素プロパティはこの位置では評価できません。参照先が前方にあり、有効で、正常に評価済みか確認してください。"
};

export const runtimeIssueMessage = (
  issueCode: string,
  context?: ScalarEvaluationErrorContext,
  elements?: readonly CadElement[]
): string => {
  if (issueCode === "evaluation-geometry-builtin-disabled" && context?.kind === "geometryBuiltinTarget") {
    const target = elements?.find((element) => element.id === context.targetElementId);
    const base = target?.name && target.name.trim().length > 0 ? target.name : context.targetElementId;
    const displayTarget = context.pointKey !== undefined ? `${base}.${context.pointKey}` : base;
    const repairAction = context.pointKey !== undefined ? `「${base}」を評価ONに` : "評価ONに";
    return `「${displayTarget}」は評価OFFのためgeometry引数として利用できません。${repairAction}するか、参照先を変更してください。`;
  }
  return RUNTIME_ISSUE_MESSAGES[issueCode] ?? "実行時エラーが発生しました。";
};
