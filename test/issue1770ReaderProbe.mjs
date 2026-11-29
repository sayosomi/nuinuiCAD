import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const artifacts = resolve(process.argv[2] ?? "");
const mode = process.argv[3] ?? "candidate";
if (!artifacts || mode !== "candidate") {
  throw new Error("Usage: node test/issue1770ReaderProbe.mjs <candidate-artifact-directory> candidate");
}

const python = process.env.ISSUE1770_PYTHON ?? "/tmp/nuinui-1770-reader.fNY7ug/bin/python3";
const chrome = process.env.ISSUE1770_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const observation = JSON.parse(readFileSync(join(artifacts, "candidate-observation.json"), "utf8"));
const probes = [
  ...observation.placements.map((placement) => ({ ...placement, kind: "placement" })),
  { ...observation.richWhitespace, name: "whitespace", kind: "whitespace" },
  { ...observation.combining, name: "combining", kind: "combining" },
  { ...observation.lineEndings, name: "line-endings", kind: "line-endings" }
];

const distance = (actual, expected) => Math.hypot(actual.x - expected.x, actual.y - expected.y);
const verifyPositions = (label, actual, expectedText, expectedPositions, checkedIndexes = expectedPositions.map((_, index) => index)) => {
  const actualText = actual.map((item) => item.character).join("");
  if (actualText !== expectedText || actual.length !== [...expectedText].length) {
    throw new Error(`${label} text coverage/order mismatch: ${JSON.stringify({ actualText, expectedText, actualCount: actual.length })}`);
  }
  const errors = checkedIndexes.map((actualIndex, index) => distance(actual[actualIndex], expectedPositions[index]));
  if (errors.some((error) => error > 0.01)) {
    throw new Error(`${label} character origins exceed 0.01mm: ${JSON.stringify({ actual, expectedPositions, errors })}`);
  }
  return Math.max(...errors, 0);
};

const pdfSource = String.raw`
import fitz, json, os, sys
import math, re
root = sys.argv[1]
probes = json.load(open(os.path.join(root, "candidate-observation.json"), encoding="utf8"))
items = probes["placements"] + [probes["richWhitespace"], probes["combining"], probes["lineEndings"]]
result = {"version": fitz.VersionBind, "reader": "PyMuPDF rawdict character origin", "artifacts": {}}
for item in items:
    doc = fitz.open(os.path.join(root, item["pdfFile"]))
    if len(doc) != 1:
        raise RuntimeError(f'{item["name"]}: expected one PDF page, observed {len(doc)}')
    page = doc[0]
    chars = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            for span in line.get("spans", []):
                for char in span.get("chars", []):
                    chars.append({"character": char["c"], "originPt": char["origin"]})
    content = b"\n".join(doc.xref_stream(xref) for xref in page.get_contents()).decode("latin1")
    operator_pattern = re.compile(r"/F1\s+([-+0-9.]+)\s+Tf\s+([-+0-9.]+)\s+([-+0-9.]+)\s+([-+0-9.]+)\s+([-+0-9.]+)\s+([-+0-9.]+)\s+([-+0-9.]+)\s+Tm")
    operators = [tuple(float(value) for value in match.groups()) for match in operator_pattern.finditer(content)]
    if len(operators) != len(item["expectedLines"]):
        raise RuntimeError(f'{item["name"]}: expected one PDF Tm per authored line including empty lines, observed {len(operators)}')
    theta = math.radians(item["angle"])
    sign = -1.0 if item["mirror"] else 1.0
    expected_matrix = [math.cos(theta) * sign, math.sin(theta) * sign, -math.sin(theta), math.cos(theta)]
    expected_font_pt = item["fontSizeMm"] * (72 / 25.4)
    text_operators = []
    for line, operator in zip(item["expectedLines"], operators):
        font_pt, a, b, c, d, e, f = operator
        matrix_error = max(abs(actual - expected) for actual, expected in zip([a, b, c, d], expected_matrix))
        if abs(font_pt - expected_font_pt) > 0.001 or matrix_error > 0.001:
            raise RuntimeError(f'{item["name"]}: PDF Tf/Tm matrix exceeds fixed serialization tolerance: {operator}')
        expected_e_pt = (line["baseline"]["x"] - item["pageOrigin"]["x"]) * (72 / 25.4)
        expected_f_pt = (line["baseline"]["y"] - item["pageOrigin"]["y"]) * (72 / 25.4)
        if abs(e - expected_e_pt) > 0.001 or abs(f - expected_f_pt) > 0.001:
            raise RuntimeError(f'{item["name"]}: PDF serialized line baseline exceeds 0.001pt: {operator}')
        text_operators.append({
            "fontPt": font_pt,
            "matrix": [a, b, c, d],
            "baselineWorldMm": {"x": item["pageOrigin"]["x"] + e / (72 / 25.4), "y": item["pageOrigin"]["y"] + f / (72 / 25.4)}
        })
    page_height_mm = page.rect.height / (72 / 25.4)
    world = [{
        "character": char["character"],
        "x": item["pageOrigin"]["x"] + char["originPt"][0] / (72 / 25.4),
        "y": item["pageOrigin"]["y"] + page_height_mm - char["originPt"][1] / (72 / 25.4)
    } for char in chars]
    expected_lines = []
    for line, source_line in zip(item["expectedLines"], item["text"].replace("\r\n", "\n").replace("\r", "\n").split("\n")):
        expected_lines.append({"characters": list(source_line), "characterStarts": line["characterStarts"]})
    expected_count = sum(len(line["characterStarts"]) for line in expected_lines)
    if len(world) != expected_count:
        raise RuntimeError(f'{item["name"]}: PDF reader returned {len(world)} characters; expected {expected_count}')
    result["artifacts"][item["name"]] = {
        "pages": len(doc),
        "fontNames": sorted({span[3] for span in page.get_fonts(full=True)}),
        "characters": world,
        "textOperators": text_operators
    }
print(json.dumps(result, ensure_ascii=False))
`;
const pdf = JSON.parse(execFileSync(python, ["-c", pdfSource, artifacts], { encoding: "utf8" }));

const browser = await chromium.launch({ headless: true, executablePath: chrome });
try {
  const browserVersion = browser.version();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
  const calibrationSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400px" height="400px" viewBox="0 0 100 100"><text id="t" font-family="sans-serif" font-size="4" dominant-baseline="alphabetic"><tspan x="10" y="20" textLength="2.48" lengthAdjust="spacingAndGlyphs">A</tspan><tspan x="12.48" y="20" textLength="2.48" lengthAdjust="spacingAndGlyphs">B</tspan><tspan x="14.96" y="20" textLength="4" lengthAdjust="spacingAndGlyphs">日</tspan><tspan x="18.96" y="20" textLength="4" lengthAdjust="spacingAndGlyphs">本</tspan></text></svg>`;
  await page.setContent(calibrationSvg);
  const calibration = await page.evaluate(() => {
    const text = document.querySelector("#t");
    return Array.from({ length: text.getNumberOfChars() }, (_, index) => {
      const point = text.getStartPositionOfChar(index);
      return { x: point.x, y: point.y };
    });
  });
  const calibrationExpected = [10, 12.48, 14.96, 18.96];
  const calibrationErrors = calibration.map((point, index) => Math.abs(point.x - calibrationExpected[index]));
  if (calibrationErrors.some((error) => error > 0.01) || calibration.some((point) => Math.abs(point.y - 20) > 0.01)) {
    throw new Error(`Chrome ${browserVersion} SVG position API calibration failed: ${JSON.stringify({ calibration, calibrationErrors })}`);
  }

  const svgResults = {};
  for (const item of probes) {
    await page.goto(pathToFileURL(join(artifacts, item.svgFile)).href);
    const svg = await page.evaluate(() => {
      const root = document.querySelector("svg");
      const text = root.querySelector("text");
      const rootInverse = root.getScreenCTM().inverse();
      const textMatrix = text.getScreenCTM();
      const rootPoint = (point) => {
        const screen = new DOMPoint(point.x, point.y).matrixTransform(textMatrix);
        return new DOMPoint(screen.x, screen.y).matrixTransform(rootInverse);
      };
      const content = Array.from({ length: text.getNumberOfChars() }, (_, index) => {
        const point = rootPoint(text.getStartPositionOfChar(index));
        return { character: [...text.textContent][index] ?? "", x: point.x, y: point.y };
      });
      const runs = [...text.querySelectorAll(":scope > tspan")].map((run) => ({
        text: run.textContent ?? "",
        x: Number(run.getAttribute("x")),
        y: Number(run.getAttribute("y")),
        textLength: run.getAttribute("textLength") === null ? null : Number(run.getAttribute("textLength"))
      }));
      const baselines = [...new Set(runs.map((run) => run.y))].map((y) => rootPoint({ x: 0, y }));
      const box = text.getBBox();
      const corners = [
        { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
        { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }
      ].map(rootPoint);
      const viewBox = root.viewBox.baseVal;
      return {
        viewBox: { x: viewBox.x, y: viewBox.y, width: viewBox.width, height: viewBox.height },
        textContent: text.textContent,
        xmlSpace: text.getAttribute("xml:space"),
        fontFamily: text.getAttribute("font-family"),
        content,
        runs,
        baselines: baselines.map((point) => ({ x: point.x, y: point.y })),
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        boxCornersInRoot: corners.map((point) => ({ x: point.x, y: point.y }))
      };
    });
    const lines = item.text.replace(/\r\n?/g, "\n").split("\n");
    const expectedLines = item.expectedLines.map((line, index) => ({
      ...line,
      characters: [...lines[index]]
    }));
    const svgWorld = svg.content.map(({ character, x, y }) => ({
      character,
      x: item.svgLayout.contentOrigin.x + x,
      y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - y
    }));
    const svgBaselinesWorld = svg.baselines.map(({ x, y }) => ({
      x: item.svgLayout.contentOrigin.x + x,
      y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - y
    }));
    const expectedText = lines.join("");
    if (svg.textContent !== lines.join("")) {
      throw new Error(`${item.name}: SVG whitespace/text changed: ${JSON.stringify({ actual: svg.textContent, expected: lines.join("") })}`);
    }
    if (svg.xmlSpace !== "preserve") throw new Error(`${item.name}: SVG does not preserve whitespace`);
    if (svg.content.length !== [...expectedText].length) throw new Error(`${item.name}: SVG browser reader character count changed`);
    const runLines = [];
    for (const run of svg.runs) {
      const previous = runLines.at(-1);
      if (!previous || previous.y !== run.y) runLines.push({ y: run.y, runs: [run.text] });
      else previous.runs.push(run.text);
    }
    if (runLines.length !== lines.length || runLines.some((line, index) => line.runs.join("") !== lines[index])) {
      throw new Error(`${item.name}: SVG line/run preservation mismatch: ${JSON.stringify({ runLines, lines })}`);
    }
    const checkedIndexes = [];
    const browserExpectedPositions = [];
    let globalCharacterIndex = 0;
    for (const [lineIndex, line] of lines.entries()) {
      let codepointOffset = 0;
      for (const grapheme of new Intl.Segmenter("und", { granularity: "grapheme" }).segment(line)) {
        checkedIndexes.push(globalCharacterIndex + codepointOffset);
        browserExpectedPositions.push(expectedLines[lineIndex].characterStarts[codepointOffset]);
        codepointOffset += [...grapheme.segment].length;
      }
      globalCharacterIndex += [...line].length;
    }
    const svgMaxErrorMm = verifyPositions(`${item.name} Chrome SVG`, svgWorld, expectedText, browserExpectedPositions, checkedIndexes);
    const pdfArtifact = pdf.artifacts[item.name];
    const pdfExpectedPositions = expectedLines.flatMap((line) => line.characterStarts);
    const pdfMaxErrorMm = verifyPositions(`${item.name} PyMuPDF`, pdfArtifact.characters, expectedText, pdfExpectedPositions);
    const baselineErrors = svgBaselinesWorld.map((baseline, index) => distance(baseline, expectedLines[index].baseline));
    if (baselineErrors.some((error) => error > 0.01)) {
      throw new Error(`${item.name} Chrome SVG line baselines exceed 0.01mm: ${JSON.stringify({ svgBaselinesWorld, expected: expectedLines.map((line) => line.baseline), baselineErrors })}`);
    }
    if (svg.box.width <= 0 || svg.box.height <= 0 || svg.boxCornersInRoot.some((point) =>
      point.x < -0.01 || point.y < -0.01 || point.x > svg.viewBox.width + 0.01 || point.y > svg.viewBox.height + 0.01
    )) {
      throw new Error(`${item.name}: browser-rendered SVG text is empty or clipped by its viewBox: ${JSON.stringify(svg)}`);
    }
    svgResults[item.name] = {
      svgMaxErrorMm,
      pdfMaxErrorMm,
      baselineMaxErrorMm: Math.max(...baselineErrors, 0),
      textContent: svg.textContent,
      lines: runLines.map((line) => ({ y: line.y, text: line.runs.join("") })),
      characterOriginsMm: svgWorld,
      pdfCharacterOriginsMm: pdfArtifact.characters,
      pdfTextOperators: pdfArtifact.textOperators,
      svgFontFamily: svg.fontFamily,
      pdfFontNames: pdfArtifact.fontNames
    };
  }
  console.log(JSON.stringify({
    mode,
    chrome: browserVersion,
    svgReader: "Chrome SVGTextContentElement.getStartPositionOfChar with screen CTM mapped to SVG mm",
    svgCalibrationExpectedMm: calibrationExpected,
    svgCalibrationActualMm: calibration.map((point) => point.x),
    svgCalibrationMaxErrorMm: Math.max(...calibrationErrors),
    pdfReader: `PyMuPDF ${pdf.version} rawdict char.origin`,
    pdfFontCondition: "existing HeiseiKakuGo-W5 UniJIS-UCS2-H output; no font or CMap changes",
    cases: svgResults
  }, null, 2));
} finally {
  await browser.close();
}
