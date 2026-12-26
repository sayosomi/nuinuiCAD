import * as vscode from "vscode";
import type { NuiLanguageSession } from "@nuinuicad/nui-language";
import { normalizedSourceFor, vscodeRangeForNormalized } from "./sourceOffsetAdapter";

export type QuickFixDocumentSnapshot = {
  uri:string;
  documentVersion:number;
  rawSource:string;
};

export type QuickFixSourceAuthority = QuickFixDocumentSnapshot & {
  sourceRevision:number;
  documentIdentity:number;
  sessionIdentity:number;
  compilationIdentity:number;
};

const objectIdentities=new WeakMap<object,number>();
let nextIdentity=0;
const identityOf=(owner:object):number=>{
  const existing=objectIdentities.get(owner);
  if(existing!==undefined)return existing;
  const id=++nextIdentity;
  objectIdentities.set(owner,id);
  return id;
};
const index=(value:unknown):value is number=>
  typeof value==="number"&&Number.isSafeInteger(value)&&value>=0;

export const isQuickFixSourceAuthority=(value:unknown):value is QuickFixSourceAuthority=>{
  if(!value||typeof value!=="object")return false;
  const candidate=value as Partial<QuickFixSourceAuthority>;
  return typeof candidate.uri==="string"&&typeof candidate.rawSource==="string"&&
    index(candidate.documentVersion)&&index(candidate.sourceRevision)&&index(candidate.documentIdentity)&&
    index(candidate.sessionIdentity)&&index(candidate.compilationIdentity);
};
export const isQuickFixDocument=(document:vscode.TextDocument):boolean=>
  document.uri.scheme==="file"&&document.fileName.endsWith(".nui");
export const quickFixDocumentSnapshot=(document:vscode.TextDocument):QuickFixDocumentSnapshot=>({
  uri:document.uri.toString(),documentVersion:document.version,rawSource:document.getText()
});
const matchesDocument=(document:vscode.TextDocument,expected:QuickFixDocumentSnapshot):boolean=>
  document.uri.toString()===expected.uri&&document.version===expected.documentVersion&&document.getText()===expected.rawSource;

/** Capture only the currently synchronized analysis. The caller must
 * capture the editor snapshot before synchronizing the session. */
export const captureQuickFixSourceAuthority=(
  document:vscode.TextDocument,session:NuiLanguageSession,expected:QuickFixDocumentSnapshot
):QuickFixSourceAuthority|null=>{
  try{
    if(!matchesDocument(document,expected)||session.getSource()!==expected.rawSource)return null;
    const sourceRevision=session.getSourceRevision();
    const compilationIdentity=identityOf(session.quickFixCompilationIdentity());
    if(!matchesDocument(document,expected)||session.getSource()!==expected.rawSource||session.getSourceRevision()!==sourceRevision)return null;
    return {...expected,sourceRevision,documentIdentity:identityOf(document),sessionIdentity:identityOf(session),compilationIdentity};
  }catch{return null;}
};

export const currentQuickFixDocument=(authority:QuickFixSourceAuthority):vscode.TextDocument|null=>{
  const document=vscode.workspace.textDocuments.find(candidate=>candidate.uri.toString()===authority.uri);
  return document&&isQuickFixDocument(document)&&objectIdentities.get(document)===authority.documentIdentity&&
    matchesDocument(document,authority)?document:null;
};

/** Refuse an action list produced while its captured editor or analysis
 * changed, without reacquiring a session or starting a new analysis. */
export const quickFixCapturedSourceStillMatches=(
  authority:QuickFixSourceAuthority,document:vscode.TextDocument,session:NuiLanguageSession
):boolean=>{
  try{
    return objectIdentities.get(document)===authority.documentIdentity&&matchesDocument(document,authority)&&
      objectIdentities.get(session)===authority.sessionIdentity&&session.getSource()===authority.rawSource&&
      session.getSourceRevision()===authority.sourceRevision&&
      objectIdentities.get(session.quickFixCompilationIdentity())===authority.compilationIdentity&&matchesDocument(document,authority);
  }catch{return false;}
};

/** No synchronization on apply: an old action cannot refresh a different
 * Source/session to make its earlier proof current. */
export const currentQuickFixSession=(
  authority:QuickFixSourceAuthority,document:vscode.TextDocument,
  sessionFor:(document:vscode.TextDocument)=>NuiLanguageSession
):NuiLanguageSession|null=>{
  try{
    if(currentQuickFixDocument(authority)!==document)return null;
    const session=sessionFor(document);
    return quickFixCapturedSourceStillMatches(authority,document,session)&&
      currentQuickFixDocument(authority)===document?session:null;
  }catch{return null;}
};

type VerifiedQuickFixSplice={
  from:number;
  to:number;
  expectedText:string;
  newText:string;
};

const pendingWrites=new WeakSet<vscode.TextDocument>();
const committedSourceProof=new WeakMap<vscode.TextDocument,string>();
const proofKey=(authority:QuickFixSourceAuthority)=>JSON.stringify([
  authority.documentIdentity,authority.documentVersion,authority.sessionIdentity,authority.sourceRevision,authority.compilationIdentity
]);

/** Commit exactly the Core's current edit, never the published diagnostic
 * range. Empty edits are permitted only for insertion-capable plans. */
export const applyVerifiedQuickFixSplice=async({
  authority,document,session,sessionFor,edit,allowInsertion,stillCurrent=()=>true
}:{
  authority:QuickFixSourceAuthority;
  document:vscode.TextDocument;
  session:NuiLanguageSession;
  sessionFor:(document:vscode.TextDocument)=>NuiLanguageSession;
  edit:VerifiedQuickFixSplice;
  allowInsertion:boolean;
  stillCurrent?:()=>boolean;
}):Promise<void>=>{
  const key=proofKey(authority);
  if(pendingWrites.has(document)||committedSourceProof.get(document)===key)return;
  const normalized=normalizedSourceFor(authority.rawSource);
  if(!index(edit.from)||!index(edit.to)||edit.from>edit.to||
      (!allowInsertion&&edit.from===edit.to)||edit.to>normalized.length||
      normalized.slice(edit.from,edit.to)!==edit.expectedText||
      !stillCurrent()||currentQuickFixDocument(authority)!==document)return;
  const workspaceEdit=new vscode.WorkspaceEdit();
  workspaceEdit.replace(document.uri,vscodeRangeForNormalized(document,authority.rawSource,edit),edit.newText);
  if(!stillCurrent()||currentQuickFixSession(authority,document,sessionFor)!==session||
      pendingWrites.has(document)||committedSourceProof.get(document)===key)return;
  pendingWrites.add(document);
  try{
    if(await vscode.workspace.applyEdit(workspaceEdit))committedSourceProof.set(document,key);
  }finally{pendingWrites.delete(document);}
};
