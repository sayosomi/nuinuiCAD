# Human E2E troubleshooting

Use these notes only for the matching problem. They are diagnostics, not routine session steps.

## Wrong or missing snapshot

- `dogfood:launch -- --tested-sha "$TESTED_SHA"` validates the exact immutable SHA and ignores `current.json`. If the snapshot is missing or invalid, launch stops before creating an isolated profile or spawning VS Code.
- `dogfood:build -- --tested-head "$TESTED_SHA"` fetches `origin` and requires a clean checkout at that exact full SHA. It does not switch the checkout or build a different commit for you.
- Do not continue with an older snapshot after a mismatch. Resolve the source or snapshot issue, then retry the exact SHA.

## Signed app or Japanese locale validation

- Isolated launch uses `/Applications/Visual Studio Code.app`. It verifies the app signature and requires `TeamIdentifier=UBF8T346G9`; it reads the executable name from `Contents/Info.plist` and uses the executable inside `Contents/MacOS`.
- `--locale ja` installs and checks `MS-CEINTL.vscode-language-pack-ja` in that isolated session's own user-data and extensions directories. It does not install into the daily profile. If installation or verification fails, the Extension Development Host is not started.
- If the launcher identifies the first Japanese window as preparation only, it may display English. The Human closes only that window when instructed. The launcher waits for it to exit before opening the final host; the Human confirms Japanese UI text in that final window.
- If locale setup stops with an error, keep the isolated profile for diagnosis. Do not modify VS Code's language metadata. A mismatch in the final host is setup `BLOCKED`, not a product `FAIL`.

## Short macOS session path setup

- Isolated macOS session storage is allocated in a fresh private directory under `/private/tmp/nui-*`. The `u`, `e`, and `t` children hold user data, extensions, and temporary IPC files. Snapshot storage stays under the selected dogfood root, and external fixture paths are not moved.
- The launcher checks the real parent, session ownership and permissions, and representative VS Code socket paths against the 103-byte macOS limit. It reports an actionable setup error before Japanese language-pack CLI commands or GUI launch when a safe short session cannot be prepared.
- The exact allocated session root is printed before profile setup continues. Profiles are retained after later setup failures and are never automatically deleted because a launched VS Code process may still use them. Leave the reported directory in place whenever activity is uncertain.
- Isolated child processes receive the session's short `t` directory as both `TMPDIR` and `XDG_RUNTIME_DIR`. The launcher's parent environment is not changed.

## Canvas pointer input appears stuck

Use this check when selection, dragging, or panning broadly stops working, even though wheel zoom may still work. The Human operates VS Code, browser DevTools, and Activity Monitor. An assistant may explain the steps and record observations; it does not perform them or decide the result from an automated GUI probe.

### Known incident: 2026-09-24

- With no button physically held, idle `MouseEvent.buttons` was `16` in both the nuinuiCAD Webview and the VS Code workbench. An ordinary left click read `16 → 17 → 16`. Mouse events arrived but Pointer Events did not, leaving Canvas selection, point drag, and pan unresponsive. Applications outside VS Code appeared normal to the Human.
- The mouse's fifth button was mapped to Paste (Cmd+V) in ELECOM Mouse Assistant and had been used frequently, including to paste into DevTools. Restarting the visible Mouse Assistant app and disconnecting/reconnecting the mouse did not restore input.
- Restarting macOS restored normal interaction in a fresh VS Code host on the same tested commit. The root cause was not established. `buttons: 16` reports the renderer's fifth-button state; it does not prove a physically stuck button or an ELECOM defect.

### Check the workbench, then compare a browser

Open **Developer: Toggle Developer Tools** from the VS Code Command Palette. Use the workbench console, not Webview DevTools. Confirm both expressions return `true`:

```js
({ isTop: window === window.top,
   hasWorkbench: !!document.querySelector(".monaco-workbench") })
```

Paste this probe, then move the mouse without pressing any button:

```js
new Promise(resolve => {
  document.addEventListener("mousemove", e => resolve({
    button: e.button, buttons: e.buttons
  }), { once: true, capture: true });
}).then(console.log)
```

- **VS Code reports `0`:** this does not match the recorded incident. Continue the usual product/host triage.
- **VS Code reports `16`:** run the same one-move probe in the DevTools of an ordinary browser tab. Browser `0` with VS Code `16` suggests a VS Code/Electron host problem. If the browser also reports `16`, the abnormal state may extend to macOS input or a device utility/remapper. Neither comparison establishes a cause.

### Recover and retest the same immutable build

Save unrelated work first. After each applicable step, repeat the idle workbench probe and check the original Canvas interaction using the same tested SHA.

1. If the abnormal result is confined to VS Code, quit the application completely with **Cmd+Q**, not just by closing its windows. Launch the same tested SHA in a fresh host and recheck.
2. If it persists and ELECOM Mouse Assistant is installed, check for its background/remapping components in Activity Monitor. The visible app alone may not stop them. Names may differ by version; `MouseEventChange` and `ElecomGesture` were seen on earlier macOS versions. If you recognize the relevant components, stop them, restart VS Code, and recheck. A recovery at this step suggests involvement but does not establish the cause.
3. Restart the Mac only as a last resort. Reopen the same tested SHA and verify both that the idle value is `0` and that the original Canvas interaction works. Record the tested SHA, workbench and browser values, which steps were tried, and what recovered.

Treat the host input state as a candidate to investigate, not an automatic product failure. Classification, including any stabilization accounting, follows [the nuinuiCAD Manual E2E policy](https://github.com/sayosomi/dev-context/blob/main/projects/nuinuiCAD/MANUAL-E2E.md).
