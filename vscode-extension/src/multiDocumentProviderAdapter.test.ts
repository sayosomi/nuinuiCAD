import { afterEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  warning: vi.fn(),
  quickPick: vi.fn(),
  host: null as null | {
    provideDefinition: ReturnType<typeof vi.fn>;
    provideReferences: ReturnType<typeof vi.fn>;
    prepareRename: ReturnType<typeof vi.fn>;
    provideRenameEdits: ReturnType<typeof vi.fn>;
  }
}));

vi.mock("vscode", () => ({ window: { showWarningMessage: mocks.warning, showQuickPick:mocks.quickPick } }));
vi.mock("./multiDocumentHost", () => ({
  activeVscodeMultiDocumentHost: () => mocks.host
}));

import type * as vscode from "vscode";
import { createNuiDefinitionProvider } from "./definitionProvider";
import { createNuiReferenceProvider } from "./referenceProvider";
import { createNuiRenameProvider } from "./renameProvider";

const document = {
  fileName: "/tmp/root.nui",
  version: 1,
  getText: () => "nui 1",
  uri: { scheme: "file", toString: () => "file:///tmp/root.nui" }
} as vscode.TextDocument;

const position = { line: 2, character: 5 } as vscode.Position;
const unusedSessionFor = vi.fn(() => {
  throw new Error("single-document fallback must not run when the multi-document host handles the query");
});

const hostFor = () => ({
  provideDefinition: vi.fn(),
  provideReferences: vi.fn(),
  prepareRename: vi.fn(),
  provideRenameEdits: vi.fn()
});

afterEach(() => {
  mocks.host = null;
  unusedSessionFor.mockClear();
  mocks.warning.mockReset();
  mocks.quickPick.mockReset();
});

describe("VS Code multi-document provider adapters", () => {
  it("uses a handled multi-document Definition result without running the single-document session", async () => {
    const host = hostFor();
    const definition = [{ targetUri: "file:///tmp/library.nui" }] as unknown as vscode.DefinitionLink[];
    host.provideDefinition.mockResolvedValue({ handled: true, value: definition });
    mocks.host = host;

    const provider = createNuiDefinitionProvider(unusedSessionFor as never);
    const result = await provider.provideDefinition(document, position, undefined as never);

    expect(result).toBe(definition);
    expect(host.provideDefinition).toHaveBeenCalledWith(document, position, undefined);
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });

  it("passes includeDeclaration through to a handled multi-document References result", async () => {
    const host = hostFor();
    const references = [{ uri: "file:///tmp/library.nui" }] as unknown as vscode.Location[];
    host.provideReferences.mockResolvedValue({ handled: true, value: references });
    mocks.host = host;

    const provider = createNuiReferenceProvider(unusedSessionFor as never);
    const result = await provider.provideReferences(
      document,
      position,
      { includeDeclaration: true },
      undefined as never
    );

    expect(result).toBe(references);
    expect(host.provideReferences).toHaveBeenCalledWith(document, position, true, undefined);
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });

  it("#2915 suppresses a partial References result and notice when the requesting document changes before delivery", async () => {
    const host=hostFor();
    mocks.host=host;
    let version=1,source="nui 1";
    const current={...document,get version(){return version;},getText:()=>source} as vscode.TextDocument;
    const locations=[{uri:"file:///tmp/library.nui"}];
    host.provideReferences.mockImplementationOnce(async()=>{
      version++;
      source+="\n// edit";
      return {handled:true,value:locations,partial:{files:[{file:"/tmp/bad.nui",reason:"invalid"}],workspaceEnumerationFailed:false}};
    });
    const provider=createNuiReferenceProvider(unusedSessionFor as never,()=>"en");
    expect(await provider.provideReferences(current,position,{includeDeclaration:true},undefined as never)).toEqual([]);
    expect(mocks.warning).not.toHaveBeenCalled();
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });

  it("#2915 uses the common persistent Quick Input for the full unchecked-file list",async()=>{
    const host=hostFor();
    mocks.host=host;
    const files=[{file:"bad.nui",reason:"invalid"},{file:"missing.nui",reason:"unreadable"},
      {file:"unavailable.nui",reason:"unavailable"},{file:"later.nui",reason:"invalid"}];
    host.provideReferences.mockResolvedValue({handled:true,value:[],partial:{files,workspaceEnumerationFailed:false}});
    mocks.warning.mockResolvedValue("Unchecked files");
    const provider=createNuiReferenceProvider(unusedSessionFor as never,()=>"en");
    expect(await provider.provideReferences(document,position,{includeDeclaration:false},undefined as never)).toEqual([]);
    await vi.waitFor(()=>expect(mocks.quickPick).toHaveBeenCalledWith(
      ["bad.nui (invalid source)","missing.nui (unreadable)","unavailable.nui (analysis unavailable)","later.nui (invalid source)"],
      {placeHolder:"Unchecked files",ignoreFocusOut:true}));
  });

  it("passes the native token through and avoids fallback when a request is cancelled", async () => {
    const host = hostFor();
    mocks.host = host;
    let cancelled = false;
    const token: vscode.CancellationToken = {
      get isCancellationRequested() { return cancelled; },
      onCancellationRequested: () => ({ dispose: vi.fn() })
    };
    const definition = createNuiDefinitionProvider(unusedSessionFor as never);
    const references = createNuiReferenceProvider(unusedSessionFor as never);
    host.provideDefinition.mockImplementationOnce(async () => {
      cancelled = true;
      return { handled: false };
    });
    expect(await definition.provideDefinition(document, position, token)).toBeUndefined();
    expect(host.provideDefinition).toHaveBeenCalledWith(document, position, token);

    cancelled = false;
    host.provideReferences.mockImplementationOnce(async () => {
      cancelled = true;
      return { handled: false };
    });
    expect(await references.provideReferences(document, position, { includeDeclaration: false }, token)).toEqual([]);
    expect(host.provideReferences).toHaveBeenCalledWith(document, position, false, token);

    host.provideDefinition.mockClear();
    host.provideReferences.mockClear();
    expect(await definition.provideDefinition(document, position, token)).toBeUndefined();
    expect(await references.provideReferences(document, position, { includeDeclaration: true }, token)).toEqual([]);
    expect(host.provideDefinition).not.toHaveBeenCalled();
    expect(host.provideReferences).not.toHaveBeenCalled();
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });

  it.each([
    ["en", "Rename rejected: 'S' already exists in this scope on line 6. Choose a different name."],
    ["ja", "名前を変更できませんでした。'S' はこのスコープの 6 行目にすでに存在します。別の名前を指定してください。"]
  ] as const)("#2275 relays handled graph Rename rejection in %s without fallback", async (locale, expected) => {
    const host = hostFor();
    host.provideRenameEdits.mockResolvedValue({
      handled: true,
      rejection: { reason: "same-scope-collision", conflictingName: "S", conflictingLine: 6 }
    });
    mocks.host = host;
    const provider = createNuiRenameProvider(unusedSessionFor as never, () => locale);
    await expect(provider.provideRenameEdits(document, position, "S", undefined as never)).rejects.toThrow(new Error(expected));
    expect(host.provideRenameEdits).toHaveBeenCalledExactlyOnceWith(document, position, "S");
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });

  it("uses handled multi-document prepare and edit results for Rename", async () => {
    const host = hostFor();
    const prepared = { range: { marker: "range" }, placeholder: "Pocket" } as unknown as {
      range: vscode.Range;
      placeholder: string;
    };
    const workspaceEdit = { marker: "workspace-edit" } as unknown as vscode.WorkspaceEdit;
    host.prepareRename.mockResolvedValue({ handled: true, value: prepared });
    host.provideRenameEdits.mockResolvedValue({ handled: true, value: workspaceEdit });
    mocks.host = host;

    const provider = createNuiRenameProvider(unusedSessionFor as never);
    const prepareResult = await provider.prepareRename?.(document, position, undefined as never);
    const editResult = await provider.provideRenameEdits(
      document,
      position,
      "PocketRenamed",
      undefined as never
    );

    expect(prepareResult).toBe(prepared);
    expect(editResult).toBe(workspaceEdit);
    expect(host.prepareRename).toHaveBeenCalledWith(document, position);
    expect(host.provideRenameEdits).toHaveBeenCalledWith(document, position, "PocketRenamed");
    expect(unusedSessionFor).not.toHaveBeenCalled();
  });
});
