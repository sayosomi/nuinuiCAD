import { parseDslSourceReference } from "./dslReferenceTokens";
import { resolveSourceLexicalPath, type SourceLexicalNamespaceIndex } from "./sourceLexicalNamespaceIndex";

export const resolveMirrorCopyGroupReference = (
  namespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  source: string
) => {
  const reference = parseDslSourceReference(source.trim());
  if (reference.kind !== "valid") return null;
  const lookup = resolveSourceLexicalPath(namespace, statementIndex, reference.reference.path);
  return lookup.kind === "resolved" && lookup.declaration.kind === "group"
    ? { declaration: lookup.declaration, bare: !reference.reference.property && reference.reference.occurrenceIndex === null }
    : null;
};

export const legacyMirrorCopyGroupSelector = {
  code: "mirror-copy-legacy-group-selector",
  message: "mirrorCopy の group は @ を付けず通常の参照で指定してください。",
  presentation: { key: "diagnostic.mirror-copy-legacy-group-selector" }
} as const;

export const mirrorCopyGroupDeclarationAt = (
  namespace: SourceLexicalNamespaceIndex,
  statementIndex: number,
  source: string
) => {
  const group = resolveMirrorCopyGroupReference(namespace, statementIndex, source);
  return group?.bare ? group.declaration : null;
};

export const invalidMirrorCopyGroupReference = {
  code: "mirror-copy-invalid-group-reference",
  message: "mirrorCopy の group には添字やプロパティを指定できません。",
  presentation: { key: "diagnostic.mirror-copy-invalid-group-reference" }
} as const;
