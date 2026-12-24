import { formatDslReferencePath, type DslReferencePath } from "./dslReferenceTokens";
import type { SourceSnapshot } from "./logicalStatementSourceMap";
import type { DslReferenceSpellingEdit, DslReferenceSpellingEdits } from "./dslReferenceSpellingQuery";

const spell = (path:DslReferencePath):string|null=>{
  try{return formatDslReferencePath(path);}catch{return null;}
};

/** Candidate path enumeration is a spelling-only operation. Source Copy
 * and Shorten/Expand apply their own presentation/edit order and must prove
 * every offered spelling against the same authored identity. */
export const relativeReferenceSpellingPaths=(segments:readonly string[]):readonly DslReferencePath[]=>
  segments.map((_,index)=>({absolute:false,segments:segments.slice(index)}));

/** The direction policy is independent of the semantic site that proves a
 * candidate. Every path alternative uses the same exact edit, delimiter and
 * minimum-length rules. The callback must prove the site's canonical target;
 * this helper cannot resolve a name or authorize any additional role. */
export const referenceSpellingCandidateEdits=({
  source,range,expectedText,segments,expansionAbsolute,shortenOnly,
  proveCandidate,formatCandidate=spell
}:{
  source:SourceSnapshot;range:{from:number;to:number};expectedText:string;
  segments:readonly string[];expansionAbsolute:boolean;shortenOnly?:boolean;
  proveCandidate:(candidate:DslReferencePath,newText:string)=>boolean;
  formatCandidate?:(candidate:DslReferencePath)=>string|null;
}):DslReferenceSpellingEdits=>{
  const proven=(candidate:DslReferencePath):DslReferenceSpellingEdit|undefined=>{
    const newText=formatCandidate(candidate);
    // Never widen a proven reference range into an argument label.
    if(!newText||newText===expectedText||(candidate.absolute&&source.normalizedSource[range.from-1]===":")||
        !proveCandidate(candidate,newText))return undefined;
    return {...range,expectedText,newText};
  };
  const expand=shortenOnly?undefined:proven({absolute:expansionAbsolute,segments:[...segments]});
  let shorten:DslReferenceSpellingEdit|undefined;
  for(const path of [...relativeReferenceSpellingPaths(segments)].reverse()){
    const candidate=proven(path);
    if(candidate&&candidate.newText.length<expectedText.length){shorten=candidate;break;}
  }
  return {...(shorten?{shorten}:{}),...(expand?{expand}:{})};
};
