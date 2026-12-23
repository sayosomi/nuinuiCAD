# Definition-root baseline (#2964 S0)

Temporary migration evidence, not a new language specification. Tested
protected main 1fd0ae25fcad17eab03d99c716607751881c476b with the current
canonical parser, graph/semantic resolver, TypeScript reference evaluator
and actual Rust evaluator. The added tests are in
`test/moduleBodyPointRootRust.integration.test.ts`; related existing whole
geometry and point root tests remain unchanged.

| Source case | Current nui 1 | Agreed future definition-root expectation |
| --- | --- | --- |
| File `::Anchor` | File declaration (800,80), regardless of inner Group depth | Same file declaration |
| File `::G1::...::Anchor` | Explicit segment chain to nested Group member (depth 0–5 tested) | Namespace segment chain to equivalent declaration; no runtime namespace container |
| Saved definition Module body `Anchor` | Nearest lexical declaration, even when it shadows Module and file declarations | Same lexical shadowing |
| Module `module::Anchor` | Module direct drawable; instance values differ (X=5, 30, optional Trial 55) | Migrate to `::Anchor`, exact defining Module declaration, not file or caller |
| Module `::Anchor` | Lexical file-root candidate (400,40); semantic capture rejected | Defining Module-root candidate (X,0) under future semantics; same bytes, different owner |
| Module `module::G1::Anchor` | Explicit diagnostic for more than one direct name | `::G1::Anchor` with arbitrary namespace path |
| #2961 `extract Guide(... Guide::Upper..Guide::Lower)` | Same-name inner extract shadows outer Group; rejected. Renamed extract control returns intervals (7,0)→(13,0), (32,0)→(38,0). Old explicit `module::Guide::Upper` rejected and old `::Guide::Upper` selects file Group, not Module Group. | Explicit `::Guide::Upper..::Guide::Lower` selects outer definition namespace, exact endpoints and geometry matching renamed control. Relative shadowing still rejects. |
| Same-name inner transformCopy and `Mirror.Bottom` | Relative receiver shadowed by inner copy; no Bottom part, diagnostic. Renamed inner control uses outer generated point, not original Bottom: (1,3)→(1,8), (26,3)→(26,8). Old `::Mirror.Bottom` rejected. | Inside namespace/if, `::Mirror.bottom` selects defining Module's generated part, same coordinate as control, not the original point. Relative reference still rejected. |
| Wrong geometry type, private export use, outer capture, or dependency cycle | Rejected, existing canonical diagnostic/graph tests | Retain rejection; namespace must not relax accessibility or dependency rules |

The fixtures assert the actual parser-owned physical operand and declaration
ranges, canonical lexical segment identities, Module geometry reference
targets, generated part source owner, actual runtime final-stage dependency
and per-instance computed coordinates. Authoring includes the Example instance
and formal output excludes it; both preserve the two ordinary instances.
The old qualifier keyword is not a declaration. No test asserts a known
unsupported future syntax as valid on current main.

No product code, public grammar, live user patterns or Dogfood changed in S0.
