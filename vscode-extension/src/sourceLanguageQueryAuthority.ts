import type * as vscode from "vscode";
import type { NuiLanguageSession, SourceSnapshot } from "@nuinuicad/nui-language";

/** A language query belongs to one document incarnation, text, version and
 * session revision. Native completion/Signature Help may await a graph;
 * neither may publish a result for an older or cancelled request. */
export const sourceLanguageQueryAuthority = (
  document:vscode.TextDocument, session:NuiLanguageSession, rawSource:string,
  source:SourceSnapshot, token?:vscode.CancellationToken
) => {
  const version=document.version, uri=document.uri.toString();
  const isCurrent=()=>!token?.isCancellationRequested&&!document.isClosed&&
    document.version===version&&document.uri.toString()===uri&&document.getText()===rawSource&&
    session.getSourceRevision()===source.sourceRevision&&session.getSource()===rawSource;
  // Publication follows the captured current graph lifecycle, without
  // rereading saved dependency bytes for ordinary language help.
  const graphIsCurrent=(snapshot:{isCurrentGraph?:()=>boolean}|null|undefined)=>snapshot?.isCurrentGraph?.()!==false;
  const matches=(snapshot:{sourceDocumentUri:string;documentVersion?:number;sourceText:string;sourceRevision:SourceSnapshot["sourceRevision"];isCurrentGraph?:()=>boolean}|null|undefined)=>
    !!snapshot&&snapshot.sourceDocumentUri===uri&&
    (snapshot.documentVersion===undefined||snapshot.documentVersion===version)&&
    snapshot.sourceText===source.normalizedSource&&snapshot.sourceRevision===source.sourceRevision&&graphIsCurrent(snapshot);
  return {isCurrent,matches,graphIsCurrent};
};
