/// <reference types="node" />

import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const stylesheet = readFileSync(resolve(process.cwd(), "src/styles.css"), "utf8");

const ruleBody = (selector: string): string => {
  const escapedSelector = selector.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const match = stylesheet.match(new RegExp(`^${escapedSelector}\\s*\\{([\\s\\S]*?)^\\}`, "m"));

  expect(match, `Expected ${selector} rule in src/styles.css`).not.toBeNull();
  return match?.[1] ?? "";
};

describe("shared stylesheet host layout ownership", () => {
  it("keeps the desktop minimum on .app-shell and lets Canvas webviews shrink", () => {
    expect(ruleBody("body")).not.toMatch(/min-width:\s*1180px/);
    expect(ruleBody(".app-shell")).toMatch(/min-width:\s*1180px/);

    const canvasWorkspace = ruleBody(".canvas-workspace");
    expect(canvasWorkspace).toMatch(/min-width:\s*0/);
    expect(canvasWorkspace).toMatch(/overflow:\s*hidden/);

    const vscodeCanvasWebviewBody = ruleBody("body.vscode-canvas-webview");
    expect(vscodeCanvasWebviewBody).toMatch(/margin:\s*0/);
    expect(vscodeCanvasWebviewBody).toMatch(/padding:\s*0/);
    expect(vscodeCanvasWebviewBody).toMatch(/min-width:\s*0/);
    expect(vscodeCanvasWebviewBody).toMatch(/overflow:\s*hidden/);
  });

  it("uses inherited VS Code Ribbon colors, active contrast, disabled foreground, and a side handle", () => {
    const vscodeWebview = ruleBody(".vscode-canvas-webview");
    expect(vscodeWebview).toContain("--vscode-canvas-ribbon-foreground:");
    expect(vscodeWebview).toContain(
      "--vscode-canvas-ribbon-active-foreground: var(--vscode-list-activeSelectionForeground, var(--vscode-canvas-ribbon-foreground));"
    );
    expect(stylesheet).not.toContain("--vscode-canvas-ribbon-icon-");
    expect(stylesheet).not.toContain("--vscode-charts-");
    expect(stylesheet).not.toContain("--vscode-terminal-ansi");
    expect(stylesheet).toMatch(
      /\.vscode-canvas-webview \.command-ribbon-handle,\s*\.vscode-canvas-webview \.command-ribbon-button,\s*\.vscode-canvas-webview \.command-ribbon-value\s*\{\s*color:\s*var\(--vscode-canvas-ribbon-foreground\)/
    );

    const activeCommand = ruleBody(
      ".vscode-canvas-webview .command-ribbon-button.is-active,\n.vscode-canvas-webview .command-ribbon-button[aria-pressed=\"true\"]"
    );
    expect(activeCommand).toMatch(/background:\s*var\(--vscode-canvas-ribbon-active\)/);
    expect(activeCommand).toMatch(/color:\s*var\(--vscode-canvas-ribbon-active-foreground\)/);

    const normalRibbon = ruleBody(".command-ribbon");
    expect(normalRibbon).toMatch(/background:\s*#ffffff/);
    expect(normalRibbon).toMatch(/color:\s*#252622/);

    const disabledCommand = ruleBody('.vscode-canvas-webview .command-ribbon-button[aria-disabled="true"]');
    expect(disabledCommand).toMatch(/color:\s*var\(--vscode-canvas-ribbon-disabled\)/);

    const focusableCommand = ruleBody(
      ".vscode-canvas-webview .command-ribbon-button:focus-visible,\n.vscode-canvas-webview .command-ribbon-handle:focus-visible"
    );
    expect(focusableCommand).toMatch(/outline:\s*2px solid var\(--vscode-canvas-ribbon-focus\)/);

    const legacyRibbonStyles = stylesheet.slice(
      stylesheet.indexOf(".command-ribbon-layer"),
      stylesheet.indexOf("/* VS Code owns its webview theme;")
    );
    expect(legacyRibbonStyles).not.toContain("--vscode-canvas-ribbon-active-foreground");
    expect(legacyRibbonStyles).not.toContain("--vscode-list-activeSelectionForeground");

    const sideHandleRibbon = ruleBody(".vscode-canvas-webview .command-ribbon.is-vertical.has-side-handle");
    expect(sideHandleRibbon).toMatch(/flex-direction:\s*row/);
    const sideHandleButtons = ruleBody(
      ".vscode-canvas-webview .command-ribbon.is-vertical.has-side-handle .command-ribbon-buttons"
    );
    expect(sideHandleButtons).toMatch(/flex-direction:\s*column/);

    const itemShell = ruleBody(".vscode-canvas-webview .command-ribbon-item-shell");
    expect(itemShell).toMatch(/display:\s*grid/);
    expect(itemShell).not.toMatch(/display:\s*inline/);
    expect(itemShell).not.toMatch(/vertical-align:/);
  });

  it("keeps Canvas status values in fixed presentation columns", () => {
    const valueFields = ruleBody(".vscode-canvas-webview .command-ribbon-value-fields");
    expect(valueFields).toMatch(/display:\s*grid/);
    expect(valueFields).toMatch(/grid-template-columns:\s*5ch\s+8ch\s+8ch/);
    expect(valueFields).toMatch(/gap:\s*12px/);

    const valueField = ruleBody(".vscode-canvas-webview .command-ribbon-value-field");
    expect(valueField).toMatch(/min-width:\s*0/);
    expect(valueField).not.toMatch(/min-width:\s*28px/);

    const singleFieldValue = ruleBody(
      ".vscode-canvas-webview .command-ribbon-value.is-single-field .command-ribbon-value-fields"
    );
    expect(singleFieldValue).toMatch(/grid-template-columns:\s*max-content/);
    expect(singleFieldValue).toMatch(/gap:\s*0/);
  });

  it("lets VS Code tooltips escape shared Ribbon clipping", () => {
    expect(ruleBody(".command-ribbon")).toMatch(/overflow:\s*hidden/);
    expect(ruleBody(".vscode-canvas-webview .command-ribbon")).toMatch(/overflow:\s*visible/);

    const sharedTooltip = ruleBody(".command-ribbon-tooltip");
    expect(sharedTooltip).toMatch(/width:\s*1px/);
    expect(sharedTooltip).toMatch(/height:\s*1px/);
    expect(sharedTooltip).toMatch(/overflow:\s*hidden/);
    expect(sharedTooltip).toMatch(/clip:\s*rect\(0 0 0 0\)/);
    expect(sharedTooltip).toMatch(/clip-path:\s*inset\(50%\)/);
    expect(sharedTooltip).toMatch(/white-space:\s*nowrap/);

    const tooltipVisibility = ruleBody(
      ".vscode-canvas-webview .command-ribbon-item-shell:hover .command-ribbon-tooltip,\n.vscode-canvas-webview .command-ribbon-button:focus-visible + .command-ribbon-tooltip"
    );
    expect(tooltipVisibility).toMatch(/opacity:\s*1/);

    const tooltip = ruleBody(".vscode-canvas-webview .command-ribbon-tooltip");
    expect(tooltip).toMatch(/position:\s*fixed/);
    expect(tooltip).toMatch(/height:\s*auto/);
    expect(tooltip).toMatch(/overflow:\s*visible/);
    expect(tooltip).toMatch(/clip:\s*auto/);
    expect(tooltip).toMatch(/clip-path:\s*none/);
    expect(tooltip).toMatch(/max-width:\s*min\(320px, 80vw\)/);
    expect(tooltip).toMatch(/top:\s*0/);
    expect(tooltip).toMatch(/left:\s*0/);
    expect(tooltip).toMatch(/transition:\s*opacity 80ms ease-in/);
    expect(tooltip).toMatch(/white-space:\s*normal/);
    expect(tooltip).toMatch(/overflow-wrap:\s*anywhere/);
    expect(tooltip).toMatch(/pointer-events:\s*none/);
    expect(tooltip).not.toMatch(/top:\s*calc\(100%\s*\+\s*6px\)/);
    expect(tooltip).not.toMatch(/transform:\s*translateX\(-50%\)/);
  });

  it("keeps rounded VS Code Ribbon child backgrounds aligned with each layout", () => {
    const leftHandle = ruleBody(
      ".vscode-canvas-webview .command-ribbon:not(.is-docked):not(.is-vertical) .command-ribbon-handle,\n.vscode-canvas-webview .command-ribbon:not(.is-docked).is-vertical.has-side-handle .command-ribbon-handle"
    );
    expect(leftHandle).toMatch(/border-radius:\s*5px 0 0 5px/);

    const topHandle = ruleBody(
      ".vscode-canvas-webview .command-ribbon:not(.is-docked).is-vertical:not(.has-side-handle) .command-ribbon-handle"
    );
    expect(topHandle).toMatch(/border-radius:\s*5px 5px 0 0/);

    const horizontalEnd = ruleBody(
      ".vscode-canvas-webview .command-ribbon:not(.is-docked):not(.is-vertical)\n  .command-ribbon-buttons > :last-child.command-ribbon-value,\n.vscode-canvas-webview .command-ribbon:not(.is-docked):not(.is-vertical)\n  .command-ribbon-buttons > :last-child > .command-ribbon-button"
    );
    expect(horizontalEnd).toMatch(/border-radius:\s*0 5px 5px 0/);

    const sideHandleEnds = stylesheet.match(
      /\.vscode-canvas-webview \.command-ribbon:not\(\.is-docked\)\.is-vertical\.has-side-handle\s+\.command-ribbon-buttons > :first-child[\s\S]*?border-top-right-radius:\s*5px[\s\S]*?\.vscode-canvas-webview \.command-ribbon:not\(\.is-docked\)\.is-vertical\.has-side-handle\s+\.command-ribbon-buttons > :last-child[\s\S]*?border-bottom-right-radius:\s*5px/
    );
    expect(sideHandleEnds).not.toBeNull();
  });

  it("bounds and wraps only ordinary Reference Pick candidate menus", () => {
    const referencePickMenu = ruleBody(".canvas-overlap-candidate-menu.reference-pick-candidate-menu");
    expect(referencePickMenu).toMatch(/box-sizing:\s*border-box/);
    expect(referencePickMenu).toMatch(/width:\s*max-content/);
    expect(referencePickMenu).toMatch(/min-width:\s*0/);
    expect(referencePickMenu).toMatch(/max-width:\s*calc\(100% - 16px\)/);

    const referencePickRow = ruleBody(".reference-pick-candidate-menu button");
    expect(referencePickRow).toMatch(/grid-template-columns:\s*minmax\(0,\s*1fr\)/);
    expect(referencePickRow).toMatch(/min-width:\s*0/);
    expect(referencePickRow).toMatch(/overflow-wrap:\s*anywhere/);

    const referencePickText = ruleBody(
      ".reference-pick-candidate-menu button > strong,\n.reference-pick-candidate-menu button > small"
    );
    expect(referencePickText).toMatch(/min-width:\s*0/);
    expect(referencePickText).toMatch(/max-width:\s*100%/);
    expect(referencePickText).toMatch(/white-space:\s*normal/);
    expect(referencePickText).toMatch(/overflow-wrap:\s*anywhere/);

    expect(ruleBody(".canvas-overlap-candidate-menu"))
      .toMatch(/overflow-y:\s*auto/);
    expect(ruleBody(".canvas-overlap-candidate-menu"))
      .toMatch(/max-height:\s*min\(420px, calc\(100vh - 16px\)\)/);
  });
});
