import { getParameterValue } from "../parameters/parameterAccess";
import { findParameterDefinition } from "../parameters/parameterDefinitions";
import type { CadElement, LineEndpointReference, NumericValue, PointAnchor } from "../types/geometry";
import {
  commonArgSpecs,
  constructionForElementType,
  constructionFor,
  MUTATION_CATEGORY,
  type DslArgSpec,
  type DslConstructionSpec,
} from "./dslConstructions";
import type { DslSerializerRefs } from "./dslSerializer";
import { formatDslName, quoteDslString } from "./dslTokens";

export type SerializedStatement = {
  header: string;
  args: Array<{ key: string; text: string }>;
  close: ")" | null;
  /** Set for call-style argument output. */
  argumentSeparator?: "comma";
};

const constructionForElement = (element: CadElement): DslConstructionSpec =>
  constructionForElementType(element.type);

const modifierReferenceSuffix = (element: CadElement) =>
  element.modifierNames?.length
    ? ` [${element.modifierNames.map(formatDslName).join(", ")}]`
    : "";

const layerReferenceSuffix = (element: CadElement, refs: DslSerializerRefs) => {
  const membership = refs.layerMembership?.(element);
  if (!membership?.explicit) return "";
  const layer = refs.layerReference?.(membership.layerName) ?? formatDslName(membership.layerName);
  return ` in ${layer}`;
};

const specialArgText = (element: CadElement, arg: DslArgSpec, refs: DslSerializerRefs): string | null => {
  switch (arg.special) {
    case "steps": {
      const entries = Object.entries(element.numericParameterSteps ?? {});
      return entries.length
        ? `[${entries.map(([key, value]) => `${formatDslName(key)}: ${value}`).join("; ")}]`
        : null;
    }
    case "intermediates": {
      if (element.type !== "bezierCurve" || element.intermediatePoints.length === 0) return null;
      return `[${element.intermediatePoints.map((point) =>
        `knot(point: ${refs.anchor(point.point, element)}, angle: ${refs.numeric(point.handleAngleDeg, element)}, incoming: ${refs.numeric(point.incomingHandleLength, element)}, outgoing: ${refs.numeric(point.outgoingHandleLength, element)})`
      ).join(", ")}]`;
    }
    case "points":
      return element.type === "polyline"
        ? `[${element.points.map((point) => refs.anchor(point, element)).join(", ")}]`
        : null;
    case "id":
      return refs.includeRecordIds ? formatDslName(element.id) : null;
    case "roles":
      return element.type === "group" && element.visibilityRoleIds?.length
        ? `[${element.visibilityRoleIds.map(formatDslName).join(", ")}]`
        : null;
    case "parent":
      return refs.includeRecordIds && element.parentGroupId
        ? refs.token(element.parentGroupId, element)
        : null;
    case "branch":
      return refs.includeRecordIds && element.conditionalBranch
        ? element.conditionalBranch
        : null;
    default:
      return null;
  }
};

const ordinaryArgText = (element: CadElement, parameterKey: string, refs: DslSerializerRefs): string => {
  const compilerOwnedSource = refs.geometryInputSource(element, parameterKey);
  if (compilerOwnedSource !== undefined) return compilerOwnedSource;
  const value = getParameterValue(element, parameterKey);
  const definition = findParameterDefinition(element, parameterKey);
  if (!definition) throw new Error(`Missing parameter definition for ${element.type}.${parameterKey}`);

  switch (definition.kind) {
    case "number":
      return refs.numeric(value as NumericValue, element);
    case "reference":
      return refs.anchor(value as PointAnchor | null, element);
    case "lineEndpointReference":
      return refs.endpoint(value as unknown as LineEndpointReference, element);
    case "lineReference":
      return refs.token(value as string, element);
    case "lineReferenceList":
      return `[${(value as unknown as string[]).map((id) => refs.token(id, element)).join(", ")}]`;
    case "pointReferenceList":
      return `[${(value as unknown as PointAnchor[]).map((anchor) => refs.anchor(anchor, element)).join(", ")}]`;
    case "text":
      return quoteDslString(value as string);
    case "boolean":
      // 未設定(undefined)は偽として書き出す。CadElementの真偽値フィールドは
      // 型上optionalな場合があり、生の`${value}`は"undefined"という不正な
      // トークンを書いてしまう(再パース不能)。
      return `${Boolean(value)}`;
    case "choice":
      return refs.choiceValue?.(value as string) ?? `@${formatDslName(value as string)}`;
  }
};

const shouldSerializeConstructionArg = (element: CadElement, arg: DslArgSpec) => {
  if (arg.special) return true;
  const key = arg.parameterKey ?? arg.arg;
  if (element.type === "text" && key === "angleDeg") return element.angleDeg !== undefined;
  if (element.type === "lineTangentOffsetPoint" && (key === "tangentAngleDeg" || key === "curveSide")) {
    return key === "curveSide" ? element.curveSide !== undefined : element.curveSide === undefined;
  }
  if ((element.type === "divisionPoint" || element.type === "lineDivisionPoint") &&
      (arg.arg === "distance" || arg.arg === "ratio")) {
    return element.placement.kind === arg.arg;
  }
  return true;
};

const serializeArg = (element: CadElement, arg: DslArgSpec, refs: DslSerializerRefs) => {
  const value = arg.special
    ? specialArgText(element, arg, refs)
    : ordinaryArgText(element, arg.parameterKey ?? arg.arg, refs);
  return value === null ? null : { key: arg.arg, text: `${arg.arg}: ${value}` };
};

const constructionArgs = (element: CadElement, spec: DslConstructionSpec, refs: DslSerializerRefs) =>
  spec.args
    .filter((arg) => !arg.positional && shouldSerializeConstructionArg(element, arg))
    .map((arg) => serializeArg(element, arg, refs))
    .filter((arg): arg is { key: string; text: string } => arg !== null);

const commonArgs = (
  element: CadElement,
  refs: DslSerializerRefs,
  constructionArgNames: ReadonlySet<string> = new Set()
) => {
  const enabled = element.enabled ?? element.activity !== "disabled";
  const visible = element.visible ?? element.activity === "visible";
  return commonArgSpecs
    .filter((arg) => {
      if (constructionArgNames.has(arg.arg)) return false;
      if (arg.special) return specialArgText(element, arg, refs) !== null;
      const key = arg.parameterKey ?? arg.arg;
      return (key === "enabled" && !enabled) ||
        (key === "visible" && enabled && !visible);
    })
    .map((arg) => serializeArg(element, arg, refs))
    .filter((arg): arg is { key: string; text: string } => arg !== null);
};

const positionalText = (element: CadElement, arg: DslArgSpec, refs: DslSerializerRefs) => {
  const key = arg.parameterKey ?? arg.arg;
  const definition = findParameterDefinition(element, key);
  return definition?.kind === "text"
    ? formatDslName(getParameterValue(element, key) as string)
    : ordinaryArgText(element, key, refs);
};

const containerStatement = (element: CadElement, spec: DslConstructionSpec, refs: DslSerializerRefs): SerializedStatement => {
  const name = refs.name(element);
  if (spec.category === "if") {
    const condition = positionalText(element, spec.args.find((arg) => arg.arg === "condition")!, refs);
    const gates = commonArgs(element, refs, new Set(spec.args.map((arg) => arg.arg)))
      .filter((arg) => arg.key === "enabled" || arg.key === "visible");
    return { header: `if (${[condition, ...gates.map((arg) => arg.text)].join(", ")})`, args: [], close: null };
  }
  if (spec.category === "for" && element.type === "forGroup") {
    const carryClauses = (element.carries ?? []).map((carry) =>
      `carry ${formatDslName(carry.name)}: ${carry.typeText} = ${carry.initializer}`
    );
    if (element.iterationSource) {
      const gates = commonArgs(element, refs, new Set(spec.args.map((arg) => arg.arg)))
        .filter((arg) => arg.key === "enabled" || arg.key === "visible");
      return {
        header: `for ${formatDslName(element.variableName)} in ${element.iterationSource}${[...carryClauses, ...gates.map((arg) => arg.text)].length ? ` ${[...carryClauses, ...gates.map((arg) => arg.text)].join(" ")}` : ""}`,
        args: [],
        close: null
      };
    }
    const rangeArgs = ["min", "max", "step", ...(element.showGenerated ? ["showGenerated"] : [])]
      .map((key) => spec.args.find((arg) => arg.arg === key))
      .filter((arg): arg is DslArgSpec => Boolean(arg))
      .map((arg) => serializeArg(element, arg, refs))
      .filter((arg): arg is { key: string; text: string } => arg !== null);
    const gates = commonArgs(element, refs, new Set(spec.args.map((arg) => arg.arg)))
      .filter((arg) => arg.key === "enabled" || arg.key === "visible");
    return {
      header: `for ${formatDslName(element.variableName)} in range(${[...rangeArgs.map((arg) => arg.text), ...gates.map((arg) => arg.text)].join(", ")})${carryClauses.length ? ` ${carryClauses.join(" ")}` : ""}`,
      args: [],
      close: null
    };
  }
  const prefix = `${[spec.category, name].filter(Boolean).join(" ")}${modifierReferenceSuffix(element)}${
    spec.category === "group" ? layerReferenceSuffix(element, refs) : ""
  }`;
  const positional = spec.args
    .filter((arg) => arg.positional)
    .map((arg) => positionalText(element, arg, refs));
  const args = [
    ...constructionArgs(element, spec, refs),
    ...commonArgs(element, refs, new Set(spec.args.map((arg) => arg.arg))),
  ];
  const contents = [...positional, ...args.map((arg) => arg.text)];
  const header = spec.category === "group" && contents.length === 0
    ? prefix
    : `${prefix} (${contents.join(", ")})`;
  return { header, args: [], close: null, argumentSeparator: "comma" };
};

/** Internal mutation-shaped elements must project to the current Source grammar. */
const transformationStatement = (
  element: CadElement,
  spec: DslConstructionSpec,
  refs: DslSerializerRefs,
  blankParameterKeys: ReadonlySet<string> = new Set()
): SerializedStatement => {
  const sourceSpec = constructionFor("transformation", spec.construction)!;
  const argumentNames = new Set(sourceSpec.args.map((arg) => arg.arg));
  const targetSpecs = spec.args.filter((arg) => !argumentNames.has(arg.arg));
  const targetIsBlank = targetSpecs.some((arg) => blankParameterKeys.has(arg.parameterKey ?? arg.arg));
  const targetTexts = targetIsBlank ? [] : targetSpecs.map((arg) => ordinaryArgText(element, arg.parameterKey ?? arg.arg, refs));
  const target = targetIsBlank
    ? ""
    : targetTexts.length > 1 ? `[${targetTexts.join(", ")}]` : targetTexts[0] ?? "";
  return {
    header: `${spec.construction} ${target}(`,
    args: [
      ...spec.args.filter((arg) => argumentNames.has(arg.arg)).flatMap((arg) => {
        if (blankParameterKeys.has(arg.parameterKey ?? arg.arg)) return [{ key: arg.arg, text: `${arg.arg}: ` }];
        const serialized = serializeArg(element, arg, refs);
        return serialized ? [serialized] : [];
      }),
      ...commonArgs(element, refs).filter((arg) => arg.key === "enabled")
    ],
    close: ")",
    argumentSeparator: "comma"
  };
};

const transformCopyDraftStatement = (
  element: Extract<CadElement, { type: "copyLine" }>,
  refs: DslSerializerRefs,
  blankParameterKeys: ReadonlySet<string> = new Set()
): SerializedStatement => {
  const spec = constructionForElementType(element.type);
  const sources = blankParameterKeys.has("baseLineIds")
    ? [""]
    : element.baseLineIds.map(id => refs.token(id, element));
  const parts = sources.map((source, index) => `part${index === 0 ? "" : index + 1}: ${source}`);
  return {
    header: `transformCopy ${refs.name(element)}${modifierReferenceSuffix(element)}${layerReferenceSuffix(element, refs)}(`,
    args: [
      ...spec.args.filter(arg => arg.arg !== "parts").flatMap(arg => {
        if (blankParameterKeys.has(arg.arg)) return [{ key: arg.arg, text: `${arg.arg}: ` }];
        const serialized = serializeArg(element, arg, refs);
        return serialized ? [serialized] : [];
      }),
      { key: "parts", text: `parts: [${parts.join(", ")}]` },
      ...commonArgs(element, refs).filter(arg => arg.key === "enabled" || arg.key === "visible")
    ],
    close: ")",
    argumentSeparator: "comma"
  };
};

export const serializeElementStatementBlock = (
  element: CadElement,
  refs: DslSerializerRefs,
): SerializedStatement => {
  if (element.type === "copyLine") return transformCopyDraftStatement(element, refs);
  const spec = constructionForElement(element);
  if (spec.category === MUTATION_CATEGORY) return transformationStatement(element, spec, refs);
  if (spec.category === "group" || spec.category === "if" || spec.category === "for") {
    return containerStatement(element, spec, refs);
  }

  const common = commonArgs(element, refs, new Set(spec.args.map((arg) => arg.arg)));

  const header = `${[spec.category, refs.name(element)].filter(Boolean).join(" ")}${modifierReferenceSuffix(element)}${layerReferenceSuffix(element, refs)} = ${spec.construction}(`;
  return {
    header,
    args: [...constructionArgs(element, spec, refs), ...common],
    close: ")",
    argumentSeparator: "comma",
  };
};

/**
 * Draft counterpart to serializeElementStatementBlock for a command-line
 * creation session with one || more blank recipe steps. Every arg whose
 * parameter key is in `blankParameterKeys` is emitted as a bare `key: `
 * hole - bypassing ordinaryArgText/getParameterValue entirely, so the
 * meaningless factory-default value sitting in that field on `element` is
 * never read || interpreted as real data. Every other arg (filled recipe
 * steps, && construction args that never become recipe steps, like
 * offsetLine's `side`/`closed`) is formatted exactly like the complete-
 * element path. Container categories (group/if/for) never reach here -
 * those element types are excluded from creation recipes entirely.
 */
export const serializeElementStatementBlockWithBlanks = (
  element: CadElement,
  refs: DslSerializerRefs,
  blankParameterKeys: ReadonlySet<string>
): SerializedStatement => {
  if (element.type === "copyLine") return transformCopyDraftStatement(element, refs, blankParameterKeys);
  const spec = constructionForElement(element);
  if (spec.category === MUTATION_CATEGORY) return transformationStatement(element, spec, refs, blankParameterKeys);
  const common = commonArgs(element, refs, new Set(spec.args.map((argSpec) => argSpec.arg)));
  const header = `${[spec.category, refs.name(element)].filter(Boolean).join(" ")}${modifierReferenceSuffix(element)}${layerReferenceSuffix(element, refs)} = ${spec.construction}(`;
  const constructionArgsWithBlanks = spec.args
    .filter((argSpec) => !argSpec.positional)
    .flatMap((argSpec) => {
      const key = argSpec.parameterKey ?? argSpec.arg;
      if (blankParameterKeys.has(key)) return [{ key: argSpec.arg, text: `${argSpec.arg}: ` }];
      if (!shouldSerializeConstructionArg(element, argSpec)) return [];
      const serialized = serializeArg(element, argSpec, refs);
      return serialized ? [serialized] : [];
    });
  return {
    header,
    args: [...constructionArgsWithBlanks, ...common],
    close: ")",
    argumentSeparator: "comma",
  };
};

export const serializeElementStatementLogical = (element: CadElement, refs: DslSerializerRefs): string => {
  const statement = serializeElementStatementBlock(element, refs);
  if (!statement.close) return statement.header;
  const [first, ...rest] = statement.args;
  const separator = statement.argumentSeparator === "comma" ? ", " : " ";
  return `${statement.header}${[first?.text, ...rest.map((arg) => arg.text)].filter(Boolean).join(separator)})`;
};
