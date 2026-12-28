import * as vscode from "vscode";
import { basename, dirname, join } from "node:path";
import { resolveOutputExportSavePath } from "./outputExportSavePath";
import { createTranslator, resolveLocale, type TranslationCatalog } from "./localization";
import { calculatePrintCalibration, capturePrintCalibration, type PrintCalibrationError,
  type PrintCalibrationProfile, type PrintCalibrationMeasurements } from "../../src/output/printCalibration";
import type { createPrintCalibrationProfiles } from "./printCalibrationProfiles";

type Profiles=ReturnType<typeof createPrintCalibrationProfiles>;
const catalog={
  title:{en:"PDF print calibration",ja:"PDF印刷補正"},
  standard:{en:"No compensation (standard)",ja:"補正なし（標準）"},
  currentDefault:{en:"Device default",ja:"この端末の既定"},
  once:{en:"Choose compensation for this PDF only",ja:"このPDFに適用する補正を選択"},
  manage:{en:"Manage calibration profiles…",ja:"補正プロファイルを管理…"},
  sheet:{en:"Save A4 calibration PDF…",ja:"A4キャリブレーション用PDFを保存…"},
  create:{en:"Add measured profile…",ja:"実測値からプロファイルを追加…"},
  edit:{en:"Edit or rename profile…",ja:"プロファイルの編集・改名…"},
  remove:{en:"Delete profile…",ja:"プロファイルを削除…"},
  setDefault:{en:"Set device default…",ja:"この端末の既定を設定…"},
  clearDefault:{en:"Set default to no compensation",ja:"既定を補正なしにする"},
  selectProfile:{en:"Choose a profile",ja:"プロファイルを選択"},
  name:{en:"Profile name (printer and printing conditions)",ja:"プロファイル名（プリンター・印刷条件など）"},
  target:{en:"Reference dimension (mm: 180 / 150 / 100 / 50 or custom). Print at 100% with Fit to page disabled.",ja:"測る正方形の基準寸法（mm：180 / 150 / 100 / 50、自由入力可）。100%で印刷し、用紙に合わせるをオフにします。"},
  measuredX:{en:"Measured horizontal length (mm), line center to line center",ja:"横方向の実測長（mm、線の中心間）"},
  measuredY:{en:"Measured vertical length (mm), line center to line center",ja:"縦方向の実測長（mm、線の中心間）"},
  validNumber:{en:"Enter a positive finite number in mm.",ja:"正の有限数をmmで入力してください。"},
  validName:{en:"Enter a profile name.",ja:"プロファイル名を入力してください。"},
  save:{en:"Save profile",ja:"プロファイルを保存"},
  confirmFactors:{en:"Apply X {x}% / Y {y}% when this profile is selected.",ja:"このプロファイルの補正倍率：横 {x}% / 縦 {y}%"},
  deleteConfirmation:{en:"Delete calibration profile {name}?",ja:"補正プロファイル「{name}」を削除しますか？"},
  delete:{en:"Delete",ja:"削除"},
  changed:{en:"The profile changed. Select it again.",ja:"プロファイルが変更されました。選び直してください。"},
  sheetInstruction:{en:"Print the A4 calibration PDF at 100% / Actual size with Fit to page disabled. Choose a 180, 150, 100 or 50 mm square and measure between line centers.",ja:"A4キャリブレーション用PDFは100%（実際のサイズ）で印刷し、「用紙に合わせる」をオフにしてください。180・150・100・50mmの正方形から選び、線の中心間を実測します。"},
  savedSheet:{en:"Saved {file}.",ja:"{file} を保存しました。"},
  localFile:{en:"Choose a local PDF file path.",ja:"ローカルのPDF保存先を選択してください。"},
  "invalid-measurement":{en:"Measurement must be a positive finite number.",ja:"実測値は正の有限数で指定してください。"},
  "extreme-factor":{en:"At least one compensation factor is outside 50%–200%. Check the measurements.",ja:"補正倍率が50〜200%の範囲外です。実測値を確認してください。"},
  "invalid-name":{en:"Profile name is required.",ja:"プロファイル名が必要です。"},
  "duplicate-name":{en:"A profile with this name already exists.",ja:"同じ名前のプロファイルがすでにあります。"},
  "duplicate-id":{en:"Profile identity is invalid or already exists.",ja:"プロファイルを一意に作成できませんでした。"},
  "missing-profile":{en:"This profile is no longer available.",ja:"このプロファイルは存在しません。"}
} satisfies TranslationCatalog;
type Text=ReturnType<typeof createTranslator>;
type Window=Pick<typeof vscode.window,"showQuickPick"|"showInputBox"|"showWarningMessage"|"showInformationMessage"|"showErrorMessage"|"showSaveDialog">;

const percentage=(value:number)=>(value*100).toFixed(4);
const dimensions=(profile:PrintCalibrationProfile)=>`X ${percentage(profile.factors.x)}% / Y ${percentage(profile.factors.y)}%`;
const sameProfile=(a:PrintCalibrationProfile|null,b:PrintCalibrationProfile)=>a!==null &&
  JSON.stringify(a)===JSON.stringify(b);
const numberValue=(text:string)=>/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text.trim()) &&
  Number.isFinite(Number(text)) && Number(text)>0 ? Number(text) : undefined;

const editDraft=async(window:Window,t:Text,existing?:PrintCalibrationProfile)=>{
  const name=await window.showInputBox({title:t("title"),prompt:t("name"),value:existing?.name??"",
    validateInput:input=>input.trim()?undefined:t("validName")});
  if(name===undefined)return null;
  const fields=[["targetMm","target"],["measuredXmm","measuredX"],["measuredYmm","measuredY"]] as const;
  const values:Record<string,number>={};
  for(const [key,prompt] of fields){
    const input=await window.showInputBox({title:t("title"),prompt:t(prompt),value:String(existing?.measurements[key]??(key==="targetMm"?180:"")),
      validateInput:value=>numberValue(value)===undefined?t("validNumber"):undefined});
    if(input===undefined)return null;
    const value=numberValue(input);
    if(value===undefined){void window.showErrorMessage(t("validNumber"));return null;}
    values[key]=value;
  }
  const measurements:PrintCalibrationMeasurements={targetMm:values.targetMm!,measuredXmm:values.measuredXmm!,measuredYmm:values.measuredYmm!};
  const factors=calculatePrintCalibration(measurements);
  if(!factors.ok){void window.showErrorMessage(t(factors.error));return null;}
  const confirm=await window.showQuickPick([{label:t("save")}],{title:t("title"),placeHolder:t("confirmFactors",{x:percentage(factors.value.x),y:percentage(factors.value.y)})});
  return confirm?{name,measurements}:null;
};

const manageProfiles=async(window:Window,t:Text,profiles:Profiles)=>{
  const before=profiles.state();
  const actions:{label:string;calibrationAction:"create"|"edit"|"remove"|"setDefault"|"clearDefault"}[]=[
    {label:t("create"),calibrationAction:"create"}
  ];
  if(before.profiles.length)actions.push({label:t("edit"),calibrationAction:"edit"},{label:t("setDefault"),calibrationAction:"setDefault"},{label:t("remove"),calibrationAction:"remove"});
  if(before.defaultProfileId!==null)actions.push({label:t("clearDefault"),calibrationAction:"clearDefault"});
  const action=await window.showQuickPick(actions,{title:t("manage")});
  if(!action)return;
  const report=(result:{ok:true}|{ok:false;error:PrintCalibrationError})=>{
    if(!result.ok)void window.showErrorMessage(t(result.error));
  };
  if(action.calibrationAction==="create"){
    const draft=await editDraft(window,t);
    if(draft)report(await profiles.create(draft));
    return;
  }
  if(action.calibrationAction==="clearDefault"){report(await profiles.setDefault(null));return;}
  const state=profiles.state();
  const selected=await window.showQuickPick(state.profiles.map(profile=>({label:profile.name,description:dimensions(profile),
    detail:profile.id===state.defaultProfileId?t("currentDefault"):undefined,profile})),{title:t("selectProfile")});
  if(!selected)return;
  if(!sameProfile(profiles.capture(selected.profile.id),selected.profile)){void window.showWarningMessage(t("changed"));return;}
  if(action.calibrationAction==="setDefault"){report(await profiles.setDefault(selected.profile.id));return;}
  if(action.calibrationAction==="edit"){
    const draft=await editDraft(window,t,selected.profile);
    if(draft){
      if(!sameProfile(profiles.capture(selected.profile.id),selected.profile)){void window.showWarningMessage(t("changed"));return;}
      report(await profiles.edit(selected.profile.id,draft));
    }
    return;
  }
  const confirm=await window.showWarningMessage(t("deleteConfirmation",{name:selected.profile.name}),{modal:true},t("delete"));
  if(confirm===t("delete")){
    if(!sameProfile(profiles.capture(selected.profile.id),selected.profile)){void window.showWarningMessage(t("changed"));return;}
    report(await profiles.remove(selected.profile.id));
  }
};

type Choice=vscode.QuickPickItem&({calibrationAction:"standard"|"manage"|"sheet"}|{calibrationAction:"profile";profile:PrintCalibrationProfile});

/** Returns one fixed profile, standard (null), or cancel (undefined).
 * The settings are Host-owned and no physical compensation enters Webview,
 * Source, or its canonical output plan. */
export const choosePrintCalibration=async(options:{
  profiles:Profiles;displayLanguage:string;documentPath:string;
  exportSheet:(path:string)=>Promise<void>;window?:Window;
}):Promise<PrintCalibrationProfile|null|undefined>=>{
  const {profiles,documentPath,exportSheet}=options;
  const window=options.window??vscode.window;
  const t=createTranslator(catalog,resolveLocale(options.displayLanguage));
  for(;;){
    const state=profiles.state();
    const standard:Choice={label:t("standard"),calibrationAction:"standard",detail:state.defaultProfileId===null?t("currentDefault"):undefined};
    const candidates:Choice[]=state.profiles.map(profile=>({
      label:profile.name,description:dimensions(profile),detail:profile.id===state.defaultProfileId?t("currentDefault"):undefined,
      calibrationAction:"profile",profile:capturePrintCalibration(state,profile.id)!
    }));
    const initial=candidates.find(choice=>choice.calibrationAction==="profile"&&choice.profile.id===state.defaultProfileId);
    const sorted:Choice[]=initial?[initial,standard,...candidates.filter(choice=>choice!==initial)]:[standard,...candidates];
    const choice=await window.showQuickPick<Choice>([...sorted,{label:t("manage"),calibrationAction:"manage"},{label:t("sheet"),calibrationAction:"sheet"}],
      {title:t("title"),placeHolder:t("once")});
    if(!choice)return undefined;
    if(choice.calibrationAction==="standard")return null;
    if(choice.calibrationAction==="profile"){
      const current=profiles.capture(choice.profile.id);
      if(sameProfile(current,choice.profile))return current;
      void window.showWarningMessage(t("changed"));continue;
    }
    if(choice.calibrationAction==="manage"){
      await manageProfiles(window,t,profiles);continue;
    }
    const selected=await window.showSaveDialog({defaultUri:vscode.Uri.file(join(dirname(documentPath),"print-calibration-A4.pdf")),
      filters:{"PDF":["pdf"]},saveLabel:t("sheet"),title:t("sheetInstruction")});
    if(!selected)continue;
    if(selected.scheme!=="file"){void window.showErrorMessage(t("localFile"));continue;}
    const path=await resolveOutputExportSavePath({selected,extension:"pdf",displayLanguage:options.displayLanguage,window});
    if(path===null)continue;
    await exportSheet(path);
    void window.showInformationMessage(t("savedSheet",{file:basename(path)}));
  }
};
