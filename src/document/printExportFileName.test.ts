import { describe, expect, it } from "vitest";
import {
  defaultOutputExportFileName,
  defaultOutputExportPath,
  ensureOutputExportExtension
} from "@nuinuicad/nui-language/document";

describe("output export file names", () => {
  it("uses the document and selected output names", () => {
    expect(defaultOutputExportFileName({
      outputName: "家庭用A4",
      documentPath: "/tmp/bodice.nui",
      extension: "pdf"
    })).toBe("bodice_家庭用A4.pdf");
  });

  it("uses the document directory and sanitizes output names", () => {
    expect(defaultOutputExportPath({
      outputName: "front/back:1",
      documentPath: "/tmp/basic bodice.nui",
      extension: "svg"
    })).toBe("/tmp/basic bodice_front_back_1.svg");
  });

  it("#1786 identifies a corrected PDF with one sanitized profile component, without changing standard or SVG names",()=>{
    const input={outputName:"A4",documentPath:"/tmp/normal_print.nui",extension:"pdf" as const};
    expect(defaultOutputExportPath(input)).toBe("/tmp/normal_print_A4.pdf");
    expect(defaultOutputExportPath({...input,calibrationProfileName:"Brother 自宅"})).toBe("/tmp/normal_print_A4__補正-Brother 自宅.pdf");
    expect(defaultOutputExportPath({...input,calibrationProfileName:"../folder:ABC"})).toBe("/tmp/normal_print_A4__補正-.._folder_ABC.pdf");
    expect(defaultOutputExportPath({...input,calibrationProfileName:"/\\:*"})).toBe("/tmp/normal_print_A4__補正-プロファイル.pdf");
    expect(defaultOutputExportPath({...input,extension:"svg",calibrationProfileName:"Brother"})).toBe("/tmp/normal_print_A4.svg");
    expect(defaultOutputExportPath({...input,calibrationProfileName:"プリンター".repeat(100)})).toBe("/tmp/normal_print_A4__補正-プロファイル.pdf");
    const longBase={outputName:"A4",documentPath:`/tmp/${"a".repeat(230)}.nui`,extension:"pdf" as const};
    expect(defaultOutputExportFileName(longBase)).toBe(`${"a".repeat(230)}_A4.pdf`);
    for(const name of ["プリンター".repeat(100),"////"]){
      const candidate=defaultOutputExportFileName({...longBase,calibrationProfileName:name});
      expect(new TextEncoder().encode(candidate).length).toBeLessThanOrEqual(255);
      expect(candidate).toMatch(/^a+__補正-プロファイル\.pdf$/);
    }
    const unicode=defaultOutputExportFileName({...longBase,documentPath:`/tmp/${"🪡".repeat(70)}.nui`,calibrationProfileName:"Printer"});
    expect(new TextEncoder().encode(unicode).length).toBeLessThanOrEqual(255);
    expect(unicode).toMatch(/^(🪡)+__補正-プロファイル\.pdf$/u);
  });
  it("uses stable fallbacks and appends only a missing extension", () => {
    expect(defaultOutputExportFileName({ outputName: " ", documentPath: null, extension: "svg" }))
      .toBe("pattern_output.svg");
    expect(ensureOutputExportExtension("/tmp/pattern", "pdf")).toBe("/tmp/pattern.pdf");
    expect(ensureOutputExportExtension("/tmp/PATTERN.PDF", "pdf")).toBe("/tmp/PATTERN.PDF");
  });
});
