import { describe, expect, it, vi } from "vitest";
import { compileDslDocument, parseDslSnapshot, readDslLocalPublicLayerResetWitness } from "@nuinuicad/nui-language";
import type { VscodeCanvasLayerVisibilityEdit } from "../../src/vscode/canvasLayerVisibilityProtocol";
import { applyCanvasLayerVisibilityEdit } from "./canvasLayerVisibilityFeature";

const makeFixture = () => {
  const sourceText = [
    "nui 1", "const Flag: boolean = false // keep", "const Alias: boolean = Flag",
    "layer Guide(visible: Alias)", "layer Mark(visible: Flag)"
  ].join("\r\n") + "\r\n";
  const sourceRevision = 8;
  const parsed = parseDslSnapshot({ normalizedSource: sourceText.replace(/\r\n/g, "\n"), sourceRevision }, true);
  const assignedStatementIds = new Map(parsed.statements.map((_, index) => [index, `native-layer:${index}`]));
  const compiled = compileDslDocument(sourceText, { preparsed: parsed, assignedStatementIds, sourceRevision });
  expect(compiled.diagnostics).toEqual([]);
  const documentUri = "file:///layer-test.nui", documentVersion = 17;
  const apply = vi.fn(async () => true);
  const port = { sourceText, documentUri, documentVersion, apply, isCurrent: vi.fn(() => true),
    authority: { compiled, sourceRevision, isCurrent: vi.fn(() => true), savedDependenciesAreCurrent: vi.fn(async () => true) } };
  const message: VscodeCanvasLayerVisibilityEdit = {
    type: "canvasLayerVisibilityEdit", documentUri, documentVersion, sourceRevision,
    operation: { targets: ["native-layer:3", "native-layer:4"].map(statementId => ({ kind: "declaration", statementId })), visible: true }
  };
  return { message, port, apply, sourceText };
};

describe("#2310 native Layer visibility transaction", () => {
  it("recompiles the candidate and dispatches one native edit for two shared source owners", async () => {
    const { message, port, apply, sourceText } = makeFixture();
    expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(true);
    const from = sourceText.indexOf("false");
    expect(apply).toHaveBeenCalledExactlyOnceWith(
      [{ from, to: from + 5, expectedText: "false", newText: "true" }],
      sourceText.replace("false", "true")
    );
    expect(port.authority.savedDependenciesAreCurrent).toHaveBeenCalledTimes(2);
  });

  it("does not dispatch a stale edit, including an observation superseded after candidate compilation", async () => {
    const { message, port, apply } = makeFixture();
    expect(await applyCanvasLayerVisibilityEdit({ ...message, sourceRevision: 999 }, port)).toBe(false);
    expect(await applyCanvasLayerVisibilityEdit({ ...message, documentUri: "file:///other.nui" }, port)).toBe(false);
    port.authority.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
  });

  it("does not treat a native refusal or a mismatched owner as a committed edit", async () => {
    const { message, port, apply } = makeFixture();
    const invalid = { ...message, operation: { ...message.operation,
      targets: [{ kind: "declaration" as const, statementId: "native-layer:1" }]
    } };
    expect(await applyCanvasLayerVisibilityEdit(invalid, port)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    apply.mockResolvedValueOnce(false);
    expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(false);
    expect(apply).toHaveBeenCalledTimes(1);
  });
});

describe("#2408 exact Source witness for an individual local public Layer reset", () => {
  const make = (eol: string, following = true) => {
    const override = "layer A.VisibleInk(visible: Show)";
    const sourceText = [
      "nui 1", "const Show: boolean = false", "layer Guide(visible: Show)",
      "module Piece() {", "  layer Ink(visible: true)",
      "  line Mark in Ink = segment(start: (0, 14), end: (32, 14))",
      "  export { layer VisibleInk: layer Ink }", "}",
      "instance A = Piece()", override,
      ...(following ? ["instance Peer = Piece()", "layer Peer.VisibleInk(visible: false)"] : [])
    ].join(eol);
    const normalizedSource = sourceText.replace(/\r\n/g, "\n");
    const compile = (owner: string, sourceRevision: number) => {
      const preparsed = parseDslSnapshot({ normalizedSource, sourceRevision }, true);
      const assignedStatementIds = new Map(preparsed.statements.map((_, index) => [index, `${owner}:${index}`]));
      const compiled = compileDslDocument(sourceText, { preparsed, assignedStatementIds, sourceRevision, stagedRootScalarReferenceRoles: true });
      expect(compiled.diagnostics.filter(diagnostic => diagnostic.severity === "error")).toEqual([]);
      return compiled;
    };
    const web = compile("webview", 8);
    const host = compile("host", 19);
    const row = web.document!.sourcePublicLayerVisibilityConfigurations!.find(slot => slot.reference === "A.VisibleInk")!;
    const hostRow = host.document!.sourcePublicLayerVisibilityConfigurations!.find(slot => slot.reference === "A.VisibleInk")!;
    expect(row.layerStatementId).not.toBe(hostRow.layerStatementId);
    expect(row.instancePath).not.toEqual(hostRow.instancePath);
    const webTarget = { kind: "public" as const, reference: row.reference,
      layerStatementId: row.layerStatementId, instancePath: row.instancePath };
    const witness = readDslLocalPublicLayerResetWitness(web, webTarget);
    if (!witness) throw new Error("expected Source witness for selected override");
    const message = {
      type: "canvasLayerVisibilityEdit", documentUri: "file:///isolated-layer-2408.nui", documentVersion: 1,
      sourceRevision: 8, normalizedSource,
      operation: { targets: [webTarget], visible: true, resetToDefault: true },
      localPublicResetWitness: witness
    } as const;
    const apply = vi.fn(async () => true);
    const port = { sourceText, documentUri: message.documentUri, documentVersion: 1, isCurrent: vi.fn(() => true), apply,
      authority: { compiled: host, sourceRevision: 19, isCurrent: vi.fn(() => true),
        savedDependenciesAreCurrent: vi.fn(async () => true) } };
    return { message, port, apply, expected: sourceText.replace(override, ""), override };
  };

  it.each([["\n", true], ["\n", false], ["\r\n", true]] as const)(
    "uses the Host-owned public slot without sharing IDs (%j following=%s)", async (eol, following) => {
      const { message, port, apply, expected, override } = make(eol, following);
      expect(await applyCanvasLayerVisibilityEdit({ ...message, localPublicResetWitness: undefined }, port)).toBe(false);
      expect(apply).not.toHaveBeenCalled();
      expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(true);
      const start = port.sourceText.indexOf(override);
      expect(apply).toHaveBeenCalledExactlyOnceWith([
        { from: start, to: start + override.length, expectedText: override, newText: "" }
      ], expected);
    }
  );
  it("does not use a stale, edited, graph-owned, batch, or mixed-owner witness", async () => {
    const { message, port, apply, expected } = make("\r\n");
    const { localPublicResetWitness: witness } = message;
    const normalized = message.normalizedSource;
    const peerText = "instance Peer = Piece()";
    const peerFrom = normalized.indexOf(peerText);
    const host = port.authority.compiled;
    const hostPeer = host.document!.sourcePublicLayerVisibilityConfigurations!.find(slot => slot.reference === "Peer.VisibleInk")!;
    const otherLayerIndex = host.statements.findIndex(statement => statement.kind === "layerDeclaration" && statement.name === "Guide");
    const otherLayerId = host.statementMap?.statementIdByStatementIndex?.get(otherLayerIndex);
    if (!otherLayerId) throw new Error("expected separate Host-owned Layer");
    const bad = [
      { ...message, documentUri: "file:///other.nui" },
      { ...message, documentVersion: 2 },
      { ...message, normalizedSource: undefined },
      { ...message, normalizedSource: normalized.replace("Show: boolean = false", "Show: boolean = true") },
      { ...message, graphRevision: 3 },
      { ...message, operation: { ...message.operation, resetToDefault: false } },
      { ...message, operation: { ...message.operation, targets: [...message.operation.targets, ...message.operation.targets] } },
      { ...message, localPublicResetWitness: { ...witness, extra: true } },
      { ...message, localPublicResetWitness: { ...witness, receiver: { from: peerFrom, to: peerFrom + peerText.length } } },
      { ...message, localPublicResetWitness: { ...witness, layer: { ...witness.layer, from: witness.layer.from + 1 } } },
      { ...message, localPublicResetWitness: { ...witness, configuration: { ...witness.configuration, to: witness.configuration.to - 1 } } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0], reference: "Peer.VisibleInk" }] } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0],
        layerStatementId: hostPeer.layerStatementId, instancePath: hostPeer.instancePath }] } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0],
        layerStatementId: hostPeer.layerStatementId, instancePath: hostPeer.instancePath }] },
        localPublicResetWitness: { ...witness, sender: {
          layerStatementId: hostPeer.layerStatementId, receiverStatementId: hostPeer.instancePath[0]!
        } } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0], layerStatementId: otherLayerId }] },
        localPublicResetWitness: { ...witness, sender: { ...witness.sender, layerStatementId: otherLayerId } } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0], layerStatementId: "other-webview-id" }] } },
      { ...message, operation: { ...message.operation, targets: [{ ...message.operation.targets[0], instancePath: [""] }] } }
    ];
    for (const request of bad) expect(await applyCanvasLayerVisibilityEdit(request, port)).toBe(false);
    expect(apply).not.toHaveBeenCalled();

    port.authority.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(false);
    expect(apply).not.toHaveBeenCalled();
    apply.mockResolvedValueOnce(false);
    expect(await applyCanvasLayerVisibilityEdit(message, port)).toBe(false);
    expect(apply).toHaveBeenCalledExactlyOnceWith(expect.any(Array), expected);
  });

});

it("#2403 accepts one exact root name edit without rewriting a shared binding or accepting stale work", async () => {
  const fixture = makeFixture();
  const edit = { ...fixture.message, operation: { visible: false, targets: [{ kind: "name" as const, name: "Guide" }] } };
  expect(await applyCanvasLayerVisibilityEdit({ ...edit, operation: {
    ...edit.operation, targets: [...edit.operation.targets, { kind: "default" }]
  } }, fixture.port)).toBe(false);
  expect(await applyCanvasLayerVisibilityEdit({
    ...edit, operation: { ...edit.operation, targets: [{ kind: "name", name: "Guide.Bad" }] }
  }, fixture.port)).toBe(false);
  expect(await applyCanvasLayerVisibilityEdit({ ...edit, sourceRevision: 99 }, fixture.port)).toBe(false);
  fixture.port.authority.savedDependenciesAreCurrent.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
  expect(await applyCanvasLayerVisibilityEdit(edit, fixture.port)).toBe(false);
  expect(fixture.apply).not.toHaveBeenCalled();
  expect(await applyCanvasLayerVisibilityEdit(edit, fixture.port)).toBe(true);
  const offset = fixture.sourceText.length;
  const newText = "layer all Guide(visible: false)\r\n";
  expect(fixture.apply).toHaveBeenCalledExactlyOnceWith(
    [{ from: offset, to: offset, expectedText: "", newText }], fixture.sourceText + newText
  );
});
