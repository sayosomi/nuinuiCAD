// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mayAliasStandaloneSnapshotPath, saveStandaloneSnapshot } from "./standaloneSnapshotSave";

describe("new-file Snapshot save transaction (#3221)", () => {
  let folder: string;
  let original: string;
  const content = "nui 1\npoint A = coordinate(x: 2, y: 3)\n";
  beforeEach(() => {
    folder = mkdtempSync(join(tmpdir(), "snapshot-save-"));
    original = join(folder,"face.nui");
    writeFileSync(original,"original");
  });
  afterEach(() => rmSync(folder,{force:true,recursive:true}));
  const request = () => ({
    sourcePath: original, sourceText: content,
    isCurrent: vi.fn(() => true),
    revalidateDependencies: vi.fn(async () => true),
    openPaths: vi.fn((): string[] => [original]),
    chooseDestination: vi.fn(async (path:string): Promise<{scheme:string;fsPath:string}|undefined> => ({scheme:"file",fsPath:path})),
    openSource: vi.fn<(path:string) => Promise<void>>(async () => {})
  });

  const unicodeAliases=[["Σ","ς"],["ß","SS"],["ẞ","ss"],["ﬀ","ff"],["ſ","s"],["é","e\u0301"]] as const;
  it.each(unicodeAliases)("recognizes potential Unicode unsaved pathname aliases on macOS: %s / %s",(a,b)=>{
    expect(mayAliasStandaloneSnapshotPath(join(folder,a+".nui"),join(folder,b+".nui"),"darwin")).toBe(true);
    expect(mayAliasStandaloneSnapshotPath(join(folder,a+".nui"),join(folder,b+"_2.nui"),"darwin")).toBe(false);
  });
  it.skipIf(process.platform!=="darwin").each(unicodeAliases)("never creates a new file aliasing an unsaved open macOS editor: %s / %s",async(a,b)=>{
    const r=request(),open=join(folder,a+".nui"),candidate=join(folder,b+".nui");
    r.openPaths.mockReturnValue([original,open]);
    r.chooseDestination.mockResolvedValue({scheme:"file",fsPath:candidate});
    expect(await saveStandaloneSnapshot(r)).toEqual({status:"destination-unavailable"});
    expect(existsSync(candidate)).toBe(false);expect(existsSync(open)).toBe(false);
    expect(r.openSource).not.toHaveBeenCalled();expect(readFileSync(original,"utf8")).toBe("original");
  });
  it("suggests a free numbered path including unsaved open editors and opens only the new Source", async () => {
    const r = request();
    const first = join(folder,"face_snapshot.nui");
    const second = join(folder,"face_snapshot_2.nui");
    const third = join(folder,"face_snapshot_3.nui");
    writeFileSync(first,"existing");
    r.openPaths.mockReturnValue([original,second]);
    expect(await saveStandaloneSnapshot(r)).toEqual({status:"saved",path:third});
    expect(r.chooseDestination).toHaveBeenCalledWith(third);
    expect(readFileSync(third,"utf8")).toBe(content);
    expect(readFileSync(original,"utf8")).toBe("original");
    expect(readFileSync(first,"utf8")).toBe("existing");
    expect(existsSync(second)).toBe(false);
    expect(r.openSource).toHaveBeenCalledExactlyOnceWith(third);
  });
  it("never overwrites a file created between the suggestion and exclusive creation", async () => {
    const r = request();
    const path = join(folder,"face_snapshot.nui");
    r.chooseDestination.mockImplementation(async suggested => {
      expect(suggested).toBe(path);
      writeFileSync(path,"unrelated new bytes");
      return {scheme:"file",fsPath:path};
    });
    expect(await saveStandaloneSnapshot(r)).toEqual({status:"destination-unavailable"});
    expect(readFileSync(path,"utf8")).toBe("unrelated new bytes");
    expect(readFileSync(original,"utf8")).toBe("original");
    expect(r.openSource).not.toHaveBeenCalled();
  });
  it.each(["cancel","stale-selection","stale-saved-dependency","same-source","open-destination","nonlocal","collision-link","write-error"] as const)(
    "leaves the original and other destinations untouched on %s", async mode => {
      const r = request();
      const path = join(folder,"face_snapshot.nui");
      if (mode === "collision-link") symlinkSync(original,path);
      r.chooseDestination.mockImplementation(async () => {
        if (mode === "cancel") return undefined;
        if (mode === "stale-selection") r.isCurrent.mockReturnValue(false);
        if (mode === "stale-saved-dependency") r.revalidateDependencies.mockResolvedValue(false);
        if (mode === "open-destination") r.openPaths.mockReturnValue([original,path]);
        return {scheme:mode === "nonlocal" ? "remote" : "file",
          fsPath:mode === "same-source" ? original : mode === "write-error" ? join(folder,"missing","face.nui") : path};
      });
      const status = mode === "cancel" ? "cancelled" : mode.startsWith("stale") ? "stale"
        : mode === "write-error" ? "write-failed" : "destination-unavailable";
      expect(await saveStandaloneSnapshot(r)).toEqual({status});
      expect(readFileSync(original,"utf8")).toBe("original");
      expect(r.openSource).not.toHaveBeenCalled();
      if (mode === "collision-link") expect(readFileSync(path,"utf8")).toBe("original");
      else expect(existsSync(path)).toBe(false);
    }
  );
  it.runIf(process.platform === "darwin")("refuses an equivalent Unicode spelling of an open, unsaved macOS path", async () => {
    const r = request();
    const decomposed = join(folder,"か\u3099.nui");
    const composed = join(folder,"が.nui");
    r.openPaths.mockReturnValue([original,decomposed]);
    r.chooseDestination.mockResolvedValue({scheme:"file",fsPath:composed});
    expect(await saveStandaloneSnapshot(r)).toEqual({status:"destination-unavailable"});
    expect(existsSync(composed)).toBe(false);
    expect(existsSync(decomposed)).toBe(false);
    expect(r.openSource).not.toHaveBeenCalled();
  });
  it("honors a changed filename and reports Source open failure separately from successful save", async () => {
    const r = request();
    r.chooseDestination.mockResolvedValue({scheme:"file",fsPath:join(folder,"別名")});
    r.openSource.mockRejectedValue(Error("open failed"));
    const path = join(folder,"別名.nui");
    expect(await saveStandaloneSnapshot(r)).toEqual({status:"saved-source-open-failed",path});
    expect(readFileSync(path,"utf8")).toBe(content);
  });
});
