import { sameDocumentSourceIdentity, sourceIdentityOf, type DocumentQualifiedSemanticIdentity, type MultiDocumentSourceSnapshot } from "./multiDocumentPrimitives";
import type { MultiDocumentImportGraph } from "./multiDocumentImportGraph";
import type { MultiDocumentSemanticOccurrence, MultiDocumentRenameEdit } from "./multiDocumentLanguageQueries";

declare const qualificationReceiptBrand: unique symbol;
export type QualifiedRenameReceipt = { readonly [qualificationReceiptBrand]: true };
type QualificationAuthority = {
  graph: MultiDocumentImportGraph<unknown>;
  source: MultiDocumentSourceSnapshot;
  identity: DocumentQualifiedSemanticIdentity<string>;
  name: string;
  edits: readonly MultiDocumentRenameEdit[];
  readers: readonly MultiDocumentSemanticOccurrence[];
};
const receipts=new WeakMap<QualifiedRenameReceipt,{graph:QualificationAuthority["graph"];source:QualificationAuthority["source"];fingerprint:string}>();
const fingerprint=(authority:QualificationAuthority)=>JSON.stringify([
  authority.identity.documentId,authority.identity.localIdentity,authority.name,
  authority.edits.map(edit=>[edit.from,edit.to,edit.expectedText,edit.newText]),
  authority.readers.map(item=>[item.kind,item.identity.documentId,item.identity.localIdentity,item.location.source,item.location.range])
]);

/** Internal receipt issued only by the graph semantic owner after its exact
 * whole-candidate and qualification proof. It binds the edit text and
 * reader witnesses, not merely the physical ranges. The package-internal
 * issuer is used by the graph proof owner, not exported by the workspace
 * API; copying a previously proved callback result cannot mint a receipt. */
export const issueQualifiedRenameReceipt=(authority:QualificationAuthority):QualifiedRenameReceipt=>{
  const receipt=Object.freeze({}) as QualifiedRenameReceipt;
  receipts.set(receipt,{graph:authority.graph,source:authority.source,fingerprint:fingerprint(authority)});
  return receipt;
};
export const qualifiedRenameReceiptMatches=(receipt:QualifiedRenameReceipt|undefined,authority:QualificationAuthority):boolean=>{
  const recorded=receipt&&receipts.get(receipt);
  return !!recorded&&recorded.graph===authority.graph&&
    sameDocumentSourceIdentity(sourceIdentityOf(recorded.source),sourceIdentityOf(authority.source))&&
    recorded.source.normalizedSource===authority.source.normalizedSource&&recorded.fingerprint===fingerprint(authority);
};
