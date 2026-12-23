/** Diagnostic only: the old @Group path selector is no longer a public operand. */
export const legacyMirrorCopyGroupSelector = {
  code: "mirror-copy-legacy-group-selector",
  message: "mirrorCopy には @Group ではなく、線や path の参照配列を指定してください。",
  presentation: { key: "diagnostic.mirror-copy-legacy-group-selector" }
} as const;
