import type { EvaluationResult } from "./evaluationTypes";
import type { LabelPresentation,LabelTextReceipt } from "./labelFontPresentation";
import { equalFinite } from "./runtimePublicationEquality";

type TextRow={kind:"supported";receipt:LabelTextReceipt}|{kind:"unsupported"};
const receiptsFor=(presentation:LabelPresentation,geometry:EvaluationResult["computedGeometry"]):Map<string,TextRow>|null=>{
  const expected=new Set([...geometry.values()].flatMap(row=>row.kind==="text"?[row.text]:[]));
  if(!Array.isArray(presentation.texts)||!Array.isArray(presentation.unsupported))return null;
  const rows=new Map<string,TextRow>();
  for(const receipt of presentation.texts){
    if(!receipt||typeof receipt.text!=="string"||!expected.has(receipt.text)||rows.has(receipt.text))return null;
    rows.set(receipt.text,{kind:"supported",receipt});
  }
  for(const text of presentation.unsupported){
    if(typeof text!=="string"||!expected.has(text)||rows.has(text))return null;
    rows.set(text,{kind:"unsupported"});
  }
  return rows.size===expected.size?rows:null;
};

/** The native label presentation is keyed by the exact rendered text, not
 * by a drawable ID. The caller proves the geometry roster and affected text
 * owners separately. Re-derive the receipt roster from each genuine frame's
 * text rows; retain identical text receipts and font identity exactly, but
 * do not veto a legal dependent text change because its old shaped text is
 * replaced with a new one. This is not a comparison tolerance. */
export const retainedRuntimeLabelPresentation=(before:EvaluationResult,after:EvaluationResult):boolean=>{
  const a=before.labelPresentation,b=after.labelPresentation;
  if(!a||!b)return a===b;
  const {texts:oldTexts,unsupported:oldUnsupported,...oldFont}=a;
  const {texts:newTexts,unsupported:newUnsupported,...newFont}=b;
  if(!equalFinite(oldFont,newFont))return false;
  const old=receiptsFor({...oldFont,texts:oldTexts,unsupported:oldUnsupported},before.computedGeometry);
  const next=receiptsFor({...newFont,texts:newTexts,unsupported:newUnsupported},after.computedGeometry);
  return !!old&&!!next&&[...old].every(([text,row])=>!next.has(text)||equalFinite(row,next.get(text)));
};
