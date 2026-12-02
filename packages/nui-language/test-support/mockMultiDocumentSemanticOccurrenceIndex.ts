import { vi } from "vitest";

type SemanticOccurrenceIndexBuilder = typeof import("../src/document/multiDocumentLanguageQueries")
  .buildMultiDocumentSemanticOccurrenceIndex;

// Keep this partial mock beside Language Core tests so package consumers never
// reach through the public workspace entry to instrument its defining module.
vi.mock("../src/document/multiDocumentLanguageQueries", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/document/multiDocumentLanguageQueries")>();
  return {
    ...actual,
    buildMultiDocumentSemanticOccurrenceIndex: vi.fn(actual.buildMultiDocumentSemanticOccurrenceIndex)
  };
});

// Load the defining module after the mock is registered so package-owned tests
// can verify the public workspace entry exposes the same instrumented binding.
export const getDefiningModuleSemanticOccurrenceIndexBuilderForTest = async (): Promise<SemanticOccurrenceIndexBuilder> => {
  const definingModule = await import("../src/document/multiDocumentLanguageQueries");
  return definingModule.buildMultiDocumentSemanticOccurrenceIndex;
};
