import type { SourceLexicalCaption,SourceLexicalCaptionKind } from "../model/sourceLexicalCaptions";

/** The kind is authored metadata, not a deduction from a name or separator. */
export const CanvasOwnerSegment=({label,kind}:{label:string;kind:SourceLexicalCaptionKind})=>(
  <span className="canvas-owner-caption" data-owner-kind={kind} title={kind}>{label}</span>
);

export const CanvasOwnerPath=({captions}:{captions:readonly SourceLexicalCaption[]})=>
  captions.length===0?<>{"::"}</>:<>
    {captions.map((caption,index)=><span key={`${caption.id}:${index}`}>
      {index>0?" › ":null}<CanvasOwnerSegment label={caption.label} kind={caption.kind}/>
    </span>)}
  </>;

/** Shared rendering for proven flat labels, including nonselectable headings. */
export const CanvasOwnerLabel=({label,scopeKind,parts}:{label:string;scopeKind?:SourceLexicalCaptionKind;parts?:readonly {text:string;kind?:SourceLexicalCaptionKind}[]})=>
  scopeKind?<CanvasOwnerSegment label={label} kind={scopeKind}/>:parts?<>
    {parts.map((part,index)=>part.kind?<CanvasOwnerSegment key={index} label={part.text} kind={part.kind}/>:<span key={index}>{part.text}</span>)}
  </>:<>{label}</>;
