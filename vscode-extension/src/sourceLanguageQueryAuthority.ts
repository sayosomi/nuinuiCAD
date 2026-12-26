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
  const matches=(snapshot:{sourceDocumentUri:string;documentVersion?:number;sourceText:string;sourceRevision:SourceSnapshot["sourceRevision"]}|null|undefined)=>
    !!snapshot&&snapshot.sourceDocumentUri===uri&&
    (snapshot.documentVersion===undefined||snapshot.documentVersion===version)&&
    snapshot.sourceText===source.normalizedSource&&snapshot.sourceRevision===source.sourceRevision;
  return {isCurrent,matches};
};
