# Independent TypeScript pattern project (development boundary)

The SDK remains a **private, source-only workspace package**. An independent
project may type-check against a local copy of `@nuinuicad/sdk` using ordinary
TypeScript package resolution. This is not an npm release, a standalone
application, a promise of arbitrary package support, or a formal output API.
Do not copy files or install dependencies automatically in a real pattern
project.

## Author code

For example, in `piece.ts`:

```ts
import { definePart, offset, segment } from '@nuinuicad/sdk'
import type { Point } from '@nuinuicad/sdk'

export const Piece = definePart({
  draw: ({ base, width }: { base: Point; width: number }) => {
    const end = offset(base, width, 0)
    const edge = segment(base, end)
    return {
      drawing: { outline: { edge } },
      refs: { end, length: edge.length },
    }
  },
})
```

In `preview.ts`:

```ts
import { canvas, point } from '@nuinuicad/sdk'
import { Piece } from './piece.ts'

export const view = canvas({
  draw: () => Piece({ base: point(5, 7), width: 12 }),
})
```

Use ES modules and a strict TS project configuration with
`moduleResolution: "Bundler"`, `target: "ES2023"`,
`allowImportingTsExtensions: true`, `noEmit: true`, and the standard ES/DOM
libraries. The author imports only the package root; host initialization,
source-edit services, and the function that executes Canvas declarations
are not part of those exports. The Part exposes only its explicit `refs`
to callers and its drawing to the Canvas.

## Host responsibilities

A trusted development host initializes one real Rust geometry WASM module and
executes only the selected entry. This uses the existing development subpath;
do not import it from pattern modules. The author-facing root has no
initialization or execution capability. A normal TypeScript import of the
lazy declarations does not start a preview.

The current SDK exports TypeScript files, so a local copied package needs a
TypeScript-capable bundler for ordinary Node execution (Node's built-in
type stripping does not support TypeScript in a copied `node_modules` package).
Shipping compiled JavaScript, declarations and package-managed WASM is a
future distribution concern. The runtime's own bundler already handles SDK
source. No new public initializer or second evaluator is required here.

The existing runtime can explicitly approve locked, installed ESM dependency
files for a selected execution entry. That is not the same as permitting any
third-party import in the registered VS Code Canvas source collector, which
currently accepts the SDK root and project-relative modules only. Do not
weaken either check; formal output and broader headless integration are owned
by their separate migration Issues.

## Verification

With the real geometry WASM built for this checkout, run:

```sh
NUI_GEOMETRY_WASM=/absolute/path/to/geometry.wasm TSX_TSCONFIG_PATH=packages/pattern-runtime/tsconfig.json node --import tsx --test packages/pattern-runtime/test/external-project.test.ts
```

The test creates an independent disposable project containing a copy of
the SDK and an existing locked dependency, with no workspace resolution or
VS Code types. It runs standard strict TypeScript, separate bundled native
Node/WASM execution, and actual sandbox-enabled Chromium Worker execution
of a selected callable and a separate explicitly declared Canvas. Exact
coordinates and length form the independent analytic oracle. Negative
controls include private fields, wrong input types, host-only root imports,
an unapproved dependency, author import of the host subpath, an untrusted
or different entry and unselected-entry traps. It does not modify real
patterns or publish a package.
