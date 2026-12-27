import {describe,expect,inject,it,vi} from "vitest";
import {mkdtemp,readFile,rm,writeFile} from "node:fs/promises";
import {join} from "node:path";
import {tmpdir} from "node:os";
import {execFileSync} from "node:child_process";
import {choosePrintCalibration} from "./printCalibrationPicker";
import {createPrintCalibrationProfiles} from "./printCalibrationProfiles";
vi.mock("vscode",()=>({Uri:{file:(fsPath:string)=>({scheme:"file",fsPath})}}));

const profileDraft={name:"Brother 自宅",measurements:{targetMm:180,measuredXmm:179.2,measuredYmm:180.2}};
const fixture=()=>{
  let stored:unknown;
  const update=vi.fn(async(_key:string,value:unknown)=>{stored=JSON.parse(JSON.stringify(value));});
  let next=0;
  const profiles=createPrintCalibrationProfiles({get:()=>stored,update},()=>String(++next));
  const window={showQuickPick:vi.fn(),showInputBox:vi.fn(),showWarningMessage:vi.fn(),showInformationMessage:vi.fn(),
    showErrorMessage:vi.fn(),showSaveDialog:vi.fn()};
  const exportSheet=vi.fn<(path:string)=>Promise<void>>(async()=>undefined);
  const run=()=>choosePrintCalibration({profiles,displayLanguage:"en",documentPath:"/tmp/pattern.nui",exportSheet,
    window:window as unknown as NonNullable<Parameters<typeof choosePrintCalibration>[0]["window"]>});
  return {profiles,window,update,exportSheet,run};
};
const kind=(value:string)=>(items:{calibrationAction?:string}[])=>items.find(item=>item.calibrationAction===value);
const label=(value:string)=>(items:{label:string}[])=>items.find(item=>item.label===value);

describe("#1786 native calibration picker",()=>{
  it("shows the explicit default first but selecting standard or cancelling never writes it",async()=>{
    const {profiles,window,update,run}=fixture();
    await profiles.create(profileDraft);await profiles.setDefault("1");
    const writes=update.mock.calls.length;
    window.showQuickPick.mockImplementationOnce(items=>{
      expect(items[0]).toMatchObject({calibrationAction:"profile",detail:"Device default",label:profileDraft.name});
      expect(items[1]).toMatchObject({calibrationAction:"standard"});return kind("standard")(items);
    }).mockResolvedValueOnce(undefined);
    expect(await run()).toBeNull();expect(await run()).toBeUndefined();
    expect(profiles.state().defaultProfileId).toBe("1");expect(update).toHaveBeenCalledTimes(writes);
  });
  it("does not silently select a profile that was edited while the choice was open",async()=>{
    const {profiles,window,run}=fixture();
    await profiles.create(profileDraft);
    window.showQuickPick.mockImplementationOnce(async items=>{
      const selection=kind("profile")(items);
      await profiles.edit("1",{...profileDraft,name:"Changed"});
      return selection;
    }).mockImplementationOnce(kind("profile"));
    expect(await run()).toMatchObject({id:"1",name:"Changed"});
    expect(window.showWarningMessage).toHaveBeenCalledExactlyOnceWith("The profile changed. Select it again.");
  });
  it("creates a named profile from measured X/Y, displays exact percentage and does not implicitly set a default",async()=>{
    const {profiles,window,run}=fixture();
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("create"))
      .mockImplementationOnce((items,options)=>{
        expect(options.placeHolder).toContain("X 100.4464% / Y 99.8890%");return items[0];
      }).mockImplementationOnce(kind("profile"));
    window.showInputBox.mockResolvedValueOnce(profileDraft.name).mockResolvedValueOnce("180")
      .mockResolvedValueOnce("179.2").mockResolvedValueOnce("180.2");
    expect(await run()).toMatchObject({id:"1",name:profileDraft.name,factors:{x:180/179.2,y:180/180.2}});
    expect(profiles.state().defaultProfileId).toBeNull();
  });
  it("sets a device default only through the explicit management action and saves an independent standard sheet",async()=>{
    const {profiles,window,exportSheet,run}=fixture();
    await profiles.create(profileDraft);
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("setDefault"))
      .mockImplementationOnce(label(profileDraft.name)).mockImplementationOnce(kind("sheet"))
      .mockImplementationOnce(kind("standard"));
    window.showSaveDialog.mockResolvedValueOnce({scheme:"file",fsPath:"/tmp/check"});
    expect(await run()).toBeNull();
    expect(profiles.state().defaultProfileId).toBe("1");
    expect(exportSheet).toHaveBeenCalledExactlyOnceWith("/tmp/check.pdf");
    expect(window.showSaveDialog).toHaveBeenCalledWith(expect.objectContaining({
      defaultUri:expect.objectContaining({fsPath:"/tmp/print-calibration-A4.pdf"}),title:expect.stringContaining("100%")
    }));
  });
  it.each([false,true])("extensionless sheet collision reaches actual Rust only with consent=%s",async consent=>{
    const {profiles,window,exportSheet,run}=fixture();
    const dir=await mkdtemp(join(tmpdir(),"nuinui-sheet-save-"));
    try{
      const stem=join(dir,"measurement"),target=stem+".pdf";
      await writeFile(target,"existing");
      const binary=inject("rustStdioParityBinaryPath" as never) as unknown as string;
      exportSheet.mockImplementation(async(path:string)=>{
        const response=JSON.parse(execFileSync(binary,[],{input:JSON.stringify({id:1,exportOutput:{path,payload:{kind:"printCalibrationSheet"}}})+"\n",encoding:"utf8",timeout:10_000}));
        if(response.error||!response.payload?.exported)throw Error(response.error??"Rust did not export");
      });
      window.showQuickPick.mockImplementationOnce(kind("sheet")).mockResolvedValueOnce(undefined);
      window.showSaveDialog.mockResolvedValueOnce({scheme:"file",fsPath:stem});
      window.showWarningMessage.mockResolvedValueOnce(consent?"Replace":undefined);
      expect(await run()).toBeUndefined();
      expect(window.showWarningMessage).toHaveBeenCalledWith(expect.stringContaining(target),{modal:true},"Replace");
      if(consent){
        expect(exportSheet).toHaveBeenCalledExactlyOnceWith(target);
        expect((await readFile(target)).subarray(0,5).toString()).toBe("%PDF-");
      }else{
        expect(exportSheet).not.toHaveBeenCalled();
        expect(await readFile(target,"utf8")).toBe("existing");
      }
      expect(profiles.state().defaultProfileId).toBeNull();
    }finally{await rm(dir,{recursive:true,force:true});}
  });
  it("renames the existing ID without changing the default, then explicitly deletes it",async()=>{
    const {profiles,window,run}=fixture();
    await profiles.create(profileDraft);await profiles.setDefault("1");
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("edit"))
      .mockImplementationOnce(label(profileDraft.name)).mockImplementationOnce(items=>items[0])
      .mockImplementationOnce(kind("profile"));
    window.showInputBox.mockResolvedValueOnce("Renamed").mockResolvedValueOnce("180")
      .mockResolvedValueOnce("179.2").mockResolvedValueOnce("180.2");
    expect(await run()).toMatchObject({id:"1",name:"Renamed"});
    expect(profiles.state().defaultProfileId).toBe("1");
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("remove"))
      .mockImplementationOnce(label("Renamed")).mockImplementationOnce(kind("standard"));
    window.showWarningMessage.mockResolvedValueOnce("Delete");
    expect(await run()).toBeNull();
    expect(profiles.state()).toEqual({version:1,profiles:[],defaultProfileId:null});
  });
  it("clears the default explicitly without deleting the profile",async()=>{
    const {profiles,window,run}=fixture();
    await profiles.create(profileDraft);await profiles.setDefault("1");
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("clearDefault"))
      .mockImplementationOnce(items=>{
        expect(items[0]).toMatchObject({calibrationAction:"standard",detail:"Device default"});
        return items[0];
      });
    expect(await run()).toBeNull();
    expect(profiles.state().defaultProfileId).toBeNull();expect(profiles.state().profiles).toHaveLength(1);
  });
  it("validates data at explicit save, does not persist an extreme factor",async()=>{
    const {profiles,window,run,update}=fixture();
    window.showQuickPick.mockImplementationOnce(kind("manage")).mockImplementationOnce(kind("create")).mockResolvedValueOnce(undefined);
    window.showInputBox.mockResolvedValueOnce("Invalid").mockResolvedValueOnce("180").mockResolvedValueOnce("1").mockResolvedValueOnce("180");
    expect(await run()).toBeUndefined();
    expect(update).not.toHaveBeenCalled();expect(profiles.state().profiles).toEqual([]);
    expect(window.showErrorMessage).toHaveBeenCalledWith(expect.stringContaining("50%–200%"));
  });
});
