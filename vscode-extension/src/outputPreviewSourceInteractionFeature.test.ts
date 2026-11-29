import { describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  showTextDocument: vi.fn(),
  executeCommand: vi.fn()
}));

vi.mock("vscode", () => ({
  commands: { executeCommand: mocks.executeCommand },
  window: { showTextDocument: mocks.showTextDocument }
}));

import { createOutputPreviewSourceInteractionFeature } from "./outputPreviewSourceInteractionFeature";

describe("Output Preview Source insertion surface", () => {
  it("does not expose or dispatch the retired template insertion operation", () => {
    const feature = createOutputPreviewSourceInteractionFeature({
      isAuthorityCurrent: () => true,
      revalidateAuthority: async () => true,
      isOpenDocument: () => true,
      isNormalizedRangeSafe: () => true,
      visibleEditorFor: () => undefined,
      resyncOutputPreview: () => undefined
    });

    expect("handleInsertTemplate" in feature).toBe(false);
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    expect(mocks.executeCommand).not.toHaveBeenCalled();
  });
});
