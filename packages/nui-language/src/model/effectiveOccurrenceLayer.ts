// Pure occurrence semantics; no legacy document, parser, or geometry ownership.
export const DEFAULT_SOURCE_LAYER_ID = "source-layer:builtin:default";

/** Source-owned membership assignment. Omitted drawable assignments are
 * retained with `explicit: false` so an inherited Group assignment can win. */
export type SourceLayerAssignment = {
  layerIdentity: string;
  layerName: string;
  layerDocumentId?: string;
  /** Exact defining instance for a resolved apply Layer, independent of the drawable. */
  ownerInstancePath?: readonly string[];
  explicit: boolean;
};

export type EffectiveDrawableLayer = Pick<SourceLayerAssignment, "layerIdentity" | "layerName" | "layerDocumentId" | "ownerInstancePath">;

export const effectiveMembership = ({ layerIdentity, layerName, layerDocumentId,ownerInstancePath }: SourceLayerAssignment): EffectiveDrawableLayer => ({
  layerIdentity,
  layerName,
  ...(layerDocumentId === undefined ? {} : { layerDocumentId }),
  ...(ownerInstancePath===undefined?{}:{ownerInstancePath})
});

export function defaultEffectiveDrawableLayer():EffectiveDrawableLayer{
  return {layerIdentity:DEFAULT_SOURCE_LAYER_ID,layerName:"default"};
}

/** Shared renderer-independent precedence. The caller certifies actual
 * concrete body membership and supplies enclosing scopes nearest first.
 * A scope's name does not identify its Layer. */
export function resolveOccurrenceLayer(
  own:SourceLayerAssignment|undefined,
  ancestors:Iterable<Readonly<{kind:"part"|"group"|"other";assignment:SourceLayerAssignment|undefined}>>,
  defaultLayer=defaultEffectiveDrawableLayer()
):EffectiveDrawableLayer{
  if(own?.explicit)return effectiveMembership(own);
  let nearestGroup:SourceLayerAssignment|undefined;
  for(const {kind,assignment} of ancestors){
    if(!assignment?.explicit)continue;
    if(kind==="part")return effectiveMembership(assignment);
    if(kind==="group"&&!nearestGroup)nearestGroup=assignment;
  }
  return nearestGroup?effectiveMembership(nearestGroup):defaultLayer;
}

