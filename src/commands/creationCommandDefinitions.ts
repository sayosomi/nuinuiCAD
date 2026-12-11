import {
  addBezierIntermediatePoint,
  deleteBezierIntermediatePoint
} from "./parameterCommands";
import type { Command, CommandContext, CommandId } from "./commandTypes";
import { startCommandLineCreationForRecipe } from "./commandLineSessionCommands";
import { creationRecipeForLegacyCommand } from "./legacyCreationRecipes";

const startCreationSessionForCommand = (commandId: CommandId, context?: CommandContext) => {
  const recipe = creationRecipeForLegacyCommand(commandId);
  return recipe ? startCommandLineCreationForRecipe(recipe, context) : false;
};

export const creationCommandDefinitions = {
  addFreePoint: {
    id: "addFreePoint",
    label: "free point を追加",
    run: (context) => startCreationSessionForCommand("addFreePoint", context)
  },
  addText: {
    id: "addText",
    label: "テキストを追加",
    run: (context) => startCreationSessionForCommand("addText", context)
  },
  addOffsetPoint: {
    id: "addOffsetPoint",
    label: "offset point を追加",
    run: (context) => startCreationSessionForCommand("addOffsetPoint", context)
  },
  addPolarOffsetPoint: {
    id: "addPolarOffsetPoint",
    label: "polar offset point を追加",
    run: (context) => startCreationSessionForCommand("addPolarOffsetPoint", context)
  },
  addDivisionPoint: {
    id: "addDivisionPoint",
    label: "点間分点を追加",
    run: (context) => startCreationSessionForCommand("addDivisionPoint", context)
  },
  addLineDivisionPoint: {
    id: "addLineDivisionPoint",
    label: "線上分点を追加",
    run: (context) => startCreationSessionForCommand("addLineDivisionPoint", context)
  },
  addIntersectionPoint: {
    id: "addIntersectionPoint",
    label: "交点を追加",
    run: (context) => startCreationSessionForCommand("addIntersectionPoint", context)
  },
  addLineTangentOffsetPoint: {
    id: "addLineTangentOffsetPoint",
    label: "線上オフセット点を追加",
    run: (context) => startCreationSessionForCommand("addLineTangentOffsetPoint", context)
  },
  addBezierBulgePoint: {
    id: "addBezierBulgePoint",
    label: "Bezier最大膨らみ点を追加",
    run: (context) => startCreationSessionForCommand("addBezierBulgePoint", context)
  },
  addBezierExtremePoint: {
    id: "addBezierExtremePoint",
    label: "Bezier方向極値点を追加",
    run: (context) => startCreationSessionForCommand("addBezierExtremePoint", context)
  },
  addLine: {
    id: "addLine",
    label: "line を追加",
    run: (context) => startCreationSessionForCommand("addLine", context)
  },
  addPolyline: {
    id: "addPolyline",
    label: "Polyline を追加",
    run: (context) => startCreationSessionForCommand("addPolyline", context)
  },
  addJoinedPath: {
    id: "addJoinedPath",
    label: "結合パスを追加",
    run: (context) => startCreationSessionForCommand("addJoinedPath", context)
  },
  addAngleLengthLine: {
    id: "addAngleLengthLine",
    label: "角度距離線を追加",
    run: (context) => startCreationSessionForCommand("addAngleLengthLine", context)
  },
  addCommonTangentLine: {
    id: "addCommonTangentLine",
    label: "Add Common Tangent",
    run: (context) => startCreationSessionForCommand("addCommonTangentLine", context)
  },
  addArcLine: {
    id: "addArcLine",
    label: "円弧線を追加",
    run: (context) => startCreationSessionForCommand("addArcLine", context)
  },
  addThreePointArcLine: {
    id: "addThreePointArcLine",
    label: "三点円弧線を追加",
    run: (context) => startCreationSessionForCommand("addThreePointArcLine", context)
  },
  addCornerRadiusArcLine: {
    id: "addCornerRadiusArcLine",
    label: "角R円弧線を追加",
    run: (context) => startCreationSessionForCommand("addCornerRadiusArcLine", context)
  },
  addEdge: {
    id: "addEdge",
    label: "エッジを追加",
    run: (context) => startCreationSessionForCommand("addEdge", context)
  },
  addExtendTrim: {
    id: "addExtendTrim",
    label: "延長短縮を追加",
    run: (context) => startCreationSessionForCommand("addExtendTrim", context)
  },
  addBezierCurve: {
    id: "addBezierCurve",
    label: "Bezier curve を追加",
    run: (context) => startCreationSessionForCommand("addBezierCurve", context)
  },
  addOffsetLine: {
    id: "addOffsetLine",
    label: "オフセット線を追加",
    run: (context) => startCreationSessionForCommand("addOffsetLine", context)
  },
  addCopyLine: {
    id: "addCopyLine",
    label: "コピー線を追加",
    run: (context) => startCreationSessionForCommand("addCopyLine", context)
  },
  addSymmetricCopyLine: {
    id: "addSymmetricCopyLine",
    label: "対称コピー線を追加",
    run: (context) => startCreationSessionForCommand("addSymmetricCopyLine", context)
  },
  addMove: {
    id: "addMove",
    label: "移動を追加",
    run: (context) => startCreationSessionForCommand("addMove", context)
  },
  addSymmetricMove: {
    id: "addSymmetricMove",
    label: "対称移動を追加",
    run: (context) => startCreationSessionForCommand("addSymmetricMove", context)
  },
  addSplitLine: {
    id: "addSplitLine",
    label: "分割線を追加",
    run: (context) => startCreationSessionForCommand("addSplitLine", context)
  },
  addMaterializedPoint: {
    id: "addMaterializedPoint",
    label: "ソースから点を作成",
    run: (context) => startCreationSessionForCommand("addMaterializedPoint", context)
  },
  addMaterializedLine: {
    id: "addMaterializedLine",
    label: "ソースから線を作成",
    run: (context) => startCreationSessionForCommand("addMaterializedLine", context)
  },
  addMaterializedPath: {
    id: "addMaterializedPath",
    label: "ソースからパスを作成",
    run: (context) => startCreationSessionForCommand("addMaterializedPath", context)
  },
  addBezierIntermediatePoint: {
    id: "addBezierIntermediatePoint",
    label: "曲線の中間点を追加",
    run: () => addBezierIntermediatePoint()
  },
  deleteBezierIntermediatePoint: {
    id: "deleteBezierIntermediatePoint",
    label: "曲線の中間点を削除",
    run: (context) => deleteBezierIntermediatePoint(context?.intermediatePointId)
  }
} satisfies Partial<Record<CommandId, Command>>;
