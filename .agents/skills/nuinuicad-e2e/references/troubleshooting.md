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

A recorded 2026-09-24 incident showed idle `MouseEvent.buttons === 16` in both the nuinuiCAD Webview and VS Code workbench, with no button pressed. Pointer operations failed while wheel zoom could still work. Restarting macOS restored interaction at the same tested commit, but the root cause was not established. This observation does not prove a physically stuck button or a mouse-driver defect.

If the symptom recurs, the Human can open **Developer: Toggle Developer Tools** and run this in the VS Code workbench console, not Webview DevTools:

```js
({ isTop: window === window.top,
   hasWorkbench: !!document.querySelector(".monaco-workbench") })
```

Both values should be true. Then listen for one pointer move without pressing a button:

```js
new Promise(resolve => {
  document.addEventListener("mousemove", e => resolve({
    button: e.button, buttons: e.buttons
  }), { once: true, capture: true });
}).then(console.log)
```

If `buttons` is 0, investigate other causes. If it is 16, compare the same probe in a normal browser. A VS Code-only abnormal value suggests a host input issue, but does not establish its cause. Save unrelated work before restarting VS Code; restart the Mac only as a last resort. Retest the same immutable build and report the actual observations.
