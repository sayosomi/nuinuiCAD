import { describe, expect, inject, it } from "vitest";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import { tmpdir } from "node:os";
import { compileFreshCanonicalText } from "@nuinuicad/nui-language/document";
import { evaluateElementsReference } from "../src/geometry/evaluationEngine";
import { buildEvaluationOptions } from "../src/geometry/productionEvaluationContext";
import { RustEvaluationProcess } from "../src/node/rustEvaluationProcess";
import { buildOutputPlan } from "../src/output/outputCore";
import { parsePdf, type PdfOp } from "./pdfArtifactInspector";

const PT=72/25.4;
type Affine=[number,number,number,number,number,number];
const identity:Affine=[1,0,0,1,0,0];
const multiply=(a:Affine,b:Affine):Affine=>[
  a[0]*b[0]+a[2]*b[1],a[1]*b[0]+a[3]*b[1],
  a[0]*b[2]+a[2]*b[3],a[1]*b[2]+a[3]*b[3],
  a[0]*b[4]+a[2]*b[5]+a[4],a[1]*b[4]+a[3]*b[5]+a[5]
];
const point=(m:Affine,x:number,y:number)=>[m[0]*x+m[2]*y+m[4],m[1]*x+m[3]*y+m[5]];

/** Independent reader of the actual PDF graphics state, not the encoder's
 * transformations. Physical clip must stay in the original user space. */
const observe=(ops:PdfOp[])=>{
  let matrix=identity;
  const stack:Affine[]=[];
  const paths:{op:string;points:number[][]}[]=[];
  const text:Affine[]=[];
  const clips:number[][][]=[];
  for(const op of ops){
    const args=op.args.map(Number);
    if(op.op==="q")stack.push(matrix);
    else if(op.op==="Q"){expect(stack.length).toBeGreaterThan(0);matrix=stack.pop()!;}
    else if(op.op==="cm")matrix=multiply(matrix,args as Affine);
    else if(op.op==="m"||op.op==="l"||op.op==="c"){
      const points=[];
      for(let i=0;i<args.length;i+=2)points.push(point(matrix,args[i]!,args[i+1]!));
      paths.push({op:op.op,points});
    }else if(op.op==="Tm")text.push(multiply(matrix,args as Affine));
    else if(op.op==="re")clips.push([point(matrix,args[0]!,args[1]!),point(matrix,args[0]!+args[2]!,args[1]!+args[3]!)]);
  }
  expect(stack).toHaveLength(0);
  return {paths,text,clips};
};
const plans=()=>{
  const source=[
    "nui 1","style Fill {","  fill: #abcdef,","  fillOpacity: 0.5,","}",
    "namespace G {","  line Extent = segment(start: (0,0), end: (350,500))",
    "  curve B = bezier(start: (20,20), end: (320,490), startAngle: 15, startLength: 10, endAngle: 90, endLength: 10)",
    "  arc A = arc(center: (150,240), radius: 12, start: 30, end: 150)",
    "  line Shape[Fill] = polyline(points: [(20,20),(30,20),(30,30),(20,30)], closed: true)",
    '  text Label = label(text: "Print", anchor: (25,50), size: 3)',"}",
    "group GSet = G::*","layout L {","  place GSet(at: (0,0))","}",
    "print P(layout: L, layers: [default], paper: a4, overlap: 10)",
    "svg S(layout: L, layers: [default], margin: 2)"
  ].join("\n");
  const compiled=compileFreshCanonicalText(source);
  if(compiled.status!=="valid")throw Error(JSON.stringify(compiled.diagnostics));
  const doc=compiled.doc;
  const evaluation=evaluateElementsReference(doc.document.elements,buildEvaluationOptions({compiledDocument:doc,evaluationLimitIndex:doc.document.evaluationLimitIndex}));
  expect(evaluation.errors).toEqual([]);
  return {
    print:buildOutputPlan({compiledDocument:doc,output:doc.document.printOutputs[0]!,evaluation}),
    svg:buildOutputPlan({compiledDocument:doc,output:doc.document.svgOutputs[0]!,evaluation})
  };
};

describe("#1786 actual PDF calibration encoder",()=>{
  it("uses page-local X/Y once for every drawing and guide without changing physical clip, plan, or standard PDF",async()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing immutable Rust stdio binary");
    const rust=new RustEvaluationProcess(binary), dir=mkdtempSync(join(tmpdir(),"nui-1786-pdf-"));
    const exportBytes=async(name:string,payload:unknown,calibration?:{x:number;y:number})=>{
      const path=join(dir,name);
      expect(await rust.exportOutput({path,payload,...(calibration?{pdfCalibration:calibration}:{})})).toEqual({exported:true});
      return readFileSync(path);
    };
    try{
      const {print,svg}=plans();
      const untouched=JSON.stringify(print.rustPayload);
      const standard=await exportBytes("standard.pdf",print.rustPayload);
      const sx=180/179.2,sy=180/180.2;
      const corrected=await exportBytes("corrected.pdf",print.rustPayload,{x:sx,y:sy});
      const a=parsePdf(standard),b=parsePdf(corrected);
      expect(a.pages).toHaveLength(4);expect(b.pages).toHaveLength(4);
      expect(JSON.stringify(print.rustPayload)).toBe(untouched);
      for(const [i,page] of a.pages.entries()){
        const calibrated=b.pages[i]!;
        expect(calibrated.box).toEqual(page.box);
        expect(page.box).toEqual([0,0,595.276,841.89]);
        const matrices=calibrated.ops.map((op,index)=>({op,index})).filter(({op})=>op.op==="cm"&&op.args[0]===sx&&op.args[3]===sy);
        expect(matrices).toHaveLength(2);
        const [drawing,guide]=matrices.map(m=>m.index);
        expect(calibrated.ops[drawing!-1]?.op).toBe("n"); // existing physical clip established first
        expect(calibrated.ops[guide!-1]?.op).toBe("q"); // guides after drawable state restore
        expect(calibrated.ops.at(-1)?.op).toBe("Q");
        const stripped=calibrated.ops.filter((_,index)=>![drawing,guide,guide!-1,calibrated.ops.length-1].includes(index));
        expect(stripped).toEqual(page.ops);
        const before=observe(page.ops),after=observe(calibrated.ops);
        expect(after.clips).toEqual(before.clips);
        expect(after.paths).toHaveLength(before.paths.length);
        expect(before.paths.some(path=>path.op==="c")).toBe(true);
        expect(before.text.length).toBeGreaterThan(0);
        before.paths.forEach((path,index)=>{
          expect(after.paths[index]!.op).toBe(path.op);
          path.points.forEach(([x,y],j)=>{
            expect(after.paths[index]!.points[j]![0]).toBeCloseTo(x!*sx,7);
            expect(after.paths[index]!.points[j]![1]).toBeCloseTo(y!*sy,7);
          });
        });
        before.text.forEach((m,index)=>{
          const expected=multiply([sx,0,0,sy,0,0],m);
          expected.forEach((value,j)=>expect(after.text[index]![j]).toBeCloseTo(value,7));
        });
        // Physical clipping, not page growth, handles a corrected extent that
        // exceeds the sheet. Inverse correction retains the canonical origins.
        expect(after.paths.some(path=>path.points.some(([x,y])=>x!<0||y!<0||x!>page.box[2]!||y!>page.box[3]!))).toBe(true);
      }
      // Read the guide endpoints back from the compensated streams, inverse
      // transform them, then restore the canonical page origin. Adjacent
      // pages' overlap guides must meet on both axes.
      if(print.rustPayload.kind!=="print")throw Error("Missing canonical print payload");
      const pageIndex=(column:number,row:number)=>print.rustPayload.kind==="print"
        ? print.rustPayload.pages.findIndex(p=>p.column===column&&p.row===row) : -1;
      const globalGuide=(index:number,axis:"horizontal"|"vertical",edge:"low"|"high")=>{
        const page=print.rustPayload.kind==="print"?print.rustPayload.pages[index]!:null;
        if(!page)throw Error("Missing page");
        const guides=observe(b.pages[index]!.ops).paths.slice(-8);
        const guideIndex=page.guides.findIndex(g=>g.axis===axis&&
          (edge==="low"?g.positionMm===10:g.positionMm>10));
        expect(guideIndex).toBeGreaterThanOrEqual(0);
        const xy=guides[guideIndex*2]!.points[0]!;
        return axis==="vertical"?xy[0]!/sx/PT+page.origin.x:xy[1]!/sy/PT+page.origin.y;
      };
      for(const row of [0,1])expect(globalGuide(pageIndex(0,row),"vertical","high")).toBeCloseTo(globalGuide(pageIndex(1,row),"vertical","low"),3);
      for(const col of [0,1])expect(globalGuide(pageIndex(col,0),"horizontal","high")).toBeCloseTo(globalGuide(pageIndex(col,1),"horizontal","low"),3);
      expect(await exportBytes("again.pdf",print.rustPayload)).toEqual(standard);
      const svgBefore=await exportBytes("standard.svg",svg.rustPayload);
      const prohibited=join(dir,"must-not.svg");
      await expect(rust.exportOutput({path:prohibited,payload:svg.rustPayload,pdfCalibration:{x:sx,y:sy}})).rejects.toThrow(/PDF only/);
      expect(existsSync(prohibited)).toBe(false);
      expect(await exportBytes("again.svg",svg.rustPayload)).toEqual(svgBefore);
      const invalid=join(dir,"invalid.pdf");
      await expect(rust.exportOutput({path:invalid,payload:print.rustPayload,pdfCalibration:{x:0,y:sy}})).rejects.toThrow(/50%/);
      expect(existsSync(invalid)).toBe(false);
    }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
  });

  it("uses the native licensed local label font for measurement instructions when available",async()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing immutable Rust stdio binary");
    const rust=new RustEvaluationProcess(binary,{localLabelPresentation:true}),dir=mkdtempSync(join(tmpdir(),"nui-1786-sheet-native-"));
    const path=join(dir,"sheet.pdf");
    try{
      try{
        expect(await rust.exportOutput({path,payload:{kind:"printCalibrationSheet"}})).toEqual({exported:true});
      }catch(error){
        expect(String(error)).toContain("No installed, licensed Japanese fixed-cell label font is available");
        expect(existsSync(path)).toBe(false);
        return;
      }
      const pdf=parsePdf(readFileSync(path));
      expect(pdf.pages).toHaveLength(1);
      expect([...pdf.objects.values()].some(object=>object.includes("/FontFile2")||object.includes("/FontFile3"))).toBe(true);
      expect(pdf.pages[0]!.ops.filter(op=>op.op==="BT")).toHaveLength(4);
      expect(pdf.pages[0]!.ops.filter(op=>op.op==="ET")).toHaveLength(4);
      expect(pdf.pages[0]!.ops.filter(op=>op.op==="Tj").length).toBeGreaterThanOrEqual(4);
    }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
  });

  it("generates a fresh uncorrected A4 180 mm measurement square and four readable instructions",async()=>{
    const binary=inject("rustStdioParityBinaryPath" as never) as unknown;
    if(typeof binary!=="string"||!isAbsolute(binary))throw Error("Missing immutable Rust stdio binary");
    const rust=new RustEvaluationProcess(binary),dir=mkdtempSync(join(tmpdir(),"nui-1786-sheet-"));
    try{
      const path=join(dir,"sheet.pdf"),payload={kind:"printCalibrationSheet"};
      expect(await rust.exportOutput({path,payload})).toEqual({exported:true});
      const pdf=parsePdf(readFileSync(path));
      expect(pdf.pages).toHaveLength(1);
      expect(pdf.pages[0]!.box).toEqual([0,0,595.276,841.89]);
      const observed=observe(pdf.pages[0]!.ops);
      const lines=observed.paths.filter(path=>["m","l"].includes(path.op));
      expect(lines).toHaveLength(8);
      for(let i=0;i<8;i+=2){
        const [a]=lines[i]!.points,[b]=lines[i+1]!.points;
        expect(Math.hypot(b![0]!-a![0]!,b![1]!-a![1]!)/PT).toBeCloseTo(180,3);
        expect(i%4===0?a![1]:a![0]).toBe(i%4===0?b![1]:b![0]);
      }
      expect(pdf.pages[0]!.ops.filter(op=>op.op==="TJ")).toHaveLength(4);
      const forbidden=join(dir,"compensated-sheet.pdf");
      await expect(rust.exportOutput({path:forbidden,payload,pdfCalibration:{x:1.01,y:0.99}})).rejects.toThrow(/must not be compensated/);
      expect(existsSync(forbidden)).toBe(false);
    }finally{rust.dispose();rmSync(dir,{recursive:true,force:true});}
  });
});
