import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { LEGACY_CANVAS_THEME } from "../components/canvasTheme";
import { seedReferencePickOccurrenceDraft } from "../model/referencePickOrderedOccurrences";
import type { ReferencePickSession } from "../model/referencePickSession";
import { compileDslDocument } from "@nuinuicad/nui-language";
import { emptyEvaluationResult } from "../geometry/evaluationEngine";
import { parseDslSnapshot } from "@nuinuicad/nui-language";
import { queryDslReferencePickTarget } from "@nuinuicad/nui-language";
import type { VscodeReferencePickCanvasSession } from "./referencePickCanvasSession";
import { VSCodeReferencePickModeStatus } from "./VSCodeReferencePickModeStatus";
import { VSCodeReferencePickOverlay } from "./VSCodeReferencePickOverlay";

const source = [
  "nui 1",
  "line AB = segment(start: A, end: B)",
  "line AC = segment(start: A, end: C)",
  "point Cross = intersection(",
  "  line1: AB,",
  "  line2: AC,",
  "  index: 0,",
  "  extensions: false",
  ")"
].join("\n");

const sourceRevision = 17;
const parsed = parseDslSnapshot({ normalizedSource: source, sourceRevision }, true);
const compiled = compileDslDocument(source, {
  preparsed: parsed,
  stagedRootScalarReferenceRoles: true,
  assignedStatementIds: new Map(parsed.statements.map((_, index) => [index, `status-test:${index}`]))
});
const targetPosition = source.indexOf("line1: AB") + "line1: ".length;
const target = queryDslReferencePickTarget({
  source: { normalizedSource: source, sourceRevision },
  position: targetPosition,
  semantic: { sourceRevision, sourceText: source, compiled }
});

if (!target) throw new Error("status fixture did not produce a Reference Pick target");

type SessionOverrides=Omit<Partial<VscodeReferencePickCanvasSession>,"draft">&{draft?:Omit<ReferencePickSession,"occurrenceDraft">};
const sessionFor = (overrides: SessionOverrides = {}) => {
  const session = ({
  request: {
    requestId: 1,
    documentUri: "file:///status.nui",
    documentVersion: 1,
    targetProof: {}
  },
  target,
  candidates: [{ elementId: "AB", actualGeometryInterface: "line", options: [{ kind: "geometry", label: "AB", reference: { base: "AB" } }] }],
  draft: {
    expectedGeometryInterface: target.expectedGeometryInterface,
    role: target.role,
    multiplicity: target.multiplicity,
    hover: null,
    draftReferences: [{ base: "AB" }],
    numericProperty: null,
    status: "active"
  },
  ...overrides
  });
  return {...session,draft:{...session.draft,occurrenceDraft:seedReferencePickOccurrenceDraft(session.draft.draftReferences,true)}} as unknown as VscodeReferencePickCanvasSession;
};

describe("VSCodeReferencePickModeStatus", () => {
  it("projects the exact-current Cross / line1 target and canonical draft into the shared shell", () => {
    const onFinish = vi.fn();
    render(
      <VSCodeReferencePickModeStatus
        session={sessionFor()}
        context={{
          source: { normalizedSource: source, sourceRevision },
          compiled
        }}
        onFinish={onFinish}
      />
    );

    expect(screen.queryByText("PICK MODE")).toBeNull();
    expect(screen.getByText("参照を選択 — Cross / line1")).toBeInTheDocument();
    expect(screen.getByText("Canvasで線を選択")).toBeInTheDocument();
    expect(screen.getByLabelText("選択した参照")).toHaveTextContent("AB");
    expect(screen.queryByLabelText("選択済み 1 件")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "確定" }));
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("#2901 renders the exact qualified selector separately from the provisional draft", () => {
    const session=sessionFor({stagedAuthoredMembers:true, candidates:[
      {elementId:"scoped",actualGeometryInterface:"line",options:[{kind:"point",label:"start",reference:{base:"G::Rail",pointKey:"start"},anchor:{mode:"derived",elementId:"scoped",pointKey:"start"},point:{kind:"point",elementId:"scoped",name:"start",x:0,y:0}}]},
      {elementId:"other",actualGeometryInterface:"line",options:[{kind:"geometry",label:"Rail",reference:{base:"Other::Rail"}}]}
    ]});
    const receipt={request:session.request,candidate:session.candidates[0]!,option:session.candidates[0]!.options[0]!};
    const context={source:{normalizedSource:source,sourceRevision},compiled};
    const view=render(<VSCodeReferencePickModeStatus session={session} context={context} candidatePreview={receipt} onFinish={vi.fn()}/>);
    expect(screen.getByLabelText("現在の候補")).toHaveTextContent("候補: G::Rail#start");
    expect(screen.getByLabelText("選択した参照")).toHaveTextContent("AB");
    const lookalike={...receipt.candidate,elementId:"different-owner"};
    view.rerender(<VSCodeReferencePickModeStatus session={{...session,candidates:[lookalike,...session.candidates]}} context={context} candidatePreview={receipt} onFinish={vi.fn()}/>);
    expect(screen.queryByLabelText("現在の候補")).toBeNull();
    view.rerender(<VSCodeReferencePickModeStatus session={session} context={context} candidatePreview={{...receipt,candidate:lookalike}} onFinish={vi.fn()}/>);
    expect(screen.queryByLabelText("現在の候補")).toBeNull();
    view.rerender(<VSCodeReferencePickModeStatus session={{...session,request:{...session.request,requestId:2}}} context={context} candidatePreview={receipt} onFinish={vi.fn()}/>);
    expect(screen.queryByLabelText("現在の候補")).toBeNull();
    view.rerender(<VSCodeReferencePickModeStatus session={{...session,candidates:[session.candidates[1]!]}} context={context} candidatePreview={receipt} onFinish={vi.fn()}/>);
    expect(screen.queryByLabelText("現在の候補")).toBeNull();
    view.rerender(<VSCodeReferencePickModeStatus session={{...session,draft:{...session.draft,multiplicity:"multiple"}}} context={context} candidatePreview={receipt} onFinish={vi.fn()}/>);
    expect(screen.queryByLabelText("現在の候補")).toBeNull();
  });

  it.each([
    ["point", "Canvasで点を選択"],
    ["line", "Canvasで線を選択"]
  ] as const)("uses the Canvas-only instruction for a single %s Reference Pick", (kind, instruction) => {
    const view = render(
      <VSCodeReferencePickModeStatus
        session={sessionFor({
          target: { ...target, expectedGeometryInterface: kind }
        })}
        context={{
          source: { normalizedSource: source, sourceRevision },
          compiled
        }}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByText(instruction)).toBeInTheDocument();
    view.unmount();
  });

  it("projects multiple references into the shared ordered draft controls", () => {
    const onMoveDraftEntry = vi.fn();
    const onRemoveDraftEntry = vi.fn();
    const view = render(
      <VSCodeReferencePickModeStatus
        session={sessionFor({
          target: { ...target, multiplicity: "multiple" },
          draft: {
            expectedGeometryInterface: target.expectedGeometryInterface,
            role: target.role,
            multiplicity: "multiple",
            hover: null,
            draftReferences: [{ base: "AB" }, { base: "AC" }, { base: "AB", pointKey: "start" }],
            numericProperty: null,
            status: "active"
          }
        })}
        context={{
          source: { normalizedSource: source, sourceRevision },
          compiled
        }}
        onFinish={vi.fn()}
        onMoveDraftEntry={onMoveDraftEntry}
        onRemoveDraftEntry={onRemoveDraftEntry}
      />
    );

    expect(screen.getByLabelText("選択済み 3 件")).toHaveTextContent("AB");
    expect(screen.getByLabelText("選択済み 3 件")).toHaveTextContent("AC");
    expect(screen.queryByLabelText("現在の選択")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "ACを上へ移動" }));
    fireEvent.click(screen.getByRole("button", { name: "ABを削除" }));
    expect(onMoveDraftEntry).toHaveBeenCalledWith("seed:1", 0);
    expect(onRemoveDraftEntry).toHaveBeenCalledWith("seed:0");
    view.unmount();
  });

  it("#3005 distinguishes duplicate rows even when their labels are identical",()=>{
    const onRemoveDraftEntry=vi.fn();
    const session=sessionFor({
      target:{...target,multiplicity:"multiple"},
      draft:{...sessionFor().draft,multiplicity:"multiple",draftReferences:[{base:"AB"},{base:"AC"},{base:"AB"}]}
    });
    render(<VSCodeReferencePickModeStatus session={session}
      context={{source:{normalizedSource:source,sourceRevision},compiled}} onFinish={vi.fn()} onRemoveDraftEntry={onRemoveDraftEntry}/>);
    fireEvent.click(screen.getByRole("button",{name:"3番 ABを削除"}));
    expect(onRemoveDraftEntry).toHaveBeenCalledWith("seed:2");
    fireEvent.click(screen.getByRole("button",{name:"1番 ABを削除"}));
    expect(onRemoveDraftEntry).toHaveBeenCalledWith("seed:0");
  });

  it("shows a complete canonical numeric-property expression", () => {
    const numericSession = sessionFor({
      stagedAuthoredMembers: compiled.stagedRootScalarReferenceRoles,
      target: {
        ...target,
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        numericProperty: { kind: "propertySelectionRequired" }
      },
      draft: {
        expectedGeometryInterface: "path",
        role: "numericPropertyBase",
        multiplicity: "single",
        hover: null,
        draftReferences: [],
        numericProperty: {
          target: { kind: "propertySelectionRequired" },
          stage: "draft",
          selectedGeometry: { candidateElementId: "AB", reference: { base: "AB" } },
          properties: ["length"],
          draft: { candidateElementId: "AB", reference: { base: "AB" }, property: "length" }
        },
        status: "active"
      }
    });

    render(
      <VSCodeReferencePickModeStatus
        session={numericSession}
        context={{
          source: { normalizedSource: source, sourceRevision },
          compiled
        }}
        onFinish={vi.fn()}
      />
    );

    expect(screen.getByLabelText("選択した値").textContent).toBe("AB#length");
    expect(screen.getAllByText("AB#length")).toHaveLength(1);
    expect(screen.queryByLabelText("現在の選択")).toBeNull();
    expect(screen.queryByText(/現在の値:/)).toBeNull();
    expect(screen.queryByLabelText("選択済み 1 件")).toBeNull();
  });

  it("isolates the shared Source panel from the overlay capture listeners while keeping Finish usable", () => {
    const onFinish = vi.fn();
    const onHover = vi.fn();
    const onSelect = vi.fn();
    const onCancel = vi.fn();
    const onCanvasWheel = vi.fn();
    const viewport = document.createElement("div");
    viewport.tabIndex = 0;
    document.body.append(viewport);

    const view = render(
      <div onWheel={onCanvasWheel}>
        <VSCodeReferencePickModeStatus
          session={sessionFor()}
          context={{
            source: { normalizedSource: source, sourceRevision },
            compiled
          }}
          onFinish={onFinish}
        />
        <VSCodeReferencePickOverlay
          canvasFocusRef={{ current: viewport }}
          viewportSize={{ width: 640, height: 480 }}
          canvasViewport={{ panX: 0, panY: 0, zoom: 1 }}
          canvasTheme={LEGACY_CANVAS_THEME}
          elements={[]}
          evaluation={emptyEvaluationResult([])}
          session={sessionFor()}
          onHover={onHover}
          onSelect={onSelect}
          onConfirm={vi.fn()}
          onCancel={onCancel}
        />
      </div>,
      { container: viewport }
    );

    const finish = screen.getByRole("button", { name: "確定" });
    fireEvent.pointerMove(finish, { clientX: 20, clientY: 20 });
    expect(onHover).not.toHaveBeenCalled();

    fireEvent.pointerDown(finish, { button: 0, clientX: 20, clientY: 20 });
    expect(onSelect).not.toHaveBeenCalled();
    fireEvent.keyDown(finish, { key: "Enter", code: "Enter" });
    fireEvent.click(finish);
    expect(onFinish).toHaveBeenCalledTimes(1);
    fireEvent.wheel(finish, { deltaY: 10 });
    expect(onCanvasWheel).not.toHaveBeenCalled();
    fireEvent.keyDown(finish, { key: "Escape", code: "Escape" });
    expect(onCancel).toHaveBeenCalledTimes(1);

    fireEvent.pointerDown(viewport, { button: 0, clientX: 320, clientY: 240 });
    expect(onSelect).toHaveBeenCalledTimes(1);

    view.unmount();
    viewport.remove();
  });
});

it("Browse status exposes disabled actions before selection, canonical text afterward, and stale provenance", () => {
  const onInsert = vi.fn(), onCopy = vi.fn(), onCancel = vi.fn();
  const session = sessionFor({ target: null, mode: 'browse', snapshot: { sourceRevision: 1, matchesCurrentSource: false, origin: 'pinned' }, draft: { ...sessionFor().draft, draftReferences: [] }, candidates: [] });
  const context = { source: { normalizedSource: source, sourceRevision }, compiled };
  const view = render(<VSCodeReferencePickModeStatus session={session} context={context} onFinish={vi.fn()} onInsert={onInsert} onCopy={onCopy} onCancel={onCancel} />);
  expect(screen.getByText('参照を閲覧中（挿入先未確定）')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Sourceへ挿入…' })).toBeDisabled();
  expect(screen.getByRole('button', { name: '参照をコピー' })).toBeDisabled();
  expect(screen.getByText(/表示中のCanvasは現在のSourceとは異なります/)).toBeInTheDocument();
  const selected = { ...session, candidates: [{ elementId: 'A', actualGeometryInterface: 'line' as const, options: [{ kind: 'geometry' as const, reference: { base: 'AB' }, label: 'display' }] }], draft: { ...session.draft, draftReferences: [{ base: 'AB' }], occurrenceDraft:seedReferencePickOccurrenceDraft([{base:"AB"}],true) } };
  view.rerender(<VSCodeReferencePickModeStatus session={selected} context={context} onFinish={vi.fn()} onInsert={onInsert} onCopy={onCopy} onCancel={onCancel} />);
  expect(screen.getByText('現在の選択: AB')).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Sourceへ挿入…' }));
  fireEvent.click(screen.getByRole('button', { name: '参照をコピー' }));
  fireEvent.click(screen.getByRole('button', { name: 'キャンセル' }));
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(onCopy).toHaveBeenCalledTimes(1);
  expect(onCancel).toHaveBeenCalledTimes(1);
});

it("keeps Browse and Copy in a keyboard-focusable secondary menu for target-bound Pick", () => {
  const onBrowse = vi.fn(), onCopy = vi.fn();
  render(
    <VSCodeReferencePickModeStatus
      session={sessionFor()}
      context={{ source: { normalizedSource: source, sourceRevision }, compiled }}
      onFinish={vi.fn()}
      onBrowse={onBrowse}
      onCopy={onCopy}
      onCancel={vi.fn()}
    />
  );
  expect(screen.getByRole("button", { name: "確定" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "キャンセル" })).toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "参照を閲覧" })).toBeNull();
  expect(screen.queryByRole("button", { name: "参照をコピー" })).toBeNull();

  const menu = screen.getByRole("button", { name: "その他の参照操作" });
  menu.focus();
  expect(menu).toHaveFocus();
  fireEvent.click(menu);
  fireEvent.click(screen.getByRole("button", { name: "参照を閲覧" }));
  fireEvent.click(screen.getByRole("button", { name: "参照をコピー" }));
  expect(onBrowse).toHaveBeenCalledTimes(1);
  expect(onCopy).toHaveBeenCalledTimes(1);
});

it("keeps the confirmed explicit-insert path and its provenance reason visible", () => {
  const onInsert = vi.fn();
  const option = {
    ...sessionFor().candidates[0]!.options[0]!,
    authority: { status: "unverified" as const, reason: "Canvas snapshot is pinned" }
  };
  const session = sessionFor({
    candidates: [{ ...sessionFor().candidates[0]!, options: [option] }]
  });
  render(
    <VSCodeReferencePickModeStatus
      session={session}
      context={{ source: { normalizedSource: source, sourceRevision }, compiled }}
      onFinish={vi.fn()}
      onInsert={onInsert}
      onBrowse={vi.fn()}
      onCopy={vi.fn()}
    />
  );
  expect(screen.getByText(/未検証: Canvas snapshot is pinned/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Sourceへ挿入…" }));
  expect(onInsert).toHaveBeenCalledTimes(1);
  expect(screen.queryByRole("button", { name: "参照を閲覧" })).toBeNull();
  expect(screen.queryByRole("button", { name: "参照をコピー" })).toBeNull();
});


it("explains missing target-bound candidates without changing the proven target mode", () => {
  render(<VSCodeReferencePickModeStatus session={sessionFor({ candidates: [], draft: { ...sessionFor().draft, draftReferences: [] } })} context={{ source: { normalizedSource: source, sourceRevision }, compiled }} onFinish={vi.fn()} />);
  expect(screen.getByText(/候補がありません/)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: '確定' })).toBeDisabled();
});
