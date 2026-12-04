import { vi } from "vitest";
import * as canonicalTypoQuery from "../src/dsl/dslTypoSuggestionQuery";

// Observe the actual defining binding without exposing it as a host dependency.
export const spyOnDslTypoSuggestionQuery = () => vi.spyOn(canonicalTypoQuery, "queryDslTypoSuggestions");
