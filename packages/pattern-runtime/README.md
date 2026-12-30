# Development-only TypeScript execution

This private workspace package is the #3539 execution milestone. It is not
connected to the editor, CLI, MCP or production file/output commands.

- The trusted host obtains current source snapshots, selects the source file
  and named callable export, and holds execution authorization for the exact
  project, revision, source fingerprint, entry and approved dependency
  identities. `inspectPatternIdentity` only examines snapshot data; it never
  evaluates author code. Inspection/compilation is not execution permission.
- `inspectInstalledDependency` reads host-selected files from a project-local
  installed package whose version matches the lock. It checks realpath
  confinement and returns a content fingerprint. Approval must come from
  the host's actual trust/approval record, not a value supplied by author code
  or blindly refreshed from a changed snapshot. A missing/changed/unapproved
  dependency fails closed. No install, network lookup or user project script is run.
- `preparePattern` verifies the snapshot against that authority and uses
  esbuild to bundle TS/ESM. The current supported subset is explicit relative
  project/approved package module paths (.ts/.mts/.js/.mjs) and approved package
  entry specifiers, including literal dynamic imports. The host provides
  exact dependency file snapshots; there is no ambient resolver fallback.
  Unsupported CommonJS forms, computed imports and bundler warnings fail
  rather than silently changing behavior.
- `PatternSession` checks the host's **current** authority before launching
  and before accepting or reading a result, owns its request sequence and
  cancellation, and exposes a transport boundary. The trusted host calls
  `authorityChanged()` on changes to revoke invalidated work immediately; the
  read and publish checks are independent backstops. Restoring trust never
  resumes an invalidated operation. The browser transport creates a fresh
  sandboxed opaque-origin frame and classic dedicated Worker per run, after
  permission, to execute the ES module bundle and real WASM in one Worker.
  The SDK initializes before the selected author module is evaluated.
  The private message relay transports only one bounded JSON result or
  diagnostic, not filesystem/command requests. No SDK operation crosses it.
- The browser adapter uses an opaque origin, restrictive CSP and browser
  isolation, not a Node Worker or an in-process VM as a security boundary.
  Termination disposes the isolated frame/Worker, and the host ignores stale
  results. This milestone does not promise per-Worker hard memory quotas or
  isolation on other engines or host surfaces. VS Code/headless adapters must
  independently establish equivalent restrictions before enabling execution.
  If the isolation transport is unavailable it fails; there is no permissive
  fallback. This development host does not save files.

## Verification

With locked project dependencies installed, a task-owned Cargo target and a
sandbox-enabled Chromium executable (set `CHROME_BIN` if not auto-detected):

```sh
export CARGO_TARGET_DIR=/absolute/task/target
cargo rustc --locked --manifest-path rust-evaluator/Cargo.toml --lib --release --target wasm32-unknown-unknown --crate-type cdylib
export NUI_GEOMETRY_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"
./node_modules/.bin/tsc -p packages/pattern-runtime/tsconfig.json --noEmit
TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/worker.test.ts
```

The test uses a locally installed, lock-matched calculation library and the
real SDK in an actual Chromium Worker with sandbox enabled, and a synthetic
loopback endpoint to check network denial without contacting external sites.
It includes actual infinite-loop termination (Worker closure observed), stale
result rejection, corrected execution, and one host request/response for both
one and 1,000 geometry operations. These are structural transport measurements,
not Canvas performance claims. The test intentionally runs in Node/Chromium,
not the ordinary jsdom Vitest suite.
