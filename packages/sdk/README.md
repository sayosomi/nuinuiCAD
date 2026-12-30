# Development-only TypeScript geometry SDK

Use ordinary TypeScript imports, named construction inputs, and inferred
named part results. See `examples/hand.ts` and `examples/measure.ts`.
The workspace package is private and is not a production execution entry.

A development host explicitly initializes one real Rust WebAssembly module
via `initializeGeometryWasm(module)` from `@nuinuicad/sdk/development`.
Author code imports only `@nuinuicad/sdk`; construction calls are synchronous
thereafter. Coordinates use mm, Y-up and degrees. Path measurements are plain
numbers; measured angles follow the native inward tangent convention and a
zero-length segment has unavailable directions. Points and paths are
immutable; no legacy source or original document is evaluated by the SDK.

Run in a checkout with the locked project dependencies installed and a
task-owned absolute Cargo target directory. Add the wasm32 target to the
active Rust toolchain if needed.

```sh
export CARGO_TARGET_DIR=/absolute/task/target
cargo rustc --locked --manifest-path rust-evaluator/Cargo.toml --lib --release --target wasm32-unknown-unknown --crate-type cdylib
export NUI_GEOMETRY_WASM="$CARGO_TARGET_DIR/wasm32-unknown-unknown/release/nuinuicad_rust_evaluator.wasm"
node --test rust-evaluator/tests/direct-geometry-wasm.mjs
./node_modules/.bin/tsc -p packages/sdk/tsconfig.json --noEmit
TSX_TSCONFIG_PATH=packages/sdk/tsconfig.json node --import tsx --test packages/sdk/test/hand.test.ts
```

The last test runs the synthetic consumer in an isolated directory containing
only the SDK, examples and explicitly initialized WASM (no legacy compiler
or native process). Separately, Cargo runs the existing native evaluator as
the comparison oracle for endpoints, join, controls, tangents and lengths.
The independent oracle requires the same locked native dependencies; tests
are run with Node's test runner rather than the browser-facing Vitest suite.
