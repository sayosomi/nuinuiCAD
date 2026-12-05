import { vi } from "vitest";
import * as publicApi from "../src/document/multiDocumentPublicApi";
import * as recordSemantics from "../src/document/multiDocumentRecordSemantics";

// The defining modules belong to Language Core. Outside tests use this
// support entry rather than importing internals or altering the public API.
export const observeMultiDocumentGraphWorkForTest = () => ({
  catalog: vi.spyOn(publicApi, "buildMultiDocumentPublicApiCatalog"),
  bind: vi.spyOn(recordSemantics, "bindDocumentRecordSemantics")
});
