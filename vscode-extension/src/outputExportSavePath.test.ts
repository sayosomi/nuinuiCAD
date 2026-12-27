import {mkdtemp,readFile,rm,writeFile,symlink} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {describe,expect,it,vi} from "vitest";
import type * as vscode from "vscode";
import {resolveOutputExportSavePath} from "./outputExportSavePath";

describe("native output save destination",()=>{
  it.each(["pdf","svg"] as const)("extension collision requires exact destination consent: %s",async extension=>{
    const dir=await mkdtemp(join(tmpdir(),"nuinui-output-path-"));
    try{
      const requested=join(dir,"out"),final=requested+"."+extension;
      const selected={scheme:"file",fsPath:requested} as vscode.Uri;
      const showWarningMessage=vi.fn(),window={showWarningMessage};
      const run=(uri=selected)=>resolveOutputExportSavePath({selected:uri,extension,displayLanguage:"en",window});
      expect(await run()).toBe(final);
      expect(showWarningMessage).not.toHaveBeenCalled();
      await writeFile(final,"existing");
      expect(await run()).toBeNull();
      expect(showWarningMessage).toHaveBeenCalledWith(expect.stringContaining(final),{modal:true},"Replace");
      expect(await readFile(final,"utf8")).toBe("existing");
      showWarningMessage.mockResolvedValueOnce("Replace");
      expect(await run()).toBe(final);
      showWarningMessage.mockClear();
      expect(await run({...selected,fsPath:final} as vscode.Uri)).toBe(final);
      expect(showWarningMessage).not.toHaveBeenCalled();
      await rm(final);await symlink(join(dir,"missing"),final);
      expect(await run()).toBeNull();
    }finally{await rm(dir,{recursive:true,force:true});}
  });
});
