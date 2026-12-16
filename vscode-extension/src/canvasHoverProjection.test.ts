import { describe, expect, it } from "vitest";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { canvasHoverProjectionFor } from "./canvasHoverProjection";
import { localCanvasHoverOwners } from "../../src/vscode/canvasHoverPublication";

const setup = () => {
  const compiled = compileDslDocument("nui 1\npoint O = coordinate(x: 0, y: 0)\nline OP = segment(start: O, end: (3, 4))");
  const elements = compiled.document!.elements;
  const owners = localCanvasHoverOwners(compiled);
  const [o, op] = elements;
  if (!o || !op || owners.size !== 2) throw new Error("invalid projection fixture");
  const oOwner = owners.get(o.id)!;
  const opOwner = owners.get(op.id)!;
  const line = {
    ownerKey: opOwner, statuses: ["Warning"],
    availability: {
      kind: "geometry",
      rows: [
        { kind: "value", label: "長さ", value: "5 mm" },
        { kind: "references", label: "Source", references: [{ label: "O", ownerKey: oOwner }] }
      ],
      table: { headers: ["A", "B"], rows: [["P0", "(0, 0)"]] }
    }
  };
  const accept = (value: unknown) => canvasHoverProjectionFor(value, owners, id => elements.find(element => element.id === id));
  return { accept, line, o, op, oOwner };
};

describe("native Canvas Hover projection intake", () => {
  it("uses only the Host's heading and reference ID, and preserves structured display", () => {
    const { accept, line, o, op } = setup();
    expect(accept([{ ...line, heading: "untrusted" }])?.get(op.id)).toMatchObject({
      heading: expect.stringContaining("OP · "),
      statuses: ["Warning"],
      availability: {
        kind: "geometry",
        rows: [
          { kind: "value", label: "長さ", value: "5 mm" },
          { kind: "references", label: "Source", references: [{ elementId: o.id, label: "O" }] }
        ],
        table: line.availability.table
      }
    });
  });

  it("rejects foreign and repeated owners, non-finite or malformed rows, and forged references", () => {
    const { accept, line } = setup();
    expect(accept([line, line])).toBeNull();
    expect(accept([{ ...line, ownerKey: "foreign" }])).toBeNull();
    expect(accept([{ ...line, statuses: ["Unknown"] }])).toBeNull();
    for (const availability of [
      { ...line.availability, rows: [{ kind: "value", label: "length", value: "Infinity mm" }] },
      { ...line.availability, rows: [{ kind: "value", label: "length", value: Number.NaN }] },
      { ...line.availability, rows: [{ kind: "value", label: "length", value: "5 mm\n[run](command:other)" }] },
      { ...line.availability, rows: [{ kind: "references", label: "Source", references: [{ label: "O", ownerKey: "other" }] }] },
      { ...line.availability, table: { headers: ["A", "B"], rows: [["P0"]] } }
    ]) expect(accept([{ ...line, availability }])).toBeNull();
  });
});
