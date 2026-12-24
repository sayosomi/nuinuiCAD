import type {
  ModuleArgumentSemantic,ModuleGeometryReferenceSemantic,ModuleGeometryValueExpressionSemantic,ModuleScalarExpressionSemantic
} from "./moduleSemanticTypes";

export type ModuleGeometryOccurrenceInput = {
  span?: { start: number; end: number };
  nameSpan?: { start: number; end: number };
  elementNameSpan?: { start: number; end: number };
  propertySpan?: { start: number; end: number };
  target: unknown;
};

export const addModuleGeometryValueExpressionOccurrences = (
  expression: ModuleGeometryValueExpressionSemantic,
  addGeometry: (reference: ModuleGeometryOccurrenceInput) => void,
  addScalarReferences?: (scalar: ModuleScalarExpressionSemantic) => void,
  addCollectionReference?: (collection: Extract<ModuleArgumentSemantic, { kind: "collection" }>) => void
) => {
  const addScalar = (scalar: ModuleScalarExpressionSemantic | null) => {
    if (scalar) addScalarReferences?.(scalar);
    for (const property of scalar?.geometryProperties ?? []) addGeometry(property);
    for (const argument of scalar?.geometryBuiltinArguments ?? []) addGeometry(argument.reference);
  };
  const visitConstruction = (value: unknown): void => {
    if (value === null || typeof value !== "object") return;
    if (Array.isArray(value)) {
      for (const child of value) visitConstruction(child);
      return;
    }
    if ("expectedGeometryKind" in value && "resolution" in value && "span" in value) {
      addGeometry(value as ModuleGeometryReferenceSemantic);
      return;
    }
    if ("ast" in value && "geometryProperties" in value) {
      addScalar(value as ModuleScalarExpressionSemantic);
      return;
    }
    if ("kind" in value && value.kind === "collection" && "targetValueId" in value) {
      addCollectionReference?.(value as Extract<ModuleArgumentSemantic, { kind: "collection" }>);
      return;
    }
    for (const child of Object.values(value)) visitConstruction(child);
  };
  const visit = (current: ModuleGeometryValueExpressionSemantic): void => {
    if (current.kind === "reference") {
      addGeometry(current.reference);
      return;
    }
    if (current.kind === "construction") {
      visitConstruction(current.construction);
      return;
    }
    if (current.kind === "if") {
      addScalar(current.condition);
      if (current.thenBranch) visit(current.thenBranch);
      if (current.elseBranch) visit(current.elseBranch);
      return;
    }
    if (current.kind === "none") return;
    if (current.kind === "coalesce") {
      visit(current.left);
      visit(current.right);
      return;
    }
    addScalar(current.scrutinee);
    for (const arm of current.arms) if (arm.expression) visit(arm.expression);
  };
  visit(expression);
};

