import { describe, expect, it } from "vitest";
import { chmodSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { configuredCanvasReadonly } from "./canvasNativeWritePermission";
import { isNativeCanvasFileWritable } from "./canvasNativeFileAccess";

describe("#3147 hidden native Source write permission", () => {
  it("checks actual local file permissions and refuses missing/directory destinations", () => {
    const root = mkdtempSync(join(tmpdir(), "nui3147-permission-"));
    try {
      const file = join(root, "sample.nui");
      writeFileSync(file, "nui 1\n");
      chmodSync(file, 0o644);
      expect(isNativeCanvasFileWritable(file)).toBe(true);
      chmodSync(file, 0o444);
      expect(isNativeCanvasFileWritable(file)).toBe(false);
      expect(isNativeCanvasFileWritable(join(root, "absent.nui"))).toBe(false);
      expect(isNativeCanvasFileWritable(root)).toBe(false);
    } finally { rmSync(root, { recursive: true, force: true }); }
  });

  it("does not normalize a literal POSIX backslash into an exclusion", () => {
    if (sep === "\\") return;
    expect(configuredCanvasReadonly("/root/foo\\a.nui", "foo\\a.nui", {"**/*.nui":true}, {"foo/a.nui":true})).toBe(true);
    expect(configuredCanvasReadonly("/root/a\n.nui", "a\n.nui", {"**/*.nui":true}, {"**/*.nui":true})).toBe(true);
  });

  it.each([
    ["/root/a.nui", "a.nui", { "**/a.nui": true }, {}, true],
    ["/root/sub/a.nui", "sub/a.nui", { "**/a.nui": true }, {}, true],
    ["/root/sub/b.nui", "sub/b.nui", { "**/a.nui": true }, {}, false],
    ["/root/sub/a.nui", "sub/a.nui", { "sub/**": true }, { "**/a.nui": true }, false],
    ["/root/sub/a.nui", "sub/a.nui", { "/root/sub/*.nui": true }, {}, true],
    ["/root/A.nui", "A.nui", { "**/a.nui": true }, { "**/a.nui": true }, true],
    ["/root/a.nui", "a.nui", { "**/a.nui": false }, {}, false],
    ["/root/a.nui", "a.nui", { "**/{a,b}.nui": true }, {}, true],
    ["/root/a.nui", "a.nui", { "**/a.nui": true }, { "**/{a,b}.nui": true }, true],
    ["/outside/a.nui", undefined, { "**/b.nui": true }, {}, false],
    ["/root/a.nui", "a.nui", { " a.nui ": true }, {}, true],
    ["/root/a.nui", "a.nui", { "**/a.nui ": true }, {}, true],
    ["/root/a.nui", "a.nui", { "a.nui/**": true }, {}, true],
    ["/root/a.nui", "a.nui", { "a.nui/": true }, {}, true],
    ["/root/a.nui", "a.nui", { "**/root/a.nui": true, "/other/*": true }, {}, true],
    ["/root/a.nui", "a.nui", { "**/root/a.nui": true }, { " /root/a.nui": true }, true],
    ["/root/a.nui", "a.nui", { "**/a.nui": true }, { "a.nui/**": true }, true],
    ["/root/a.nui", "a.nui", { "**/**/a.nui": true }, { "**/**/a.nui": true }, true],
    ["/root/b.nui", "b.nui", { "**/*.md": true }, {}, false],
    ["/root/a.nui", "a.nui", { "different/a.nui": true }, {}, true],
    ["/outside/a.nui", undefined, {}, {}, false]
  ] as const)("guards scoped glob %s, path %s", (path, relative, include, exclude, expected) => {
    expect(configuredCanvasReadonly(path, relative, include, exclude)).toBe(expected);
  });
});
