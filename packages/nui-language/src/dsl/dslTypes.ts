import type { SewingOperation } from "./dslSewingSyntax";
import type { GeneratedDeclarationKind } from "./dslExtractDeclarationSchema";
import type { DocumentId, DocumentQualifiedSourceLocation } from "../document/multiDocumentPrimitives";
import type {
  CadElement,
  CadElementType,
  DrawingModifierFill,
  DrawingModifierStrokeColor,
  DrawingModifierStrokeStyle,
  DrawingModifierDefinition,
  ElementId,
  Layout,
  PrintOutput,
  SvgOutput,
} from "../types/geometry";
import type { DocumentRange, DslPhysicalSpan, LogicalStatement, LogicalStatementSourceMap, SourceRevision } from "./logicalStatementSourceMap";
import type { DslMajorVersion } from "./dslVersion";
import type { DslReferencePath, DslReferencePathSegment, DslSourceReference } from "./dslReferenceTokens";
import type { ModuleMaterialization } from "./moduleMaterialization";
import type { ModuleRuntimeContext } from "./moduleRuntimeContext";
import type { ModuleGeometryRuntimeCompilation } from "./moduleGeometryRuntime";
import type { ModuleSemanticAnalysis } from "./moduleSemanticTypes";
import type { ScalarType } from "../scalars/types";
import type { BindingId } from "../scalars/bindingCatalog";
import type { DslRecordTypeReference, DslValueType } from "./dslValueTypes";

export type { DslRecordTypeReference } from "./dslValueTypes";

/** Where a diagnostic's own consumer/declaration span lives, shared verbatim
 * by the Source Editor gutter, the Problems popover, and Source navigation
 * so navigation identity never diverges between surfaces. Deliberately
 * plain data - no CodeMirror type may appear here (see AGENTS.md's
 * src/editor/ boundary). */
export type DslDiagnosticNavigationTarget =
  | { kind: "property"; occurrenceKey: string }
  | { kind: "templateHole"; occurrenceKey: string; holeIndex: number }
  | { kind: "binding"; bindingId: BindingId }
  | { kind: "element"; elementId: ElementId }
  /** Task 48 correction: for a diagnostic whose own exact span is a
   * reference occurrence (e.g. undefined-binding/forward-binding-reference/
   * self-initialization's `@name` token), not any binding's own declaration
   * - there is no dedicated ID-based index for an arbitrary reference inside
   * an initializer, so this carries the diagnostic's own already-resolved,
   * revision-stamped physicalSpan directly. Selecting it re-validates the
   * revision/bounds at click time (SourceEditorHandle.selectSourceSpan) &&
   * no-ops rather than falling back to any other position. */
  | { kind: "sourceSpan"; physicalSpan: DslPhysicalSpan };

/** Clone-safe, locale-neutral identity for a diagnostic's user-facing text.
 * The raw message remains the compatibility fallback for consumers that do
 * not have a presentation catalog. */
export type DslDiagnosticPresentation = {
  key: string;
  parameters?: Readonly<Record<string, string | number | boolean>>;
};

export type DslDiagnosticRelatedInformation = {
  message: string;
  physicalSpan: DslPhysicalSpan;
  presentation?: DslDiagnosticPresentation;
};

export type DslDiagnostic = {
  severity: "error" | "warning";
  /** A compiler-proven, locally invalid extract boundary. Retain its diagnostic
   * while allowing healthy members to compile; output validates its owner. */
  isolatedExtractPart?: { sourceStatementId: string; statementIndex: number; boundary: "left" | "right" | "source"; sourceDocumentId?: string };
  line: number;
  column: number;
  message: string;
  presentation?: DslDiagnosticPresentation;
  sourceRevision?: SourceRevision;
  physicalSpan?: DslPhysicalSpan;
  /** Exact document-qualified position, never a root editor span for a dependency. */
  location?: DocumentQualifiedSourceLocation;
  /** Exact current source locations that explain the diagnostic's direct cause. */
  relatedInformation?: readonly DslDiagnosticRelatedInformation[];
  /** Stable machine-readable identifier (e.g. Quick Fix routing). Optional; most diagnostics don't set one yet. */
  code?: string;
  /** Task 15's declared/typechecked type context for a scalar-type-mismatch-style diagnostic. */
  expectedType?: ScalarType;
  actualType?: ScalarType;
  bindingId?: BindingId;
  elementId?: ElementId;
  propertyKey?: string;
  /** "runtime" for a diagnostic derived from a TS/Rust ScalarEvaluation error; absent (compile-time) otherwise. */
  origin?: "runtime";
  /**
   * When true, this diagnostic's positioning is exact-or-nothing: `physicalSpan`
   * is set only when the logical->physical projection actually succeeded, &&
   * callers (gutter linter, Quick Fix, Problems navigation) must never fall
   * back to a coarser line/column || whole-statement position for it. Legacy
   * diagnostics that never set this flag keep their existing line/column
   * fallback behavior unchanged.
   */
  exactSpanOnly?: true;
  navigationTarget?: DslDiagnosticNavigationTarget;
  /** Internal compiler projection for source-reference syntax diagnostics. */
  logicalSpan?: DslSpan;
  statementIndex?: number;
};

export type DslSpan = {
  start: number;
  end: number;
};

export type DslStructuredReferenceMarker = {
  index: number;
  field?: "point" | "lengthReceiver" | "coordinateReceiver" | "coordinateAngle" | "coordinateDistance" | "bezierAngle";
  coordinateReceiverProperty?: "x" | "y";
  geometryInterface: "point" | "line" | "path";
  span: DslSpan;
  physicalSpan: DslPhysicalSpan;
};

export type DslAttribute = {
  key: string;
  value: string;
  keyStart: number;
  valueStart: number;
  valueEnd: number;
  physicalSpan?: DslPhysicalSpan;
  /** Set only when `value` is empty - see `ScannedArg.rawValueSpan` (dslArgScanner.ts). */
  rawValueSpan?: DslSpan;
  /** Exact marker leaves of an authored list or knot argument. */
  structuredReferenceMarkers?: readonly DslStructuredReferenceMarker[];
  /** Internal binding of an excluded authoring owner, never a formal value. */
  omitStructuredReferenceMarkersInBinding?: true;
  /** Authored whole-argument draft marker. Its Source text/value span is unchanged. */
  unassignedReference?: {
    kind: "unassignedReference";
    geometryInterface: "point" | "line" | "path";
    role: "geometry" | "endpoint";
  };
};

export type DslEnclosing = {
  statementIndex: number;
  branch: "then" | "else";
};

export type DslRecordField = {
  kind: "recordField";
  name: string;
  nameSpan: DslSpan;
  type: DslValueType | null;
  typeSpan: DslSpan | null;
  choiceOptionSpans: readonly DslSpan[];
  defaultInitializer?: { text: string; span: DslSpan; physicalSpan?: DslPhysicalSpan | null };
  namePhysicalSpan?: DslPhysicalSpan | null;
  typePhysicalSpan?: DslPhysicalSpan | null;
};

export type DslModuleParameterType =
  | ScalarType
  | { kind: "point" }
  | { kind: "line" }
  | { kind: "path" };

export type DslModuleParameter = {
  kind: "moduleParameter";
  name: string;
  nameSpan: DslSpan | null;
  type: DslModuleParameterType | null;
  /** Canonical source-level type, including the generalized immutable T[] form. */
  valueType: DslValueType | null;
  /** Source-only unresolved nominal record type. Never enters Module runtime in SAY-114. */
  /** Parameter-only nominal readonly view of a Module's public geometry. */
  instanceViewReference?: { name: string; nameSpan: DslSpan };
  recordTypeReference?: DslRecordTypeReference | null;
  typeSpan: DslSpan | null;
  choiceOptionSpans: readonly DslSpan[];
  /** Raw source after `=`. It is null when no default was written. */
  defaultValue: string | null;
  /** Empty when `=` was present without a default value. */
  defaultSpan: DslSpan | null;
  namePhysicalSpan?: DslPhysicalSpan | null;
  typePhysicalSpan?: DslPhysicalSpan | null;
  defaultPhysicalSpan?: DslPhysicalSpan | null;
};

export type DslModuleArgument = {
  kind: "moduleArgument";
  label: string | null;
  labelSpan: DslSpan | null;
  value: string;
  valueSpan: DslSpan;
  rawValueSpan?: DslSpan;
  labelPhysicalSpan?: DslPhysicalSpan | null;
  valuePhysicalSpan?: DslPhysicalSpan | null;
};

export type DslModuleInstanceOption = {
  kind: "moduleInstanceOption";
  name: string;
  nameSpan: DslSpan | null;
  value: string;
  valueSpan: DslSpan;
  rawValueSpan?: DslSpan;
  namePhysicalSpan?: DslPhysicalSpan | null;
  valuePhysicalSpan?: DslPhysicalSpan | null;
};

export type DslModifierProperty = {
  key: string;
  value: string;
  keySpan: DslSpan;
  valueSpan: DslSpan;
  hasTrailingComma: boolean;
  /** Parser-owned exact logical tokens for style authoring. */
  authoringTokens?: readonly { kind: "value" | "width" | "unit" | "style" | "themeRole" | "fixedColor"; span: DslSpan }[];
  keyPhysicalSpan?: DslPhysicalSpan | null;
  valuePhysicalSpan?: DslPhysicalSpan | null;
};

/** Parser-only structure consumed to reject legacy Style profile syntax. */
export type DslModifierProfileBlock = {
  profileName: string;
  profileNameSpan: DslSpan;
  profileNamePhysicalSpan?: DslPhysicalSpan | null;
  properties: readonly DslModifierProperty[];
  visible: boolean | null;
  widthPx: number | null;
  lineType: DrawingModifierStrokeStyle | null;
  color: DrawingModifierStrokeColor | null;
  fill: DrawingModifierFill | null;
  fillOpacity: number | null;
};

export type DslStatementBase = {
  line: number;
  /** Final physical source line belonging to this logical statement. */
  endLine: number;
  name: string;
  nameSpan: DslSpan | null;
  keywordSpan: DslSpan;
  opensBlock: boolean;
  payloadSpans: Record<string, DslSpan>;
  enclosing: DslEnclosing | null;
  attrs: DslAttribute[];
  /** Snapshot identity is mandatory for any projection back to an editor. */
  sourceRevision: SourceRevision;
  documentRange: DocumentRange;
  physicalSpan: DslPhysicalSpan;
  namePhysicalSpan?: DslPhysicalSpan | null;
  keywordPhysicalSpan?: DslPhysicalSpan | null;
  payloadPhysicalSpans?: Record<string, DslPhysicalSpan | null>;
  targetPhysicalSpans?: readonly (DslPhysicalSpan | null)[];
  stageNamePhysicalSpan?: DslPhysicalSpan | null;
  /** Source-owned ordered drawing-style references on geometry declarations. */
  modifierNames?: readonly string[];
  modifierNameSpans?: readonly DslSpan[];
  modifierNamePhysicalSpans?: readonly (DslPhysicalSpan | null)[];
  /** Optional source Layer assignment on a drawable, Group, Module instance, or extract. */
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
  layerReferencePhysicalSpan?: DslPhysicalSpan | null;
  /** Structural lines are deliberately separate from the header source. */
  openBraceLine?: number;
};

/** One immutable statement-for carry declaration.  The declaration is owned
 * by its for header, while its binding identity is projected into the
 * ordinary lexical namespace by the semantic layer. */
export type DslForCarryClause = {
  name: string;
  nameSpan: DslSpan;
  typeSpan: DslSpan;
  typeText: string;
  valueType: DslValueType | null;
  choiceOptionSpans: readonly DslSpan[];
  initializer: string;
  initializerSpan: DslSpan;
  carryKeywordSpan: DslSpan;
  payloadSpans: Record<string, DslSpan>;
  namePhysicalSpan?: DslPhysicalSpan | null;
  typePhysicalSpan?: DslPhysicalSpan | null;
  initializerPhysicalSpan?: DslPhysicalSpan | null;
};

// v2: 旧要素 kind(freePoint/offsetPoint/polarOffsetPoint/line/angleLengthLine/
// arcLine/text の7種)はすべて category/construction を持つ "element" へ統合。
/** Authored extract members share the enclosing logical statement's source map.
 * Their ordinary element projections participate in canonical compilation. */
export type DslExtractPart = {
  name: string;
  nameSpan: DslSpan | null;
  modifierNames: readonly string[];
  modifierNameSpans: readonly DslSpan[];
  modifierNamePhysicalSpans?: readonly (DslPhysicalSpan | null)[];
  layerReference?: string;
  layerReferenceSpan?: DslSpan;
  colonSpan: DslSpan;
  namePhysicalSpan?: DslPhysicalSpan | null;
  colonPhysicalSpan?: DslPhysicalSpan | null;
} & ({
  kind: "interval";
  left: string;
  leftSpan: DslSpan;
  right: string;
  rightSpan: DslSpan;
  intervalSpan: DslSpan;
  leftPhysicalSpan?: DslPhysicalSpan | null;
  rightPhysicalSpan?: DslPhysicalSpan | null;
  intervalPhysicalSpan?: DslPhysicalSpan | null;
} | {
  kind: "source";
  source: string;
  sourceSpan: DslSpan;
  sourcePhysicalSpan?: DslPhysicalSpan | null;
});

export type DslModuleExportEntry = {
  /** Explicit conditional point export marker, distinct from the public name. */
  optionalMarkerSpan?: DslSpan;
  optionalMarkerPhysicalSpan?: DslPhysicalSpan | null;
  /** Internal execution projection only; preserves later authored slot ordinals. */
  unassignedDraftExcluded?: true;
  /** The authored identifier is shared by the public slot and backing target. */
  shorthand?: true;
  /** Full ordinary const declaration span, excluding the entry delimiter. */
  directConstSpan?: DslSpan;
  directConstPhysicalSpan?: DslPhysicalSpan | null;
  /** A read-only geometry operand. Its value and identity are bound by Module semantics. */
  referenceOperand?: string;
  /** Explicit lexical root for a direct ordinary drawable geometry export. */
  moduleBodyPath?: DslReferencePath;
  name: string;
  nameSpan: DslSpan;
  targetSpan: DslSpan;
  targetSegments: readonly DslReferencePathSegment[];
  publicLayerKeywordSpan?: DslSpan;
  publicLayerKeywordPhysicalSpan?: DslPhysicalSpan | null;
  layerKeywordSpan?: DslSpan;
  layerKeywordPhysicalSpan?: DslPhysicalSpan | null;
  namePhysicalSpan?: DslPhysicalSpan | null;
  targetPhysicalSpan?: DslPhysicalSpan | null;
  targetSegmentPhysicalSpans?: readonly (DslPhysicalSpan | null)[];
};

/** Authored settings do not introduce a declaration in the Layer namespace. */
export type DslLayerConfiguration =
  | { kind: "default" }
  | { kind: "public"; reference: string }
  | { kind: "name" }
  | { kind: "invalid" };

/** Internal geometry selection syntax. Reference-relative ranges stay in
 * the canonical reference reader; the selector owns the surrounding range. */
export type DslGeometrySetSelector = {
  kind: "reference" | "namespaceWildcard";
  reference: DslSourceReference;
  span: DslSpan;
  physicalSpan?: DslPhysicalSpan | null;
  pathPhysicalSpan?: DslPhysicalSpan | null;
  segmentPhysicalSpans?: readonly (DslPhysicalSpan | null)[];
};

export type DslStatement =
  | (DslStatementBase & { kind: "moduleExportBlock"; entries: readonly DslModuleExportEntry[] })
  | (DslStatementBase & { kind: "example" })
  /** Transitional pure lexical scope; it is never a runtime CAD element. */
  | (DslStatementBase & { kind: "namespace" })
  | (DslStatementBase & { kind: "geometrySet"; selectors: DslGeometrySetSelector[] })
  | (DslStatementBase & { kind: "geometrySetApply"; target: DslGeometrySetSelector; attributes: { role:"layer"|"style"; selector:DslGeometrySetSelector }[] })
  | (DslStatementBase & { kind: "layerDeclaration"; configuration?: DslLayerConfiguration })
  | (DslStatementBase & {
      kind: "sewing";
      operation: SewingOperation;
      exported: boolean;
      exportSpan: DslSpan | null;
      members: { group: "outline" | "marks" | "internal"; name: string; nameSpan: DslSpan; namePhysicalSpan?: DslPhysicalSpan | null; value: string; valueSpan: DslSpan }[];
    })
  | (DslStatementBase & { kind: "layout" })
  | (DslStatementBase & { kind: "print" })
  | (DslStatementBase & { kind: "svg" })
  | (DslStatementBase & {
      kind: "import";
      importPath: string;
      importPathSpan: DslSpan;
      alias: string;
      aliasSpan: DslSpan;
    })
  | (DslStatementBase & {
      kind: "fileReExport";
      targetReference: string;
      targetSpan: DslSpan;
      importAlias: string;
      importAliasSpan: DslSpan;
      exportedName: string;
      exportedNameSpan: DslSpan;
    })
  | (DslStatementBase & {
      kind: "moduleDefinition";
      parameters: readonly DslModuleParameter[];
      exported: boolean;
      exportSpan: DslSpan | null;
      exportPhysicalSpan?: DslPhysicalSpan | null;
    })
  | (DslStatementBase & {
      kind: "recordDefinition";
      exported: boolean;
      exportSpan: DslSpan | null;
      exportPhysicalSpan?: DslPhysicalSpan | null;
      fields: readonly DslRecordField[];
      computedFields?: Extract<DslStatement, { kind: "recordComputedField" }>[];
    })
  | (DslStatementBase & {
      kind: "recordComputedField";
      initializer: string;
    })
  | (DslStatementBase & {
      kind: "modifierDefinition";
      visible: boolean | null;
      widthPx: number | null;
      lineType: DrawingModifierStrokeStyle | null;
      color: DrawingModifierStrokeColor | null;
      fill: DrawingModifierFill | null;
      background: DrawingModifierFill | null;
      fillOpacity: number | null;
      properties: readonly DslModifierProperty[];
    })
  | (DslStatementBase & {
      kind: "modifierProfileBlock";
      profileName: string;
      profileNameSpan: DslSpan;
      profileNamePhysicalSpan?: DslPhysicalSpan | null;
      properties: readonly DslModifierProperty[];
    })
  | (DslStatementBase & {
      kind: "modifierProperty";
      property: DslModifierProperty;
    })
  | (DslStatementBase & {
      kind: "moduleInstance";
      calculationOnly?: true;
      moduleName: string;
      moduleNameSpan: DslSpan | null;
      moduleNamePhysicalSpan?: DslPhysicalSpan | null;
      options: readonly DslModuleInstanceOption[];
      arguments: readonly DslModuleArgument[];
    })
  | (DslStatementBase & {
      kind: "extract";
      declaration: GeneratedDeclarationKind;
      parts: readonly DslExtractPart[];
      layerReference?: string;
      layerReferenceSpan?: DslSpan;
      layerReferencePhysicalSpan?: DslPhysicalSpan | null;
    })
  | (DslStatementBase & {
      kind: "group";
      layerReference?: string;
      layerReferenceSpan?: DslSpan;
      layerReferencePhysicalSpan?: DslPhysicalSpan | null;
    })
  | (DslStatementBase & {
      kind: "element";
      type: CadElementType | null;
      category: string;
      construction: string;
      exported: boolean;
      exportSpan?: DslSpan | null;
      exportPhysicalSpan?: DslPhysicalSpan | null;
      /** Resolved source Layer name from an explicit `in LayerName` clause. */
      layerReference?: string;
      /** Exact logical source range of the Layer reference token. */
      layerReferenceSpan?: DslSpan;
      /** Exact physical source range of the Layer reference token. */
      layerReferencePhysicalSpan?: DslPhysicalSpan | null;
      /** Parser-owned projection of an authored member, never a callable builtin. */
      extractPart?: { declarationIndex: number; partIndex: number; declaration: GeneratedDeclarationKind };
      /** Present only on statement-for headers. */
      forSource?: string;
      forSourceSpan?: DslSpan;
      forSourcePhysicalSpan?: DslPhysicalSpan | null;
      forCarries?: readonly DslForCarryClause[];
    })
  | (DslStatementBase & {
      kind: "transformation";
      construction: "edge" | "extend" | "move" | "mirrorMove" | "reverse";
      /** Header-owned target selectors; these are not ordinary call args. */
      targets: readonly { source: string; span: DslSpan }[];
      targetSpan: DslSpan;
      stageName: string | null;
      stageNameSpan: DslSpan | null;
    })
  | (DslStatementBase & { kind: "version"; value: string })
  | (DslStatementBase & { kind: "place"; group: string })
  | (DslStatementBase & {
      kind: "typedDeclaration";
      /** A physical declaration authored inside a closed Module export table. */
      directModuleExportConst?: true;
      bindingKind: "const";
      /** `null` when the type annotation failed. */
      valueType: DslValueType | null;
      /** Per-option spans, index-aligned with scalar `choice` options. */
      choiceOptionSpans: readonly DslSpan[];
      /** Optional source-owned step/bounds metadata for a `number(...)` type annotation. */
      /** Raw, unparsed initializer source text - never evaluated || re-quoted (Task 14 owns that). */
      initializer: string;
      /** Export is a style on the declaration, not an alias statement. */
      exported: boolean;
      exportSpan: DslSpan | null;
      exportPhysicalSpan?: DslPhysicalSpan | null;
    })
  | (DslStatementBase & {
      kind: "next";
      /** Carry target owned by the nearest enclosing statement-for. */
      expression: string;
      expressionSpan: DslSpan;
      expressionPhysicalSpan?: DslPhysicalSpan | null;
    })
  | (DslStatementBase & { kind: "blockEnd" })
  | (DslStatementBase & { kind: "blockElse" });

export type ParseDslResult = {
  /** Internal coordinated cutover only; the public nui1 source mode remains legacy until #2971. */
  namespaceTransition?: true;
  /** Exact indexes of declarations with an admitted authored geometry marker. */
  unassignedReferenceStatementIndexes?: readonly number[];
  statements: DslStatement[];
  diagnostics: DslDiagnostic[];
  sourceRevision: SourceRevision;
  sourceMap: LogicalStatementSourceMap;
  /** statement.documentRange.from -> the LogicalStatement it was decorated
   * from. Built once per parse (see dslParser.ts's parseDslSnapshot); the
   * only lookup any later exact-span diagnostic projection needs, so no
   * caller ever re-scans sourceMap.statements per issue. */
  logicalStatementByRangeFrom: ReadonlyMap<number, LogicalStatement>;
};

export type CompileDslContext = {
  stagedRootScalarReferenceRoles?: true;
  /** Exact authored root knot namespaces proven from the current source graph. The initial structural compiler does not require Module runtime semantics. */
  rootBezierKnotOwners?: ReadonlyMap<number, string>;
  assignedIntermediateIds?: ReadonlyMap<number, readonly string[]>;
  elements: CadElement[];
  /** 省略時は `NEW_DOCUMENT_DSL_MAJOR_VERSION`(v2)として扱う。version非依存の
   * 既存呼び出し元(numeric expression/creation recipeテスト等)を壊さないための
   * 既定であり、実文書のcompileは常に実際のmajorVersionを明示で渡す。 */
  majorVersion?: DslMajorVersion;
  layouts?: Layout[];
  printOutputs?: PrintOutput[];
  svgOutputs?: SvgOutput[];
  insertionIndex?: number;
  mode?: "edit" | "document";
  selectedElementIds?: ElementId[];
  /** `source` を事前パースした結果。指定時はコンパイラ内部の parseDsl を省略する(同一ソース前提)。 */
  preparsed?: ParseDslResult;
  /**
   * 文index(全文配列基準)→ 割当済み実行時要素ID。statementReconciler の照合結果を
   * 再コンパイルへ引き渡すための注入口。`id=` 属性 > 本マップ > 新規生成 の優先順。
   */
  assignedElementIds?: ReadonlyMap<number, ElementId>;
  /** Task 5 materialization input; only the document facade supplies this. */
  moduleSemanticAnalysis?: ModuleSemanticAnalysis;
  /** Exact graph/semantic owner for imported module runtime execution. */
  moduleRuntimeContext?: ModuleRuntimeContext;
  /** Reconciler-owned source identities used to derive materialized runtime IDs. */
  stableStatementIdByIndex?: ReadonlyMap<number, string>;
  /** Canonical source namespace used by the second document compile pass.
   * Materialized module children are never supplied through this field. */
  sourceLexicalResolution?: {
    sourceNamespace: import("./sourceLexicalNamespaceIndex").SourceLexicalNamespaceIndex;
    /** Exact authored document owner, even before Module materialization. */
    documentId?: DocumentId;
    elementIdByStatementIndex: ReadonlyMap<number, ElementId>;
    deferLineCollections?: boolean;
    geometryValueByStatementIndex?: ReadonlyMap<number, {
      kind: "value" | "drawable";
      occurrence?: import("../model/cadDocumentTypes").GeometryValueOccurrence;
      declaredInterfaceType: "point" | "line" | "path";
      elementId?: ElementId;
    }>;
  };
};

export type CompileDslResult = {
  elements: CadElement[];
  /** Host-neutral declarative transformation recipes, in authored order. */
  transformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  /** Source recipes that belong in the root document serializer. */
  documentTransformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  /** Runtime-expanded recipes for concrete Module instances. */
  runtimeTransformationRecipes?: import("./transformationRecipes").TransformationRecipe[];
  modifiers?: DrawingModifierDefinition[];
  selectedElementId: ElementId | null;
  selectedElementIds: ElementId[];
  layouts?: Layout[];
  printOutputs?: PrintOutput[];
  svgOutputs?: SvgOutput[];
  /** Optional host-owned evaluation slice; never derived from nui1 source. */
  evaluationLimitIndex?: number;
  diagnostics: DslDiagnostic[];
  changedCount: number;
  /** 文index(全文配列基準)→ コンパイルされた要素のID。パースエラーの早期returnでは付与されない。 */
  elementIdsByStatementIndex?: Map<number, ElementId>;
  /** layout文のindex(全文配列基準)→ reconciler-owned Layout.id。 */
  layoutIdsByStatementIndex?: Map<number, string>;
  /** print/svg文のindex(全文配列基準)→ reconciler-owned declaration id。 */
  outputIdsByStatementIndex?: Map<number, string>;
  /** Runtime-only module expansion && source-origin mapping. */
  moduleMaterialization?: ModuleMaterialization;
  /** Compile-time lowered geometry aliases && export resolvers. */
  moduleGeometryRuntime?: ModuleGeometryRuntimeCompilation;
  /** Host-neutral immutable geometry value execution program. */
  geometryValueProgram?: import("./moduleGeometryValueProgram").GeometryValueProgram;
};

export type DslTokenKind =
  | "attributeKey"
  | "choice"
  | "comment"
  | "elementType"
  | "keyword"
  | "number"
  | "operator"
  | "plain"
  | "reference"
  | "string";

export type DslHighlightToken = {
  kind: DslTokenKind;
  text: string;
};

export type DslHighlightLine = {
  lineNumber: number;
  tokens: DslHighlightToken[];
};
