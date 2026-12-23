import { describe, expect, it, vi } from "vitest";
import { sourceEditorTestFixture, sourceTestPanel, sourceTestPosition, sourceTestSelection } from "./sourceEditorTestFixture";
import { sourcePositionTestDocument } from "./sourcePositionTestDocument";

const mocks = vi.hoisted(() => ({
  registerCommand: vi.fn(),
  writable: true,
  executeCommand: vi.fn<(command: string, ...args: unknown[]) => Promise<void>>(() => Promise.resolve()),
  getConfiguration: vi.fn(),
  showErrorMessage: vi.fn(),
  showWarningMessage: vi.fn(),
  showInformationMessage: vi.fn(),
  showTextDocument: vi.fn(),
  commandHandler: undefined as (() => unknown) | undefined,
  activeEditorListeners: [] as Array<() => void>,
  selectionListeners: [] as Array<(event: { textEditor: unknown }) => void>
}));

vi.mock("vscode", () => {
  const disposable = () => ({ dispose: vi.fn() });
  return {
    commands: {
      registerCommand: mocks.registerCommand,
      executeCommand: mocks.executeCommand
    },
    workspace: {
      fs: { isWritableFileSystem: () => mocks.writable },
      getConfiguration: mocks.getConfiguration
    },
    window: {
      onDidChangeActiveTextEditor: (listener: () => void) => {
        mocks.activeEditorListeners.push(listener);
        return disposable();
      },
      onDidChangeTextEditorSelection: (listener: (event: { textEditor: unknown }) => void) => {
        mocks.selectionListeners.push(listener);
        return disposable();
      },
      tabGroups: {},
      visibleTextEditors: [],
      showTextDocument: mocks.showTextDocument,
      showErrorMessage: mocks.showErrorMessage,
      showWarningMessage: mocks.showWarningMessage,
      showInformationMessage: mocks.showInformationMessage
    },
    Disposable: {
      from: (...items: Array<{ dispose: () => void }>) => ({
        dispose: () => items.forEach((item) => item.dispose())
      })
    }
  };
});

import {
  collectInlineModuleSourceTargets,
  inlineModulePolicyForSettings,
  reproveInlineModuleCanvasTargets,
  registerVscodeInlineModuleCommandFeature,
  VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID,
  type InlineModuleCommandFeatureHost
} from "./inlineModuleCommandFeature";
import {
  createLanguageAnalysisSession,
  currentCompiledSemanticSnapshotFor
} from "./languageAnalysisSession";
import { inlineModuleCanvasTargetProofsFor } from "../../src/vscode/inlineModuleCanvas";
import * as inlineModulePlanner from "@nuinuicad/nui-language/document";
import { applyLineSplices, isLastGoodDslDocument, type LineSplice } from "@nuinuicad/nui-language/document";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { evaluateElements } from "../../src/geometry/evaluate";
import { buildEvaluationOptions } from "../../src/geometry/productionEvaluationContext";

const source = [
  "nui 1",
  "module Stamp() {",
  "  point Anchor = coordinate(x: 0, y: 0)",
  "}",
  "module Outer() {",
  "  instance Child = Stamp()",
  "}",
  "instance Top = Outer()",
  "point Ordinary = coordinate(x: 1, y: 1)"
].join("\n");

const positionAtOffset = (text: string, offset: number) => {
  const prefix = text.slice(0, offset);
  const line = prefix.split("\n").length - 1;
  return sourceTestPosition({ line, character: offset - (prefix.lastIndexOf("\n") + 1) });
};

const editorFor = (
  documentSource: string,
  selection: { start: number; end: number; active: number }
) => {
  const document = {
    ...sourcePositionTestDocument(1, documentSource, "/inline.nui"),
    offsetAt: (position: { line: number; character: number }) => {
      const lines = documentSource.split("\n");
      return lines.slice(0, position.line).reduce((total, line) => total + line.length + 1, 0) + position.character;
    }
  };
  return sourceEditorTestFixture(document, sourceTestSelection(
    positionAtOffset(documentSource, selection.start),
    positionAtOffset(documentSource, selection.end),
    positionAtOffset(documentSource, selection.active)
  ));
};

const sessionFor = (() => {
  const session = createLanguageAnalysisSession(source);
  return () => session;
})();

const canvasFixtureFor = (canvasSource: string) => {
  let currentSource = canvasSource;
  const document = {
    ...sourcePositionTestDocument(1, currentSource, "/canvas-inline.nui"),
    getText: () => currentSource
  };
  const position = positionAtOffset(currentSource, 0);
  const editor = sourceEditorTestFixture(document, sourceTestSelection(position, position, position));
  const producerSession = createLanguageAnalysisSession(canvasSource);
  const producerSourceSnapshot = {
    normalizedSource: canvasSource,
    sourceRevision: producerSession.getSourceRevision()
  };
  const producerCompiled = currentCompiledSemanticSnapshotFor(producerSession, producerSourceSnapshot)!.compiled;
  const consumerSession = createLanguageAnalysisSession(canvasSource);
  const runtimeEntry = producerCompiled.moduleMaterialization!.executionStatements.find((entry) => entry.type === "moduleInstance")!;
  const elements = [{
    id: runtimeEntry.runtimeElementId,
    name: runtimeEntry.statement.name,
    type: "moduleInstance",
    activity: "visible"
  }];
  const targets = inlineModuleCanvasTargetProofsFor({
    source: producerSourceSnapshot,
    compiled: producerCompiled,
    elements: elements as never,
    selectedElementIds: [runtimeEntry.runtimeElementId],
    moduleMaterialization: producerCompiled.moduleMaterialization
  });
  const postMessage = vi.fn<(message: unknown) => Promise<boolean>>(() => Promise.resolve(true));
  const endpoint = {
    document,
    panel: sourceTestPanel(postMessage, vi.fn()),
    isAuthoritativeReady: () => true
  };
  const apply = vi.fn(async (
    _editor: unknown,
    expectedVersion: number,
    expectedSource: string,
    splices: readonly LineSplice[]
  ) => {
    if (document.version !== expectedVersion || currentSource !== expectedSource) return false;
    currentSource = applyLineSplices(expectedSource, splices);
    document.version = expectedVersion + 1;
    consumerSession.replaceSource(currentSource);
    return true;
  });
  return {
    document,
    editor,
    endpoint,
    session: consumerSession,
    initialPublication: {
      type: "inlineModuleCanvasTargetsPublication" as const,
      documentVersion: 1,
      normalizedSource: canvasSource,
      targets
    },
    apply,
    postMessage,
    getCurrentSource: () => currentSource
  };
};

const flushContext = async (): Promise<void> => {
  await new Promise((resolve) => setTimeout(resolve, 0));
};

const latestContextValueFor = (key: string): boolean | undefined => {
  const calls = mocks.executeCommand.mock.calls.filter(([command, candidate]) =>
    command === "setContext" && candidate === key
  );
  return calls.at(-1)?.[2] as boolean | undefined;
};

describe("VS Code Inline Module command feature", () => {
  it("collects authored Module instances for selections and caret positions, including nested body instances", () => {
    const childOffset = source.indexOf("instance Child");
    const childEditor = editorFor(source, { start: childOffset, end: childOffset, active: childOffset });
    const child = collectInlineModuleSourceTargets(childEditor as never, sessionFor);
    expect(child?.targets).toHaveLength(1);
    const childEnd = source.indexOf("\n", childOffset);
    const terminal = collectInlineModuleSourceTargets(
      editorFor(source, { start: childEnd, end: childEnd, active: childEnd }) as never, sessionFor
    );
    expect(terminal?.targets).toEqual(child?.targets);

    const selectedEditor = editorFor(source, { start: 0, end: source.length, active: source.length });
    const selected = collectInlineModuleSourceTargets(selectedEditor as never, sessionFor);
    const compiled = currentCompiledSemanticSnapshotFor(sessionFor(), {
      normalizedSource: source,
      sourceRevision: sessionFor().getSourceRevision()
    })!.compiled!;
    const selectedNames = selected!.targets.map((target) => {
      const index = compiled.statementMap!.statementIndexByStatementId!.get(target.statementId)!;
      return compiled.statements[index]!.name;
    });
    expect(selectedNames).toEqual(["Child", "Top"]);
    expect(selectedNames).not.toContain("Ordinary");

    const ordinaryOffset = source.indexOf("point Ordinary");
    const ordinary = collectInlineModuleSourceTargets(
      editorFor(source, { start: ordinaryOffset, end: ordinaryOffset, active: ordinaryOffset }) as never,
      sessionFor
    );
    expect(ordinary?.targets).toEqual([]);
  });

  it("reads the three Inline Module settings with the settled defaults", () => {
    mocks.getConfiguration.mockReturnValue({
      get: (_key: string, fallback: unknown) => fallback
    });
    expect(inlineModulePolicyForSettings()).toEqual({
      emitOmittedBranchComments: true,
      includeHiddenInstances: false,
      includeDisabledInstances: false
    });
  });

  it("re-proves an independent Canvas proof against the current Host materialization", () => {
    const producerSession = createLanguageAnalysisSession(source);
    const producerSourceSnapshot = {
      normalizedSource: source,
      sourceRevision: producerSession.getSourceRevision()
    };
    const producerCompiled = currentCompiledSemanticSnapshotFor(producerSession, producerSourceSnapshot)!.compiled;
    const consumerSession = createLanguageAnalysisSession(source);
    const consumerSourceSnapshot = {
      normalizedSource: source,
      sourceRevision: consumerSession.getSourceRevision()
    };
    const consumerCompiled = currentCompiledSemanticSnapshotFor(consumerSession, consumerSourceSnapshot)!.compiled;
    const producerRuntimeEntry = producerCompiled.moduleMaterialization!.executionStatements.find((entry) => entry.type === "moduleInstance");
    const consumerRuntimeEntry = consumerCompiled.moduleMaterialization!.executionStatements.find((entry) => entry.type === "moduleInstance");
    expect(producerRuntimeEntry && consumerRuntimeEntry).toBeDefined();
    if (!producerRuntimeEntry || !consumerRuntimeEntry) return;

    const proofs = inlineModuleCanvasTargetProofsFor({
      source: producerSourceSnapshot,
      compiled: producerCompiled,
      elements: [{
        id: producerRuntimeEntry.runtimeElementId,
        name: producerRuntimeEntry.statement.name,
        type: "moduleInstance",
        activity: "visible"
      } as never],
      selectedElementIds: [producerRuntimeEntry.runtimeElementId],
      moduleMaterialization: producerCompiled.moduleMaterialization
    });
    expect(proofs).toHaveLength(1);

    const producerStatementId = proofs[0]!.sourceStatementId;
    const consumerStatementId = consumerCompiled.statementMap!.statementIdByStatementIndex!.get(
      proofs[0]!.sourceStatementIndex
    );
    expect(producerStatementId).not.toBe(consumerStatementId);
    expect(producerRuntimeEntry.runtimeElementId).not.toBe(consumerRuntimeEntry.runtimeElementId);

    const publication = {
      type: "inlineModuleCanvasTargetsPublication" as const,
      documentVersion: 1,
      normalizedSource: source,
      targets: proofs
    };
    expect(reproveInlineModuleCanvasTargets({
      publication,
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([
      { documentKey: null, statementId: consumerStatementId }
    ]);

    expect(reproveInlineModuleCanvasTargets({
      publication: {
        ...publication,
        targets: [{ ...proofs[0]!, sourceStatementId: "stale-canvas-id" }]
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([{ documentKey: null, statementId: consumerStatementId }]);

    expect(reproveInlineModuleCanvasTargets({
      publication: { ...publication, normalizedSource: `${source}\n` },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication,
      source: { ...consumerSourceSnapshot, sourceRevision: consumerSourceSnapshot.sourceRevision + 1 },
      compiled: consumerCompiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: {
        ...publication,
        targets: [{ ...proofs[0]!, sourceStatementPath: [proofs[0]!.sourceStatementPath[0]! + 1] }]
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: {
        ...publication,
        targets: [{ ...proofs[0]!, sourceStatementIndex: proofs[0]!.sourceStatementIndex + 1 }]
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: {
        ...publication,
        targets: [{
          ...proofs[0]!,
          sourceRange: { from: proofs[0]!.sourceRange.from, to: proofs[0]!.sourceRange.to + 1 }
        }]
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: { ...publication, targets: [proofs[0]!, proofs[0]!] },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);

    const consumerMaterialization = consumerCompiled.moduleMaterialization!;
    const consumerOrigin = consumerMaterialization.originByRuntimeElementId.get(
      consumerRuntimeEntry.runtimeElementId
    );
    expect(consumerOrigin).toBeDefined();
    if (!consumerOrigin) return;
    const ambiguousOrigins = new Map(consumerMaterialization.originByRuntimeElementId);
    ambiguousOrigins.set("ambiguous-runtime", consumerOrigin);
    const ambiguousCompiled = {
      ...consumerCompiled,
      moduleMaterialization: {
        ...consumerMaterialization,
        originByRuntimeElementId: ambiguousOrigins
      }
    };
    expect(reproveInlineModuleCanvasTargets({
      publication,
      source: consumerSourceSnapshot,
      compiled: ambiguousCompiled
    })).toEqual([]);
  });

  it("rejects the whole multi-target publication when one structural proof fails", () => {
    const producerSession = createLanguageAnalysisSession(source);
    const producerSourceSnapshot = {
      normalizedSource: source,
      sourceRevision: producerSession.getSourceRevision()
    };
    const producerCompiled = currentCompiledSemanticSnapshotFor(producerSession, producerSourceSnapshot)!.compiled;
    const consumerSession = createLanguageAnalysisSession(source);
    const consumerSourceSnapshot = {
      normalizedSource: source,
      sourceRevision: consumerSession.getSourceRevision()
    };
    const consumerCompiled = currentCompiledSemanticSnapshotFor(consumerSession, consumerSourceSnapshot)!.compiled;
    const producerRuntimeEntries = producerCompiled.moduleMaterialization!.executionStatements.filter(
      (entry) => entry.type === "moduleInstance"
    );
    expect(producerRuntimeEntries.length).toBeGreaterThanOrEqual(2);
    if (producerRuntimeEntries.length < 2) return;

    const proofs = inlineModuleCanvasTargetProofsFor({
      source: producerSourceSnapshot,
      compiled: producerCompiled,
      elements: producerRuntimeEntries.map((entry) => ({
        id: entry.runtimeElementId,
        name: entry.statement.name,
        type: "moduleInstance",
        activity: "visible"
      })) as never,
      selectedElementIds: producerRuntimeEntries.map((entry) => entry.runtimeElementId),
      moduleMaterialization: producerCompiled.moduleMaterialization
    });
    expect(proofs).toHaveLength(2);
    if (proofs.length !== 2) return;

    const hostTargets = proofs.map((proof) => ({
      documentKey: null,
      statementId: consumerCompiled.statementMap!.statementIdByStatementIndex!.get(proof.sourceStatementIndex)
    }));
    expect(reproveInlineModuleCanvasTargets({
      publication: { type: "inlineModuleCanvasTargetsPublication", documentVersion: 1, normalizedSource: source, targets: [proofs[0]!] },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([hostTargets[0]]);
    expect(reproveInlineModuleCanvasTargets({
      publication: { type: "inlineModuleCanvasTargetsPublication", documentVersion: 1, normalizedSource: source, targets: [proofs[1]!] },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([hostTargets[1]]);

    const corruptedProofs = [
      proofs[0]!,
      { ...proofs[1]!, sourceStatementPath: [...proofs[1]!.sourceStatementPath, 999] }
    ];
    expect(reproveInlineModuleCanvasTargets({
      publication: {
        type: "inlineModuleCanvasTargetsPublication",
        documentVersion: 1,
        normalizedSource: source,
        targets: corruptedProofs
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([]);
  });

  it("rejects malformed runtime proofs without throwing", () => {
    const session = createLanguageAnalysisSession(source);
    const sourceSnapshot = {
      normalizedSource: source,
      sourceRevision: session.getSourceRevision()
    };
    const compiled = currentCompiledSemanticSnapshotFor(session, sourceSnapshot)!.compiled;
    const runtimeEntry = compiled.moduleMaterialization!.executionStatements.find((entry) => entry.type === "moduleInstance");
    expect(runtimeEntry).toBeDefined();
    if (!runtimeEntry) return;
    const proofs = inlineModuleCanvasTargetProofsFor({
      source: sourceSnapshot,
      compiled,
      elements: [{
        id: runtimeEntry.runtimeElementId,
        name: runtimeEntry.statement.name,
        type: "moduleInstance",
        activity: "visible"
      } as never],
      selectedElementIds: [runtimeEntry.runtimeElementId],
      moduleMaterialization: compiled.moduleMaterialization
    });
    expect(proofs).toHaveLength(1);
    if (proofs.length !== 1) return;
    const publication = {
      type: "inlineModuleCanvasTargetsPublication" as const,
      documentVersion: 1,
      normalizedSource: source,
      targets: proofs
    };

    expect(reproveInlineModuleCanvasTargets({
      publication: { ...publication, targets: [null as never] },
      source: sourceSnapshot,
      compiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: { ...publication, targets: ["not-a-proof" as never] },
      source: sourceSnapshot,
      compiled
    })).toEqual([]);
    expect(reproveInlineModuleCanvasTargets({
      publication: { ...publication, targets: [{ ...proofs[0]!, sourceRange: null as never }] },
      source: sourceSnapshot,
      compiled
    })).toEqual([]);
  });

  it("forwards the execution-time policy unchanged to the planner", async () => {
    const policySource = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance Hidden(visible: false) = Stamp()",
      "instance Disabled(enabled: false) = Stamp()"
    ].join("\n");
    const hiddenOffset = policySource.indexOf("instance Hidden");
    const editor = editorFor(policySource, { start: hiddenOffset, end: policySource.length, active: hiddenOffset });
    const session = createLanguageAnalysisSession(policySource);
    const apply = vi.fn(async () => true);
    const plannerSpy = vi.spyOn(inlineModulePlanner, "planInlineModule");
    mocks.getConfiguration.mockReturnValue({
      get: (key: string, fallback: unknown) => ({
        "inlineModule.emitOmittedBranchComments": false,
        "inlineModule.includeHiddenInstances": true,
        "inlineModule.includeDisabledInstances": true
      }[key] ?? fallback)
    });
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });

    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => session,
      activeSourceEditor: () => editor,
      sourceEditorForDocument: () => editor,
      activeCanvasEndpoint: () => null,
      applySourceLineSplices: apply
    });
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(plannerSpy).toHaveBeenCalledWith(expect.objectContaining({
      policy: {
        emitOmittedBranchComments: false,
        includeHiddenInstances: true,
        includeDisabledInstances: true
      }
    }));
    expect(apply).toHaveBeenCalledTimes(1);
    plannerSpy.mockRestore();
    feature.dispose();
  });

  it("re-proves the concrete authored One Module instance shape from an independent Canvas compile", () => {
    const productionSource = [
      "nui 1",
      "module Stamp(x: number) {",
      "  point Anchor = coordinate(x: x, y: 0)",
      "}",
      "instance One = Stamp(x: 0)"
    ].join("\n");
    const producerSession = createLanguageAnalysisSession(productionSource);
    const producerSourceSnapshot = {
      normalizedSource: productionSource,
      sourceRevision: producerSession.getSourceRevision()
    };
    const producerCompiled = currentCompiledSemanticSnapshotFor(producerSession, producerSourceSnapshot)!.compiled;
    const consumerSession = createLanguageAnalysisSession(productionSource);
    const consumerSourceSnapshot = {
      normalizedSource: productionSource,
      sourceRevision: consumerSession.getSourceRevision()
    };
    const consumerCompiled = currentCompiledSemanticSnapshotFor(consumerSession, consumerSourceSnapshot)!.compiled;
    const producerOne = producerCompiled.moduleMaterialization!.executionStatements.find(
      (entry) => entry.type === "moduleInstance" && entry.statement.name === "One"
    );
    const consumerOne = consumerCompiled.moduleMaterialization!.executionStatements.find(
      (entry) => entry.type === "moduleInstance" && entry.statement.name === "One"
    );
    expect(producerOne && consumerOne).toBeDefined();
    if (!producerOne || !consumerOne) return;

    const producerElements = producerCompiled.document?.elements ?? [];
    const proofs = inlineModuleCanvasTargetProofsFor({
      source: producerSourceSnapshot,
      compiled: producerCompiled,
      elements: producerElements,
      selectedElementIds: [producerOne.runtimeElementId],
      moduleMaterialization: producerCompiled.moduleMaterialization
    });
    expect(proofs).toHaveLength(1);
    expect(proofs[0]?.sourceStatementId).not.toBe(
      consumerCompiled.statementMap!.statementIdByStatementIndex!.get(proofs[0]!.sourceStatementIndex)
    );
    expect(producerOne.runtimeElementId).not.toBe(consumerOne.runtimeElementId);
    expect(reproveInlineModuleCanvasTargets({
      publication: {
        type: "inlineModuleCanvasTargetsPublication",
        documentVersion: 1,
        normalizedSource: productionSource,
        targets: proofs
      },
      source: consumerSourceSnapshot,
      compiled: consumerCompiled
    })).toEqual([{
      documentKey: null,
      statementId: consumerCompiled.statementMap!.statementIdByStatementIndex!.get(proofs[0]!.sourceStatementIndex)
    }]);
  });

  it("executes from a current Canvas target and requests post-edit selection by generated group", async () => {
    const canvasSource = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance Top = Stamp()"
    ].join("\n");
    const fixture = canvasFixtureFor(canvasSource);
    expect(fixture.initialPublication.targets).toHaveLength(1);
    mocks.getConfiguration.mockReturnValue({ get: (_key: string, fallback: unknown) => fallback });
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => fixture.session,
      activeSourceEditor: () => undefined,
      sourceEditorForDocument: () => fixture.editor,
      activeCanvasEndpoint: () => fixture.endpoint,
      applySourceLineSplices: fixture.apply
    });
    feature.handleCanvasTargetsPublication(fixture.document as never, fixture.initialPublication);

    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(fixture.apply).toHaveBeenCalledTimes(1);
    expect(fixture.getCurrentSource()).not.toBe(canvasSource);

    const currentSourceSnapshot = {
      normalizedSource: fixture.getCurrentSource(),
      sourceRevision: fixture.session.getSourceRevision()
    };
    const currentCompiled = currentCompiledSemanticSnapshotFor(fixture.session, currentSourceSnapshot)!.compiled;
    const generatedGroupIndex = currentCompiled.statements.findIndex((statement) =>
      statement.kind === "group" && statement.name === "Top"
    );
    const generatedGroup = currentCompiled.statements[generatedGroupIndex];
    expect(generatedGroup?.kind).toBe("group");
    if (generatedGroupIndex < 0 || generatedGroup?.kind !== "group") return;

    feature.handleCanvasTargetsPublication(fixture.document as never, {
      type: "inlineModuleCanvasTargetsPublication",
      documentVersion: fixture.document.version,
      normalizedSource: fixture.getCurrentSource(),
      targets: []
    });

    const request = fixture.postMessage.mock.calls
      .map(([message]) => message)
      .find((message) => !!message && typeof message === "object" && "type" in message && message.type === "inlineModuleSelectionRequest");
    expect(request).toMatchObject({
      type: "inlineModuleSelectionRequest",
      documentVersion: fixture.document.version,
      normalizedSource: fixture.getCurrentSource(),
      generatedGroups: [{
        sourceStatementIndex: generatedGroupIndex,
        sourceRange: {
          from: generatedGroup.documentRange.from,
          to: generatedGroup.documentRange.to
        },
        generatedGroupName: "Top"
      }]
    });
    expect(request).not.toHaveProperty("runtimeElementId");
    feature.dispose();
  });

  it("does not mutate when Canvas proof or authoritative readiness becomes stale", async () => {
    const canvasSource = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance Top = Stamp()"
    ].join("\n");
    const staleProofFixture = canvasFixtureFor(canvasSource);
    const staleProof = {
      ...staleProofFixture.initialPublication,
      targets: [{
        ...staleProofFixture.initialPublication.targets[0]!,
        sourceRange: {
          from: staleProofFixture.initialPublication.targets[0]!.sourceRange.from,
          to: staleProofFixture.initialPublication.targets[0]!.sourceRange.to + 1
        }
      }]
    };
    mocks.showErrorMessage.mockClear();
    mocks.getConfiguration.mockReturnValue({ get: (_key: string, fallback: unknown) => fallback });
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const staleProofFeature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => staleProofFixture.session,
      activeSourceEditor: () => undefined,
      sourceEditorForDocument: () => staleProofFixture.editor,
      activeCanvasEndpoint: () => staleProofFixture.endpoint,
      applySourceLineSplices: staleProofFixture.apply
    });
    staleProofFeature.handleCanvasTargetsPublication(staleProofFixture.document as never, staleProof);
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(staleProofFixture.apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No concrete Module instance is selected on the current Canvas."
    );
    staleProofFeature.dispose();

    const staleStateFixture = canvasFixtureFor(canvasSource);
    let authoritativeReady = true;
    staleStateFixture.endpoint.isAuthoritativeReady = () => authoritativeReady;
    mocks.showErrorMessage.mockClear();
    mocks.getConfiguration.mockReturnValue({
      get: (_key: string, fallback: unknown) => {
        authoritativeReady = false;
        return fallback;
      }
    });
    const staleStateFeature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => staleStateFixture.session,
      activeSourceEditor: () => undefined,
      sourceEditorForDocument: () => staleStateFixture.editor,
      activeCanvasEndpoint: () => staleStateFixture.endpoint,
      applySourceLineSplices: staleStateFixture.apply
    });
    staleStateFeature.handleCanvasTargetsPublication(staleStateFixture.document as never, staleStateFixture.initialPublication);
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(staleStateFixture.apply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Source or Canvas state changed. No changes were made; run Inline Module again."
    );
    staleStateFeature.dispose();
  });

  it("#2161 rejects stale Inline admission and retires the plan if the same target is reselected", async () => {
    const source = ["nui 1", "module Stamp() {", "  point Anchor = coordinate(x: 0, y: 0)", "}", "instance Top = Stamp()"].join("\n");
    const fixture = canvasFixtureFor(source);
    let generation = 1;
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => fixture.session,
      activeSourceEditor: () => undefined,
      sourceEditorForDocument: () => fixture.editor,
      activeCanvasEndpoint: () => ({ ...fixture.endpoint, selectionGeneration: () => generation }),
      applySourceLineSplices: fixture.apply
    });
    const publish = (targets = fixture.initialPublication.targets) =>
      feature.handleCanvasTargetsPublication(fixture.document as never, { ...fixture.initialPublication, targets, selectionGeneration: generation });
    try {
      publish();
      generation++;
      await mocks.commandHandler?.();
      expect(fixture.apply).not.toHaveBeenCalled();
      publish([]);
      await mocks.commandHandler?.();
      expect(fixture.apply).not.toHaveBeenCalled();

      generation++;
      publish();
      let retireDuringPlan = true;
      mocks.getConfiguration.mockReturnValue({ get: (_key: string, fallback: unknown) => {
        if (retireDuringPlan) {
          retireDuringPlan = false;
          generation++;
          publish([]);
          generation++;
          publish();
        }
        return fallback;
      } });
      await mocks.commandHandler?.();
      expect(fixture.apply).not.toHaveBeenCalled();
      expect(fixture.getCurrentSource()).toBe(source);

      await mocks.commandHandler?.();
      expect(fixture.apply).toHaveBeenCalledTimes(1);
      expect(fixture.getCurrentSource()).not.toBe(source);
    } finally {
      feature.dispose();
    }
  });

  it("refreshes a retained Canvas publication when Canvas becomes active", async () => {
    const canvasSource = [
      "nui 1",
      "module Stamp() {",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "}",
      "instance Top = Stamp()"
    ].join("\n");
    const fixture = canvasFixtureFor(canvasSource);
    const sourceEditor = editorFor(canvasSource, {
      start: canvasSource.indexOf("instance Top"),
      end: canvasSource.indexOf("instance Top"),
      active: canvasSource.indexOf("instance Top")
    });
    let sourceActive = true;
    let canvasActive = false;
    let authoritativeReady = true;
    fixture.endpoint.isAuthoritativeReady = () => authoritativeReady;
    mocks.executeCommand.mockClear();

    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => fixture.session,
      activeSourceEditor: () => sourceActive ? sourceEditor as never : undefined,
      sourceEditorForDocument: () => fixture.editor,
      activeCanvasEndpoint: () => canvasActive ? fixture.endpoint : null,
      applySourceLineSplices: fixture.apply
    });

    feature.handleCanvasTargetsPublication(fixture.document as never, fixture.initialPublication);
    await flushContext();
    expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(false);

    sourceActive = false;
    canvasActive = true;
    feature.handleCanvasViewStateChange();
    await flushContext();
    expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(true);

    sourceActive = true;
    canvasActive = false;
    feature.handleCanvasViewStateChange();
    await flushContext();
    expect(latestContextValueFor("nuinuiCAD.inlineModuleSourceTarget")).toBe(true);
    expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(false);

    sourceActive = false;
    canvasActive = true;
    authoritativeReady = false;
    feature.handleCanvasViewStateChange();
    await flushContext();
    expect(latestContextValueFor("nuinuiCAD.inlineModuleCanvasTarget")).toBe(false);
    feature.dispose();
  });

  it("offers targetless Source but refuses execution with no target or stale Source", async () => {
    mocks.showErrorMessage.mockClear();
    mocks.executeCommand.mockClear();
    const ordinaryOffset = source.indexOf("point Ordinary");
    const targetlessEditor = editorFor(source, {
      start: ordinaryOffset,
      end: ordinaryOffset,
      active: ordinaryOffset
    });
    const targetlessApply = vi.fn(async () => true);
    const targetlessFeature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: sessionFor,
      activeSourceEditor: () => targetlessEditor,
      sourceEditorForDocument: () => targetlessEditor,
      activeCanvasEndpoint: () => null,
      applySourceLineSplices: targetlessApply
    });
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(targetlessApply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: No authored Module instance is selected at the current Source position."
    );
    expect(mocks.executeCommand).toHaveBeenCalledWith(
      "setContext",
      "nuinuiCAD.inlineModuleSourceTarget",
      true
    );
    targetlessFeature.dispose();

    let currentSource = source;
    const staleDocument = {
      ...sourcePositionTestDocument(1, currentSource, "/stale-inline.nui"),
      languageId: "nui",
      fileName: "/stale-inline.nui",
      version: 1,
      getText: () => currentSource,
      offsetAt: (position: { line: number; character: number }) => {
        const lines = currentSource.split("\n");
        return lines.slice(0, position.line).reduce((total, line) => total + line.length + 1, 0) + position.character;
      }
    };
    const topOffset = source.indexOf("instance Top");
    const offset = positionAtOffset(source, topOffset);
    const staleEditor = sourceEditorTestFixture(staleDocument, sourceTestSelection(offset, offset, offset));
    const staleSession = createLanguageAnalysisSession(source);
    const staleApply = vi.fn(async () => true);
    let changedDuringSettings = false;
    mocks.getConfiguration.mockReturnValue({
      get: (_key: string, fallback: unknown) => {
        if (!changedDuringSettings) {
          changedDuringSettings = true;
          currentSource = `${source}\n// changed while planning`;
          staleDocument.version = 2;
        }
        return fallback;
      }
    });
    const staleFeature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => staleSession,
      activeSourceEditor: () => staleEditor,
      sourceEditorForDocument: () => staleEditor,
      activeCanvasEndpoint: () => null,
      applySourceLineSplices: staleApply
    });
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(staleApply).not.toHaveBeenCalled();
    expect(mocks.showErrorMessage).toHaveBeenCalledWith(
      "nuinuiCAD: Source or Canvas state changed. No changes were made; run Inline Module again."
    );
    staleFeature.dispose();
  });

  it.each(["readonly", "unsupported", "unavailable"] as const)("#1915 refuses %s active Source without probing Canvas", async mode => {
    const text = "nui 1\npoint Ordinary = coordinate(x: 1, y: 1)";
    const editor = editorFor(text, { start: 0, end: 0, active: 0 });
    const acquire = vi.fn(() => { throw new Error("unavailable current semantics"); });
    const canvas = vi.fn(() => null);
    const apply = vi.fn(async () => true);
    mocks.showErrorMessage.mockClear();
    mocks.writable = mode !== "readonly";
    if (mode === "unsupported") editor.document.languageId = "plaintext";
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: acquire,
      activeSourceEditor: () => editor as never,
      sourceEditorForDocument: () => editor as never,
      activeCanvasEndpoint: canvas,
      applySourceLineSplices: apply
    });
    try {
      expect(acquire).not.toHaveBeenCalled();
      await mocks.commandHandler?.();
      expect(mocks.showErrorMessage).toHaveBeenCalledOnce();
      expect(mocks.showErrorMessage.mock.calls[0]?.[0]).toContain(
        mode === "unavailable" ? "current Source semantic snapshot" : "writable .nui Source editor"
      );
      expect(acquire).toHaveBeenCalledTimes(mode === "unavailable" ? 1 : 0);
      expect(canvas).not.toHaveBeenCalled();
      expect(apply).not.toHaveBeenCalled();
    } finally {
      feature.dispose();
      mocks.writable = true;
    }
  });

  it("#1915 inlines the execution-time range and preserves the group, comments and geometry", async () => {
    const text = [
      "nui 1", "module Stamp() {", "  // keep this body note",
      "  point Anchor = coordinate(x: 0, y: 0)",
      "  point Other = offset(from: Anchor, dx: 1, dy: 0)", "  export { Anchor: Anchor }", "}",
      "instance Copy = Stamp() // keep instance note",
      "point User = offset(from: Copy.Anchor, dx: 1, dy: 0)"
    ].join("\n");
    const oldCaret = text.indexOf("point User");
    const editor = editorFor(text, { start: oldCaret, end: oldCaret, active: oldCaret });
    const session = createLanguageAnalysisSession(text, { stagedRootScalarReferenceRoles: true });
    const apply = vi.fn<(editor: unknown, version: number, sourceText: string, splices: readonly LineSplice[]) => Promise<boolean>>(async () => true);
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    mocks.getConfiguration.mockReturnValue({ get: (_key: string, fallback: unknown) => fallback });
    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => session,
      activeSourceEditor: () => editor as never,
      sourceEditorForDocument: () => editor as never,
      activeCanvasEndpoint: () => null,
      applySourceLineSplices: apply
    });
    try {
      const start = positionAtOffset(text, text.indexOf("instance Copy"));
      const end = positionAtOffset(text, text.indexOf(" // keep instance note"));
      editor.selection = sourceTestSelection(start, end, end);
      await mocks.commandHandler?.();
      await vi.waitFor(() => expect(apply).toHaveBeenCalledTimes(1));
      const [targetEditor, version, original, splices] = apply.mock.calls[0]!;
      expect([targetEditor, version, original]).toEqual([editor, 1, text]);
      const next = applyLineSplices(original, splices);
      expect(next).toBe([
        "nui 1", "module Stamp() {", "  // keep this body note",
        "  point Anchor = coordinate(x: 0, y: 0)",
        "  point Other = offset(from: Anchor, dx: 1, dy: 0)", "  export { Anchor: Anchor }", "}",
        "namespace Copy { // keep instance note", "  // keep this body note",
        "  point Anchor = coordinate(x: 0, y: 0)",
        "  point Other = offset(from: Anchor, dx: 1, dy: 0)", "}",
        "point User = offset(from: Copy::Anchor, dx: 1, dy: 0)"
      ].join("\n"));
      const compiled = compileDslDocument(next, { stagedRootScalarReferenceRoles: true });
      if (!isLastGoodDslDocument(compiled)) throw new Error("expected a valid inlined document");
      const result = evaluateElements(compiled.document.elements, buildEvaluationOptions({
        compiledDocument: compiled, evaluationLimitIndex: undefined
      }));
      expect(result.errors).toEqual([]);
      const points = [...result.computedGeometry.values()];
      expect(points).toEqual(expect.arrayContaining([
        expect.objectContaining({ name: "Anchor", kind: "point", x: 0, y: 0 }),
        expect.objectContaining({ name: "Other", kind: "point", x: 1, y: 0 }),
        expect.objectContaining({ name: "User", kind: "point", x: 1, y: 0 })
      ]));
    } finally {
      feature.dispose();
    }
  });

  it("registers one shared target-contextual command and applies one source splice batch", async () => {
    const editor = editorFor(source, {
      start: source.indexOf("instance Top"),
      end: source.indexOf("instance Top"),
      active: source.indexOf("instance Top")
    });
    const apply = vi.fn<InlineModuleCommandFeatureHost["applySourceLineSplices"]>(async () => true);
    const session = createLanguageAnalysisSession(source);
    const activeSourceEditor = vi.fn(() => editor);
    mocks.registerCommand.mockImplementation((id: string, handler: () => unknown) => {
      if (id === VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID) mocks.commandHandler = handler;
      return { dispose: vi.fn() };
    });
    mocks.getConfiguration.mockReturnValue({ get: (_key: string, fallback: unknown) => fallback });

    const feature = registerVscodeInlineModuleCommandFeature({
      languageAnalysisSessionFor: () => session,
      activeSourceEditor,
      sourceEditorForDocument: () => editor,
      activeCanvasEndpoint: () => null,
      applySourceLineSplices: apply
    });

    expect(mocks.registerCommand).toHaveBeenCalledWith(VSCODE_INLINE_MODULE_INSTANCE_COMMAND_ID, expect.any(Function));
    await mocks.commandHandler?.();
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(apply).toHaveBeenCalledTimes(1);
    expect(apply.mock.calls[0]?.[3]).toHaveLength(1);
    expect(mocks.showTextDocument).not.toHaveBeenCalled();
    feature.dispose();
  });
});
