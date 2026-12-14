import { describe, expect, it, vi } from "vitest";
import { compileDslDocument, parseDslSnapshot } from "@nuinuicad/nui-language";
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
