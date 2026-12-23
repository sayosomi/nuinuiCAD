import type { CompiledDslDocument } from "./dslDocument";

/** Existing compiler-owned typed element sites. Root and Module body use
 * different tables; a body identity may never borrow a root site's values. */
export const sourceTypedElementSites = (compiled: CompiledDslDocument, statementId: string) => {
  const analysis = compiled.moduleSemanticAnalysis ?? compiled.sourceSemanticAnalysis;
  if (!analysis) return { status: "missing" as const };
  const owners = analysis.definitions.filter(owner => owner.bodyStatementIds.includes(statementId));
  if (owners.length > 1) return { status: "ambiguous" as const };
  const definition = owners[0];
  if (definition) {
    const body = definition.bodyStatements.filter(member => member.statementId === statementId);
    if (body.length !== 1) return { status: body.length ? "ambiguous" as const : "missing" as const };
    return { status: "ready" as const, moduleDefinitionId: definition.statementId,
      scalar: body[0]!.scalarExpressions, geometry: body[0]!.geometryReferences };
  }
  return { status: "ready" as const, moduleDefinitionId: null,
    scalar: analysis.rootElementScalarExpressionsByStatementId.get(statementId) ?? [],
    geometry: analysis.rootGeometryReferencesByStatementId.get(statementId) ?? [] };
};
