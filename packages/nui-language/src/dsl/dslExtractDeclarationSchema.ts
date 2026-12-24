/** Canonical authored Extract and transformCopy declaration argument schema.
 * The parser, signature/completion and typed reference roles all read this
 * same registry; no parsing or runtime dependencies are required. */
const extractDeclarationOptions = [
  { name: "enabled", type: "boolean", optional: true, defaultValue: "true" },
  { name: "visible", type: "boolean", optional: true, defaultValue: "true" }
] as const;

const extractDeclarationArguments = [
  { name: "source", optional: false, geometryReference: "path" },
  { name: "parts", optional: false, geometryPartFields: "interval" },
  ...extractDeclarationOptions
] as const;

export const transformCopyDeclarationArguments = [
  { name: "startPoint", type: "point", optional: false },
  { name: "endPoint", type: "point", optional: true, defaultValue: "startPoint" },
  { name: "scale", type: "number", optional: true, defaultValue: "1" },
  { name: "angleDeg", type: "number", optional: true, defaultValue: "0" },
  { name: "mirrorX", type: "boolean", optional: true, defaultValue: "false" },
  { name: "parts", optional: false, geometryPartFields: "source" },
  ...extractDeclarationOptions
] as const;

const generatedDeclarationArgumentRegistry = {
  extract: extractDeclarationArguments,
  transformCopy: transformCopyDeclarationArguments
} as const;

export type GeneratedDeclarationKind = keyof typeof generatedDeclarationArgumentRegistry;
export const generatedDeclarationKinds = Object.keys(generatedDeclarationArgumentRegistry) as GeneratedDeclarationKind[];
export const extractDeclarationArgumentsFor = (declaration: GeneratedDeclarationKind) =>
  generatedDeclarationArgumentRegistry[declaration];

/** The same declaration schema owns both numeric Pick source projection and
 * runtime confirmation. A new numeric head field joins the coverage inventory. */
export const generatedNumericReferenceFieldsFor=(declaration:GeneratedDeclarationKind):readonly string[]=>
  extractDeclarationArgumentsFor(declaration).filter(argument=>"type" in argument&&argument.type==="number").map(argument=>argument.name);
