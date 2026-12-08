import { describe, expect, it } from "vitest";
import { classifyDslCaretHit, preferredDslCaretHits, selectDslCaretTarget } from "../../packages/nui-language/src/dsl/dslCaretTarget";

describe("#2141 shared Source caret boundary", () => {
  it.each([",", " ,", ")", "\n", ""])("admits start, interior and exact end before %j", suffix => {
    const source = "ABC" + suffix;
    const span = { from: 0, to: 3 };
    expect(classifyDslCaretHit(span, 0, source.length)).toBe("inside");
    expect(classifyDslCaretHit(span, 1, source.length)).toBe("inside");
    expect(classifyDslCaretHit(span, 3, source.length)).toBe("terminal");
    expect(classifyDslCaretHit(span, 4, source.length)).toBe("none");
  });

  it("uses normalized UTF-16 coordinates without moving the caret or changing the span", () => {
    const raw = "// 🧵\r\nABC";
    const normalized = raw.replace(/\r\n/g, "\n");
    const span = Object.freeze({ from: 6, to: 9 });
    expect(normalized.slice(span.from, span.to)).toBe("ABC");
    expect(classifyDslCaretHit(span, 5, normalized.length)).toBe("none");
    expect(classifyDslCaretHit(span, 6, normalized.length)).toBe("inside");
    expect(classifyDslCaretHit(span, 9, normalized.length)).toBe("terminal");
    expect(classifyDslCaretHit(span, raw.length, normalized.length)).toBe("none");
  });

  it("rejects empty, malformed and out-of-source ranges/positions", () => {
    const span = { from: 2, to: 5 };
    for (const position of [-1, 1, 2.5, 6, Infinity, NaN]) {
      expect(classifyDslCaretHit(span, position, 5)).toBe("none");
    }
    for (const invalid of [{ from: 2, to: 2 }, { from: 4, to: 3 }, { from: -1, to: 5 },
      { from: 0, to: 7 }, { from: 0, to: 4.5 }, { from: 0, to: Infinity }]) {
      expect(classifyDslCaretHit(invalid, 2, 5)).toBe("none");
    }
  });

  it("prioritizes an eligible inside hit and refuses ties at either priority", () => {
    const left = { id: "left", span: { from: 0, to: 2 } };
    const anotherLeft = { id: "anotherleft", span: { from: 1, to: 2 } };
    const right = { id: "right", span: { from: 2, to: 5 } };
    const anotherRight = { id: "anotherright", span: { from: 2, to: 4 } };
    expect(selectDslCaretTarget([left], 2, 5)).toBe(left);
    expect(selectDslCaretTarget([left, anotherLeft], 2, 5)).toBeUndefined();
    for (const items of [[left, anotherLeft, right], [right, left, anotherLeft]]) {
      expect(selectDslCaretTarget(items, 2, 5)).toBe(right);
    }
    expect(selectDslCaretTarget([right, anotherRight, left], 2, 5)).toBeUndefined();
    // The semantic owner may now choose its shortest hit, but a shorter
    // terminal range cannot compete with either containing range.
    expect(preferredDslCaretHits([anotherLeft, right, left, anotherRight], candidate => candidate.span, 2, 5))
      .toEqual([right, anotherRight]);
    expect(selectDslCaretTarget([left, right], 6, 6)).toBeUndefined();
  });
});
