# Human E2E troubleshooting

Read only when the corresponding problem occurs. These are diagnostic hints, not additional routine E2E steps.

## Wrong build or failed launch

- `dogfood:build` requires a clean checkout. Without `--tested-head`, it requires main matching freshly fetched `origin/main`; with it, HEAD must match the full specified SHA.
- `dogfood:launch` reads `current.json`, not the checkout's current HEAD. If its printed `Dogfood SHA:` is wrong, close that test window and build/select the intended commit again before relaunching.
- The launcher uses `code` by default; `NUINUICAD_VSCODE_CLI` can specify the VS Code executable if the normal CLI is unavailable.
- `--isolated` creates fresh user-data and extension directories. It does not disable VS Code's built-in suggestions or override workspace/OS settings. Investigate those only if they interfere with the actual test.
- If a command is missing, check that the fixture is recognized as `nui` and that the correct Source/Canvas/Preview surface is active. Consult the actual command metadata rather than assuming an out-of-scope command is missing from the extension.

## Canvas selection, drag or pan stops working broadly

A recorded incident on 2026-09-24 showed idle `MouseEvent.buttons === 16` in both the nuinuiCAD Webview and VS Code workbench, even with no mouse button pressed. Pointer operations failed while wheel zoom could still work. A Mac restart restored interaction at the same tested commit; the root cause was not established.

If the symptom recurs, the Human can open **Developer: Toggle Developer Tools** (the VS Code workbench, not Webview DevTools) and verify the console context:

```js
({ isTop: window === window.top,
   hasWorkbench: !!document.querySelector(".monaco-workbench") })
```

Both values should be true. Then run:

```js
new Promise(resolve => {
  document.addEventListener("mousemove", e => resolve({
    button: e.button, buttons: e.buttons
  }), { once: true, capture: true });
}).then(console.log)
```

Move the mouse without pressing any button. If `buttons` is 0, investigate other causes. If it is 16, compare with the same probe in a normal browser. A VS Code-only abnormal state suggests a host input issue; the value does not prove a physically stuck button or an ELECOM driver defect.

If necessary, save unrelated work before restarting VS Code. If the state persists, investigate mouse-remapping background processes; restart the Mac only as a last resort. Retest the same build. Do not classify an established host-input failure as a nuinuiCAD product defect.
