import {
  addBezierIntermediatePoint,
  deleteBezierIntermediatePoint
} from "./parameterCommands";
import type { Command, CommandId } from "./commandTypes";
export const creationCommandDefinitions = {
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
