import { describe, expect, it, vi } from "vitest";

type SnippetEvent =
  | { kind: "text"; text: string }
  | { kind: "tabstop"; index: number }
  | { kind: "placeholder"; text: string; index: number };

vi.mock("vscode", () => {
  class SnippetString {
    public readonly events: SnippetEvent[] = [];
    public value = "";

    appendText(text: string): this {
      this.events.push({ kind: "text", text });
      this.value += text;
      return this;
    }

    appendTabstop(index: number): this {
      this.events.push({ kind: "tabstop", index });
      this.value += "$" + index;
      return this;
    }

    appendPlaceholder(text: string, index: number): this {
      this.events.push({ kind: "placeholder", text, index });
      this.value += "${" + index + ":" + text + "}";
      return this;
    }
  }

  return { SnippetString };
}, { virtual: true });

import * as vscode from "vscode";
import {
  createSourceCreationSnippet,
  insertSourceCreationSnippet,
  insertSourceExtractSnippet
} from "./sourceCreationSnippetAdapter";
import { sourceCreationTemplatePlanForLegacyCommand } from "../../src/commands/sourceCreationTemplatePlan";
import { materializeSourceCreationTemplate } from "../../src/commands/sourceCreationTemplateMaterializer";
import { sourceExtractTemplate } from "../../src/commands/sourceExtractTemplate";

const materializeLine = () => {
  const plan = sourceCreationTemplatePlanForLegacyCommand("addLine");
  expect(plan).not.toBeNull();
  const materialization = materializeSourceCreationTemplate(plan!, 0);
  expect(materialization).not.toBeNull();
  return materialization!;
};

const materializeFor = (commandId: string, formIndex = 0) => {
  const plan = sourceCreationTemplatePlanForLegacyCommand(commandId);
  expect(plan, commandId).not.toBeNull();
  const materialization = materializeSourceCreationTemplate(plan!, formIndex);
  expect(materialization, `${commandId} form ${formIndex}`).not.toBeNull();
  return materialization!;
};

describe("Source snippet adapter", () => {
  it("keeps Create Geometry on the existing dynamic snippet insertion adapter", () => {
    const snippet = createSourceCreationSnippet(materializeLine(), {
      prefixText: "\n  ",
      appendNewline: true
    }) as unknown as { value: string; events: SnippetEvent[] };

    expect(snippet).toBeInstanceOf(vscode.SnippetString);
    expect(snippet.value.startsWith("\n  line $1 = segment(")).toBe(true);
    expect(snippet.value.endsWith(")\n")).toBe(true);
    expect(snippet.events.filter((event) => event.kind === "tabstop").length).toBeGreaterThan(0);
  });

  it("preserves selected construction forms and transformation target tabstops", () => {
    const tangent = createSourceCreationSnippet(materializeFor("addLineTangentOffsetPoint", 1)) as unknown as { value: string };
    expect(tangent.value).toBe([
      "point $1 = tangentOffset(",
      "  line: $2,",
      "  base: $3,",
      "  curveSide: $4,",
      "  distance: $5",
      ")"
    ].join("\n"));
    expect(tangent.value).not.toContain("angle:");

    const joinedPath = createSourceCreationSnippet(materializeFor("addJoinedPath")) as unknown as { value: string };
    expect(joinedPath.value).toBe([
      "line $1 = join(",
      "  paths: $2,",
      "  closed: false",
      ")"
    ].join("\n"));

    const move = createSourceCreationSnippet(materializeFor("addMove")) as unknown as { value: string };
    expect(move.value).toMatch(/^move \$1\(/);
    expect(move.value).toContain("angleDeg: $5");
  });

  it("inserts one dynamic Create Geometry snippet at the requested position", async () => {
    const insertSnippet = vi.fn().mockResolvedValue(true);
    const editor = { insertSnippet } as unknown as vscode.TextEditor;
    const position = { line: 4, character: 7 } as vscode.Position;

    await expect(insertSourceCreationSnippet(editor, materializeLine(), position)).resolves.toBe(true);

    expect(insertSnippet).toHaveBeenCalledOnce();
    expect(insertSnippet.mock.calls[0]?.[1]).toBe(position);
    expect((insertSnippet.mock.calls[0]?.[0] as unknown as { value: string }).value).toContain("line $1 = segment(");
  });

  it("retains the Extract placeholder adapter for Create Geometry", () => {
    const insertSnippet = vi.fn().mockResolvedValue(true);
    const editor = { insertSnippet } as unknown as vscode.TextEditor;
    const position = { line: 1, character: 3 } as vscode.Position;

    insertSourceExtractSnippet(editor, sourceExtractTemplate(1), position);

    const snippet = insertSnippet.mock.calls[0]?.[0] as unknown as { value: string };
    expect(snippet.value).toContain("extract ${1:Extract}(");
    expect(snippet.value).toContain("${3:middle}: ${4:Cut1}..${5:Cut2}");
    expect(insertSnippet).toHaveBeenCalledWith(snippet, position);
  });
});
