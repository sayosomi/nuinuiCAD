import type {
  CadElement,
  ElementId,
  NumericValue,
  PointAnchor
} from "../types/geometry";

/** A resolved header selector.  The source spelling is retained for
 * canonical serialization; runtime identity is carried separately. */
export type TransformationTargetSelector = {
  source: string;
  canonical: string;
  ownerId: ElementId;
  /** The immutable checkpoint selected by this target. `[]` means the root
   * recipe, while `base` selects the built-in base snapshot. */
  stagePath: readonly string[];
  occurrenceIndex?: string;
  endpointKey?: "start" | "end";
};

export type TransformationOperation =
  | { kind: "edge"; intersectionIndex: NumericValue }
  | { kind: "extend"; point: PointAnchor }
  | {
      kind: "move";
      startPoint: PointAnchor;
      /** When absent, use the evaluated start point as the destination. */
      endPoint?: PointAnchor;
      scale: NumericValue;
      angleDeg: NumericValue;
      mirrorX: boolean;
    }
  | { kind: "mirrorMove"; axisPoint1: PointAnchor; axisPoint2: PointAnchor }
  | { kind: "reverse" };

/** Host-neutral compiled representation of one declarative transformation
 * clause. Targets and recipe ownership are explicit and never encoded as
 * mutable ordering or as ordinary user call arguments. */
export type TransformationRecipe = {
  id: string;
  sourceStatementIndex: number;
  sourceStatementId?: string;
  construction: "edge" | "extend" | "move" | "mirrorMove" | "reverse";
  targets: readonly TransformationTargetSelector[];
  /** Primary branch path; coupled clauses retain per-target paths above. */
  recipeOwnerPath: readonly string[];
  stageName: string | null;
  enabled: boolean;
  operation: TransformationOperation;
  /** Runtime-only ordering for a concrete Module instance. Authored source
   * order remains sourceStatementIndex; this field is never serialized. */
  runtimeSourceOrder?: number;
  /** Runtime-only Module identity used when attaching per-instance scalar
   * products to this recipe. */
  runtimeInstancePath?: readonly string[];
  /** Enclosing authored conditions, outermost first, lowered to this
   * instance's controller templates. Loop frames remap them at runtime. */
  runtimeConditionalGuards?: readonly { controllerId: ElementId; branch: "then" | "else" }[];
};

/** The compiler-owned interpretation of the dotted member suffix on a
 * geometry reference.  The source parser intentionally keeps the suffix as
 * text; this is the semantic split shared by scalar/property lowering and
 * transformation lowering. */
export type TransformationStageSelection = {
  stagePath: readonly string[];
  propertyPath: readonly string[];
};

/** A source-resolved named checkpoint, before its Module recipe has been
 * lowered for a concrete instance. `stagePath` is the full named path. */
export type TransformationStageDeclaration = {
  ownerId: ElementId;
  stagePath: readonly string[];
  occurrenceIndex?: string;
};

/** Anonymous compiler prefix identity; never a source-language member. */
export const transformationPrefixName = (statementIndex: number) => `$prefix:${statementIndex}`;

export const resolveTransformationStageSelection = ({
  ownerId,
  members,
  recipes,
  stageDeclarations,
  useStatementIndex
}: {
  ownerId: ElementId;
  members: readonly string[];
  recipes: readonly TransformationRecipe[];
  stageDeclarations?: readonly TransformationStageDeclaration[];
  occurrenceIndex?: string;
  useStatementIndex: number;
}): TransformationStageSelection => {
  if (members[0] === "input") return { stagePath: ["input"], propertyPath: members.slice(1) };
  const ownerRecipes = recipes.filter(recipe => recipe.targets.some(target => target.ownerId === ownerId));
  const ownerDeclarations = (stageDeclarations ?? []).filter(declaration => declaration.ownerId === ownerId);
  if (ownerRecipes.length === 0 && ownerDeclarations.length === 0) return { stagePath: ["final"], propertyPath: members };
  const preceding = precedingTransformationRecipe(ownerRecipes,useStatementIndex);
  const declarations = (stageDeclarations ?? []).filter((declaration) =>
    declaration.ownerId === ownerId &&
    Number(declaration.stagePath[0]?.slice("$prefix:".length)) < useStatementIndex
  );
  const declared = declarations.at(-1);
  return {
    stagePath: preceding ? [transformationPrefixName(preceding.sourceStatementIndex)]
      : declared?.stagePath ?? ["base"],
    propertyPath: members
  };
};

/** The anonymous authored stage name is local to a definition. A child
 * snapshot needs a distinct runtime key only when its caller edge would
 * publish the same stage name for the same materialized owner. */
export const collidingChildRootStage = (
  recipe: TransformationRecipe,
  ownerId: ElementId,
  recipes: readonly TransformationRecipe[]
): string | undefined => {
  const child = recipe.runtimeInstancePath;
  if (!recipe.stageName || !child || child.length < 2 ||
      !recipe.targets.some(target => target.ownerId === ownerId && target.stagePath.length === 0 && target.occurrenceIndex === undefined)) return;
  const collision = recipes.some(caller => {
    const path = caller.runtimeInstancePath;
    return caller.construction === "edge" && caller.stageName === recipe.stageName &&
      path?.length === child.length - 1 && path.every((part, index) => part === child[index]) &&
      caller.targets.some(target => target.ownerId === ownerId && target.stagePath.length === 0 && target.occurrenceIndex === undefined);
  });
  return collision ? `$recipe-prefix:${recipe.id}` : undefined;
};

/** Canonical ordered owner groups are a compile-time aid, not runtime state. */
export const transformationRecipesByOwner=(recipes:readonly TransformationRecipe[])=>{
  const result=new Map<ElementId,TransformationRecipe[]>();
  for(const recipe of recipes)for(const ownerId of new Set(recipe.targets.map(target=>target.ownerId))){
    const list=result.get(ownerId)??[];
    list.push(recipe);result.set(ownerId,list);
  }
  return result;
};

const finiteCoordinate=(anchor:PointAnchor|undefined):boolean=>
  anchor?.mode==="coordinate"&&typeof anchor.x==="number"&&Number.isFinite(anchor.x)&&typeof anchor.y==="number"&&Number.isFinite(anchor.y);

/** Initial direct public line read contract: ordinary one-owner literal
 * translations only. Other recipe families retain their existing lowering. */
export const ordinaryDirectLineTranslationRecipe=(recipe:TransformationRecipe,ownerId:ElementId):boolean=>
  recipe.construction==="move"&&recipe.enabled&&recipe.operation.kind==="move"&&
  recipe.targets.length===1&&recipe.targets[0]!.ownerId===ownerId&&recipe.targets[0]!.stagePath.length===0&&
  recipe.targets[0]!.occurrenceIndex===undefined&&recipe.targets[0]!.endpointKey===undefined&&
  recipe.recipeOwnerPath.length===0&&(!recipe.runtimeConditionalGuards?.length)&&
  (recipe.runtimeInstancePath===undefined||recipe.runtimeInstancePath.length===1)&&
  recipe.stageName===transformationPrefixName(recipe.sourceStatementIndex)&&
  finiteCoordinate(recipe.operation.startPoint)&&finiteCoordinate(recipe.operation.endPoint)&&
  recipe.operation.scale===1&&recipe.operation.angleDeg===0&&recipe.operation.mirrorX===false;

/** Reuse the existing anonymous recipe-id publication for an ordinary caller
 * translation colliding with its direct child's own stage. Both participants
 * require an independent checkpoint; raw authored stage names are local. */
export const collisionSafeRootRecipeStage=(recipe:TransformationRecipe,ownerId:ElementId,ownerRecipes:readonly TransformationRecipe[], admitDirectRootCollision=true):string|undefined=>{
  const existing=collidingChildRootStage(recipe,ownerId,ownerRecipes);
  if(existing)return existing;
  if(!admitDirectRootCollision||!ordinaryDirectLineTranslationRecipe(recipe,ownerId)||ownerRecipes.some(candidate=>!ordinaryDirectLineTranslationRecipe(candidate,ownerId)))return undefined;
  const caller=recipe.runtimeInstancePath===undefined;
  return ownerRecipes.some(other=>other!==recipe&&other.id!==recipe.id&&other.stageName===recipe.stageName&&
    ordinaryDirectLineTranslationRecipe(other,ownerId)&&
    (caller?other.runtimeInstancePath?.length===1:other.runtimeInstancePath===undefined))
    ?`$recipe-prefix:${recipe.id}`:undefined;
};

const sameRecipePath=(left:readonly string[]|undefined,right:readonly string[])=>!!left&&left.length===right.length&&left.every((part,i)=>part===right[i]);

/** Exact same-frame authored position; later recipes never satisfy a read. */
export const precedingTransformationRecipe=(recipes:readonly TransformationRecipe[],useStatementIndex:number)=>
  recipes.filter(recipe=>recipe.sourceStatementIndex<useStatementIndex).at(-1);

/** A caller reads its own preceding recipe or the already completed child
 * branch. The two recipe lists must be selected by exact occurrence first. */
export const callerOrCompletedProviderRecipe=(callerRecipes:readonly TransformationRecipe[],
    providerRecipes:readonly TransformationRecipe[],useStatementIndex:number)=>
  precedingTransformationRecipe(callerRecipes,useStatementIndex)??providerRecipes.at(-1);

/** Stage selection for the admitted exact drawable occurrence. Root authored
 * order and the provider's authored order are separate clocks. The caller
 * already proved both source identities and that the instance is preceding. */
export const directModuleLineUseStage=({ownerId,ownerRecipes,providerPath,usePath,useStatementIndex}:{
  ownerId:ElementId;ownerRecipes:readonly TransformationRecipe[];providerPath:readonly string[];
  usePath:readonly string[];useStatementIndex:number;
}):readonly string[]|undefined|null=>{
  if(providerPath.length!==1||(usePath.length!==0&&!sameRecipePath(usePath,providerPath))||
    ownerRecipes.some(recipe=>!ordinaryDirectLineTranslationRecipe(recipe,ownerId)||
      (recipe.runtimeInstancePath!==undefined&&!sameRecipePath(recipe.runtimeInstancePath,providerPath))))return undefined;
  const callers=ownerRecipes.filter(recipe=>recipe.runtimeInstancePath===undefined);
  if(!callers.length)return undefined;
  const providers=ownerRecipes.filter(recipe=>sameRecipePath(recipe.runtimeInstancePath,providerPath));
  const ordered=(list:readonly TransformationRecipe[])=>list.every((recipe,i)=>i===0||list[i-1]!.sourceStatementIndex<recipe.sourceStatementIndex);
  if(!ordered(callers)||!ordered(providers))return null;
  const selected=usePath.length===0
    ? callerOrCompletedProviderRecipe(callers,providers,useStatementIndex)
    : precedingTransformationRecipe(providers,useStatementIndex);
  if(!selected)return ["base"];
  const stage=collisionSafeRootRecipeStage(selected,ownerId,ownerRecipes)??selected.stageName;
  return stage?[stage]:null;
};

export const transformationStageKey = (
  runtimeOwnerId: ElementId,
  occurrenceIndex: string | undefined,
  stagePath: readonly string[]
) => `${runtimeOwnerId}\u0000${occurrenceIndex ?? "*"}\u0000${stagePath.join(".")}`;

export const isTransformationElement = (element: CadElement): boolean =>
  element.type === "edge" ||
  element.type === "extendTrim" ||
  element.type === "move" ||
  element.type === "symmetricMove" ||
  element.type === "pathReverse";

/** Keeps the runtime operation construction types in one place for adapters
 * that need to use the existing geometry evaluator kernels. */
export const transformationElementType = (construction: TransformationRecipe["construction"]): CadElement["type"] => {
  switch (construction) {
    case "edge": return "edge";
    case "extend": return "extendTrim";
    case "move": return "move";
    case "mirrorMove": return "symmetricMove";
    case "reverse": return "pathReverse";
  }
};

export type TransformationRuntimeTarget = TransformationTargetSelector & {
  runtimeOwnerId: ElementId;
};

export type TransformationRecipeCompilation = {
  recipes: TransformationRecipe[];
  diagnostics: import("./dslTypes").DslDiagnostic[];
};
