import type { VscodeCanvasObservationSnapshot } from "../../src/vscode/canvasObservationProtocol";

/** Shared current ordinary Canvas selection gate. Feature-specific code still
 * proves the exact authored target and current session before writing Source. */
export const ordinaryCanvasSelectionGenerationFor = (
  snapshot: VscodeCanvasObservationSnapshot | null | undefined
): number | undefined => {
  const selection=snapshot?.nativeSelection;
  if(!snapshot?.isCurrent||snapshot.isStale||snapshot.previewActive||
    snapshot.selectionSubject.kind!=="elements"||!selection||
    !Number.isSafeInteger(selection.generation)||selection.generation<0||selection.count<1||
    selection.count!==snapshot.selectedElementIds.length||selection.containsGenerated||
    selection.containsReadOnlyOrdinary)return undefined;
  return selection.generation;
};

export const singleCanvasSourceSelectionFor = (
  snapshot:VscodeCanvasObservationSnapshot|null|undefined
)=>{
  if(ordinaryCanvasSelectionGenerationFor(snapshot)===undefined||snapshot?.selectedElementIds.length!==1)return null;
  const id=snapshot.selectedElementIds[0];
  const sources=snapshot.selectedElementSources?.filter(source=>source.runtimeElementId===id);
  return (snapshot.selectedElementSources?.length??0)>0&&sources?.length!==1?null:{runtimeElementId:id,source:sources?.[0]};
};
