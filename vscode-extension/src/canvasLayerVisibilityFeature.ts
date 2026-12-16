import { compileDslLayerVisibilityCandidate, isDslNamedLayerVisibilityName, planDslLayerVisibilityOperation, resolveDslLocalPublicLayerResetTarget, type CompiledDslDocument,
  type DslLayerVisibilityEditTarget, type DslLayerVisibilitySourceEdit } from "@nuinuicad/nui-language";
import type { VscodeCanvasLayerVisibilityEdit } from "../../src/vscode/canvasLayerVisibilityProtocol";

type CheckedLayerSourceAuthority = {
  compiled: CompiledDslDocument;
  sourceRevision: number;
  graphRevision?: number;
  isCurrent: () => boolean;
  savedDependenciesAreCurrent: () => Promise<boolean>;
};

type LayerEditPort = {
  documentUri: string;
  documentVersion: number;
  sourceText: string;
  authority: CheckedLayerSourceAuthority;
  isCurrent: () => boolean;
  apply: (edits: readonly DslLayerVisibilitySourceEdit[], expectedSource: string) => Promise<boolean>;
};

const validTarget = (target: DslLayerVisibilityEditTarget) =>
  Boolean(target && (target.kind === "default" ||
    target.kind === "name" && typeof target.name === "string" && isDslNamedLayerVisibilityName(target.name) ||
    target.kind === "declaration" && typeof target.statementId === "string" ||
    target.kind === "public" && typeof target.reference === "string" && typeof target.layerStatementId === "string" &&
      Array.isArray(target.instancePath) && target.instancePath.every(part => typeof part === "string")));

export const applyCanvasLayerVisibilityEdit = async (
  message: VscodeCanvasLayerVisibilityEdit, source: LayerEditPort
): Promise<boolean> => {
  const { authority } = source;
  let operation = message.operation;
  if (message.documentUri !== source.documentUri || message.documentVersion !== source.documentVersion ||
      (message.normalizedSource !== undefined && message.normalizedSource !== source.sourceText.replace(/\r\n/g, "\n")) ||
      (authority.graphRevision !== undefined && message.graphRevision !== authority.graphRevision) ||
      (message.sourceRevision !== authority.sourceRevision &&
        (authority.graphRevision !== undefined || message.normalizedSource === undefined)) || !operation ||
      typeof operation.visible !== "boolean" || !Array.isArray(operation.targets) || !operation.targets.length ||
      operation.targets.length > 1000 || !operation.targets.every(validTarget) ||
      !source.isCurrent() || !authority.isCurrent()) return false;
  const hasNameTarget = operation.targets.some(target => target.kind === "name");
  if (hasNameTarget && (operation.targets.length !== 1 || message.localPublicResetWitness !== undefined ||
      message.graphRevision !== authority.graphRevision ||
      (operation.resetToDefault !== undefined && typeof operation.resetToDefault !== "boolean"))) return false;
  try {
    if (!await authority.savedDependenciesAreCurrent() || !source.isCurrent() || !authority.isCurrent()) return false;
    if (message.localPublicResetWitness !== undefined) {
      const target = operation.targets[0];
      if (authority.graphRevision !== undefined || message.graphRevision !== undefined ||
          message.normalizedSource === undefined || operation.resetToDefault !== true || operation.visible !== true ||
          operation.targets.length !== 1 || target?.kind !== "public") return false;
      const resolved = resolveDslLocalPublicLayerResetTarget(authority.compiled, target, message.localPublicResetWitness);
      if (!resolved) return false;
      operation = { ...operation, targets: [resolved] };
    }
    const plan = planDslLayerVisibilityOperation({
      sourceText: source.sourceText, sourceRevision: authority.sourceRevision, compiled: authority.compiled, operation
    });
    if (!plan || !await compileDslLayerVisibilityCandidate(plan.sourceText, authority.compiled, {
      priorSourceText: source.sourceText, operation
    })) return false;
    if (!await authority.savedDependenciesAreCurrent() || !source.isCurrent() || !authority.isCurrent()) return false;
    return await source.apply(plan.edits, plan.sourceText);
  } catch {
    return false;
  }
};
