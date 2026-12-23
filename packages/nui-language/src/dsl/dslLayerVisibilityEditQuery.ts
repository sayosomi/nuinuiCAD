import type { CompiledDslDocument } from "./dslDocument";

/** Canvas visibility is view state in nui1. No Source edit or reset witness
 * can be produced for a retired visibility configuration. */
export type DslLayerVisibilityEditTarget =
  | { kind: "default" }
  | { kind: "name"; name: string }
  | { kind: "declaration"; statementId: string; sourceNameRange?: { from: number; to: number } }
  | { kind: "public"; reference: string; layerStatementId: string; definitionDocumentId?: string; instancePath: readonly string[] };

export type DslLocalPublicLayerResetWitness = {
  configuration: {from:number;to:number};
  receiver: {from:number;to:number};
  layer: {from:number;to:number};
  sender: {layerStatementId:string;receiverStatementId:string};
};
export type DslLayerVisibilitySourceEdit={from:number;to:number;expectedText:string;newText:string};
export type DslLayerVisibilityOperation={targets:readonly DslLayerVisibilityEditTarget[];visible:boolean;resetToDefault?:boolean};
type Snapshot={sourceText:string;sourceRevision:number;compiled:CompiledDslDocument};
type PublicTarget=Extract<DslLayerVisibilityEditTarget,{kind:"public"}>;

export const planDslLayerVisibilityEdit=(_input:Snapshot&{target:DslLayerVisibilityEditTarget;visible:boolean;resetToDefault?:boolean}):DslLayerVisibilitySourceEdit|null=>(void _input,null);
export const planDslLayerVisibilityOperation=(_input:Snapshot&{operation:DslLayerVisibilityOperation}):{edits:readonly DslLayerVisibilitySourceEdit[];sourceText:string}|null=>(void _input,null);
export const compileDslLayerVisibilityCandidate=async(_sourceText:string,_before:CompiledDslDocument,_expected:{priorSourceText:string;operation:DslLayerVisibilityOperation}):Promise<CompiledDslDocument|null>=>(void _sourceText,void _before,void _expected,null);
export const readDslLocalPublicLayerResetWitness=(_compiled:CompiledDslDocument,_target:PublicTarget):DslLocalPublicLayerResetWitness|null=>(void _compiled,void _target,null);
export const resolveDslLocalPublicLayerResetTarget=(_compiled:CompiledDslDocument,_target:PublicTarget,_witness:unknown):PublicTarget|null=>(void _compiled,void _target,void _witness,null);
