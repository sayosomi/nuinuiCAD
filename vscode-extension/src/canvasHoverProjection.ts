import {
  geometryHoverUnavailablePresentation,
  type GeometryHoverPresentation,
  type GeometryHoverRow,
  type GeometryHoverTable
} from "../../src/geometry/geometryHoverPresentation";
import type { CadElement } from "../../src/types/geometry";
import type { CanvasHoverGraphIdentity } from "../../src/vscode/canvasHoverProtocol";

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export const canvasHoverPositiveInteger = (value: unknown): value is number =>
  typeof value === "number" && Number.isSafeInteger(value) && value > 0;

const atom = (value: unknown): value is string => {
  if (typeof value !== "string" || value.length === 0 || /[<>]/.test(value)) return false;
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code < 32 || code === 127) return false;
  }
  return true;
};

const displayValue = (value: unknown): value is string =>
  atom(value) && !/(?:^|[^\w])(?:NaN|[+-]?Infinity|∞)(?:$|[^\w])/.test(value);

const statusValues = new Set(["Inactive", "Disabled", "Hidden", "Error", "Warning"]);

export const currentCanvasHoverGraphIdentity = (value: unknown, expected: CanvasHoverGraphIdentity): boolean =>
  record(value) && value.hostDocumentUri === expected.hostDocumentUri &&
  value.graphRevision === expected.graphRevision && value.sourceRevision === expected.sourceRevision;

const tableFor = (value: unknown): GeometryHoverTable | null => {
  if (!record(value) || !Array.isArray(value.headers) || !value.headers.length ||
      !value.headers.every(atom) || !Array.isArray(value.rows)) return null;
  const headers: string[] = value.headers;
  const rows: string[][] = [];
  for (const row of value.rows) {
    if (!Array.isArray(row) || row.length !== headers.length || !row.every(displayValue)) return null;
    rows.push([...row]);
  }
  return { headers: [...headers], rows };
};

/** Authenticate each wire owner against the Host's exact artifact before
 * storing any row. Only a verified Host runtime ID may become a link. */
export const canvasHoverProjectionFor = (
  targets: unknown,
  ownerKeyByRuntimeId: ReadonlyMap<string, string>,
  elementFor: (id: string) => CadElement | undefined
): ReadonlyMap<string, GeometryHoverPresentation> | null => {
  if (!Array.isArray(targets) || targets.length > ownerKeyByRuntimeId.size) return null;
  const runtimeByOwnerKey = new Map([...ownerKeyByRuntimeId].map(([id, key]) => [key, id]));
  if (runtimeByOwnerKey.size !== ownerKeyByRuntimeId.size) return null;
  const projection = new Map<string, GeometryHoverPresentation>();
  for (const value of targets) {
    if (!record(value) || typeof value.ownerKey !== "string" || !Array.isArray(value.statuses) ||
        value.statuses.some(status => typeof status !== "string" || !statusValues.has(status)) ||
        new Set(value.statuses).size !== value.statuses.length || !record(value.availability)) return null;
    const id = runtimeByOwnerKey.get(value.ownerKey);
    const element = id && elementFor(id);
    if (!id || !element || projection.has(id)) return null;
    const { heading } = geometryHoverUnavailablePresentation(element);
    const statuses: string[] = [...value.statuses];
    const availability = value.availability;
    if (availability.kind === "not-evaluated" || availability.kind === "unavailable") {
      projection.set(id, { heading, statuses, availability: { kind: availability.kind } });
      continue;
    }
    if (availability.kind !== "geometry" || !Array.isArray(availability.rows)) return null;
    const rows: GeometryHoverRow[] = [];
    for (const row of availability.rows) {
      if (!record(row) || !atom(row.label)) return null;
      if (row.kind === "value") {
        if (!displayValue(row.value)) return null;
        rows.push({ kind: "value", label: row.label, value: row.value });
      } else if (row.kind === "references") {
        if (!Array.isArray(row.references)) return null;
        const references = [];
        for (const ref of row.references) {
          if (!record(ref) || !atom(ref.label)) return null;
          const linkedId = typeof ref.ownerKey === "string" ? runtimeByOwnerKey.get(ref.ownerKey) : undefined;
          if (ref.ownerKey !== undefined && !linkedId) return null;
          references.push({ label: ref.label, elementId: linkedId ?? "" });
        }
        rows.push({ kind: "references", label: row.label, references });
      } else return null;
    }
    const table = availability.table === undefined ? undefined : tableFor(availability.table);
    if (table === null) return null;
    projection.set(id, { heading, statuses, availability: { kind: "geometry", rows, ...(table ? { table } : {}) } });
  }
  return projection;
};
