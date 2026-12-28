import { createGraphExternalNamespaceResolver } from "../document/multiDocumentImportGraph";
import type { MultiDocumentPublicApiEntry } from "../document/multiDocumentPublicApi";
import type { DocumentId } from "../document/multiDocumentPrimitives";
import type { CompiledDslDocument } from "./dslDocument";
import { parseDslSourceReferenceAt } from "./dslReferenceTokens";
import type { DslStatement } from "./dslTypes";
import { resolveSourceLexicalPath } from "./sourceLexicalNamespaceIndex";

export type SewingSource = Extract<DslStatement, { kind: "sewing" }>;
export type SewingBinding = {
  declaration: SewingSource;
  statementId: string;
  documentId?: DocumentId;
  instanceId?: string;
};

export const sewingReference = (value: string) => {
  const parsed = parseDslSourceReferenceAt(value, 0, value.length, { rolePostfix: true });
  if (parsed.kind !== "valid" || parsed.end !== value.length) return;
  const members: string[] = [];
  for (const postfix of parsed.reference.postfix ?? []) {
    if (postfix.kind !== "member" || postfix.optional) return;
    members.push(postfix.name);
  }
  return { path: parsed.reference.path, members };
};

/** Use the same saved catalog and exact instance callee as ordinary CAD references.
 * Panel exports live in the source export table, never in the list of drawables. */
export const bindSewingSource = (
  compiled: CompiledDslDocument, index: number, value: string, operation: "panel" | "fabric"
): SewingBinding | undefined => {
  const namespace = compiled.sourceLexicalNamespace;
  const ref = sewingReference(value);
  if (!namespace || !ref) return;
  const context = compiled.moduleRuntimeContext;
  const lookup = resolveSourceLexicalPath(namespace, index, ref.path, context ? {
    externalNamespaceResolver: createGraphExternalNamespaceResolver(context.graph, context.rootDocumentId),
  } : {});
  if (lookup.kind === "external" && operation === "fabric" && !ref.members.length && context) {
    const target = lookup.member.value as MultiDocumentPublicApiEntry;
    if (target.family !== "fabric") return;
    const { documentId, localIdentity: statementId } = target.identity;
    const document = context.documentFor(documentId);
    const declaration = document?.sourceLexicalNamespace.allDeclarations.find(item => item.statementId === statementId)?.statement;
    if (declaration?.kind === "sewing" && declaration.operation === operation && declaration.exported) {
      return { declaration, documentId, statementId };
    }
    return;
  }
  if (lookup.kind !== "resolved") return;
  const { statement, statementId } = lookup.declaration;
  if (!ref.members.length && statement.kind === "sewing" && statement.operation === operation && !statement.enclosing) {
    return { declaration: statement, statementId, documentId: context?.rootDocumentId };
  }
  if (operation !== "panel" || ref.members.length !== 1 || statement.kind !== "moduleInstance") return;
  const analysis = compiled.moduleSemanticAnalysis;
  const callee = analysis?.instancesByStatementId.get(statementId)?.callee;
  if (!callee) return;
  const definition = callee.definition ?? analysis?.definitionsByStatementId.get(callee.definitionStatementId);
  const slot = definition?.sourceExportEntries?.find(item => item.name === ref.members[0] && item.layerKeywordSpan === undefined);
  if (!slot || slot.geometryOperand || slot.directParameter) return;
  const documentId = callee.definitionDocumentId ?? context?.rootDocumentId;
  const statements = documentId && documentId !== context?.rootDocumentId
    ? context?.documentFor(documentId)?.statements : compiled.statements;
  const declaration = statements?.[slot.targetStatementIndex];
  if (declaration?.kind !== "sewing" || declaration.operation !== "panel") return;
  return { declaration, statementId: slot.targetStatementId, documentId, instanceId: statementId };
};
