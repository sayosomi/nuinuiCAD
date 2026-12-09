import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";

export const NATIVE_RELEASE_FIXTURE_IDS = [
  "release-small-v1",
  "interactive-medium-v3",
  "interactive-large-v3",
  "release-imported-large-v1"
] as const;

export type NativeReleaseFixtureId = (typeof NATIVE_RELEASE_FIXTURE_IDS)[number];

export const NATIVE_RELEASE_TARGETS = {
  coordinate: { elementPath: "Benchmark::DragPoint", pointerDeltaCssPx: { x: 12, y: 8 } },
  offset: { elementPath: "Benchmark::CurveEnd", pointerDeltaCssPx: { x: 12, y: 8 }, from: "DragPoint" },
  bezier: { elementPath: "Benchmark::DragCurve", pointerDeltaCssPx: { x: 12, y: -8 }, handleRole: "start" }
} as const;

type File = { name: string; source: string; sha256: string };
const sha256 = (text: string): string => createHash("sha256").update(text).digest("hex");
const makeFile = (name: string, source: string): File => ({ name, source, sha256: sha256(source) });

const fixtureFilesFor = (root: string, id: NativeReleaseFixtureId): readonly File[] => {
  const read = (file: string) => readFileSync(join(root, file), "utf8");
  switch (id) {
    case "release-small-v1":
      return [makeFile("root.nui", read("native-release-v1/small.nui"))];
    case "interactive-medium-v3":
    case "interactive-large-v3":
      return [makeFile("root.nui", read(`${id}.nui`))];
    case "release-imported-large-v1": {
      const importedRoot = read("canvas-open-v1/imported-root.nui").replace(/\s*$/, "\n");
      const releaseGroup = read("native-release-v1/small.nui").replace(/^nui 1\r?\n/, "");
      return [
        makeFile("root.nui", importedRoot + releaseGroup),
        makeFile("panel-library.nui", read("canvas-open-v1/panel-library.nui"))
      ];
    }
  }
};

export const loadNativeReleaseFixture = (fixtureDirectory: string, id: NativeReleaseFixtureId) => {
  const files = fixtureFilesFor(fixtureDirectory, id);
  return {
    id,
    files,
    root: files[0]!,
    hash: `sha256:${sha256(JSON.stringify(files.map(({ name, sha256 }) => [name, sha256])))}`,
    targets: NATIVE_RELEASE_TARGETS
  };
};
