import { execFileSync } from "node:child_process";
import { accessSync, constants, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const artifacts = resolve(process.argv[2] ?? "");
const mode = process.argv[3] ?? "candidate";
if (mode === "natural-base" || mode === "natural-candidate") {
  const executablePath = process.env.ISSUE1770_CHROME;
  if (!executablePath) throw new Error("Set ISSUE1770_CHROME for the natural text probe");
  const observation = JSON.parse(readFileSync(join(artifacts, "natural-observation.json"), "utf8"));
  const browser = await chromium.launch({ headless: true, executablePath });
  const results = [];
  try {
    const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
    const samples = observation.flatMap(item => [
      [item, "svg", item.svgFile], [item, "canvas", item.canvasFile]
    ]);
    if (mode === "natural-candidate") {
      for (const layer of ["geometry", "place-highlight"]) {
        samples.push([{ name: "preview", lines: [["ordinary  side", "日本語 "]], size: 4 },
          layer, `natural-preview-${layer}.svg`]);
      }
    }
    for (const [item, surface, file] of samples) {
      // Historic Base captures had just the case name and author anchors.
      const oblique = item.name.startsWith("transformed");
      const size = item.size ?? (oblique ? 10 : 5);
      const angle = item.angle ?? (oblique ? 30 : 0);
      const mirror = item.mirror ?? oblique;
      for (const pixelsPerMm of [4, 20, 40]) {
        await page.goto(pathToFileURL(join(artifacts, file)).href);
        await page.evaluate(() => document.fonts.ready);
        const measured = await page.evaluate(({ pixelsPerMm, expectedLines }) => {
          const root = document.documentElement;
          const physicalSize = [root.getAttribute("width"), root.getAttribute("height")];
          const linePath = root.querySelector("path")?.getAttribute("d");
          const box = root.viewBox.baseVal;
          root.setAttribute("width", String(box.width * pixelsPerMm));
          root.setAttribute("height", String(box.height * pixelsPerMm));
          const scale = root.getScreenCTM().a;
          let maxOrigin = 0;
          let maxExtent = 0;
          let outside = 0;
          let fixed = 0;
          const rows = [...root.querySelectorAll("text")];
          if (rows.length !== expectedLines.length) throw new Error("Label count changed");
          const textByLine = [];
          const linePositions = [];
          const placements = [];
          for (const [labelIndex, actual] of rows.entries()) {
            const expected = expectedLines[labelIndex];
            const spans = [...actual.querySelectorAll(":scope > tspan")];
            const distinctY = [...new Set(spans.map(span => span.getAttribute("y")))];
            textByLine.push(distinctY.map(y => spans
              .filter(span => span.getAttribute("y") === y).map(span => span.textContent).join("")));
            fixed += actual.querySelectorAll("[textLength], [lengthAdjust]").length;
            const natural = document.createElementNS("http://www.w3.org/2000/svg", "text");
            const actualStyle = getComputedStyle(actual);
            natural.setAttribute("font-family", actualStyle.fontFamily);
            natural.setAttribute("font-size", actual.getAttribute("font-size"));
            natural.setAttributeNS("http://www.w3.org/XML/1998/namespace", "xml:space", "preserve");
            if (actual.hasAttribute("transform")) natural.setAttribute("transform", actual.getAttribute("transform"));
            const firstX = y => spans.find(span => span.getAttribute("y") === y)?.getAttribute("x");
            linePositions.push(distinctY.map(y => ({ x: Number(firstX(y)), y: Number(y) })));
            placements.push({ size: Number(actual.getAttribute("font-size")), transform: actual.getAttribute("transform") });
            for (const [index, line] of expected.entries()) {
              const row = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
              row.setAttribute("x", firstX(distinctY[index]));
              row.setAttribute("y", distinctY[index]);
              row.textContent = line;
              natural.append(row);
            }
            actual.after(natural);
            const count = actual.getNumberOfChars();
            if (count === 0 || count !== natural.getNumberOfChars()) throw new Error("Glyph count changed");
            const matrix = root.getScreenCTM().inverse().multiply(actual.getScreenCTM());
            let hasInk = false;
            for (let i = 0; i < count; i++) {
              const a = actual.getStartPositionOfChar(i);
              const b = natural.getStartPositionOfChar(i);
              maxOrigin = Math.max(maxOrigin, Math.hypot(a.x - b.x, a.y - b.y));
              const ea = actual.getExtentOfChar(i);
              const eb = natural.getExtentOfChar(i);
              hasInk ||= ea.width > 0 && ea.height > 0;
              maxExtent = Math.max(maxExtent, Math.abs(ea.x - eb.x), Math.abs(ea.y - eb.y),
                Math.abs(ea.width - eb.width), Math.abs(ea.height - eb.height));
              for (const [x, y] of [[ea.x, ea.y], [ea.x + ea.width, ea.y], [ea.x, ea.y + ea.height], [ea.x + ea.width, ea.y + ea.height]]) {
                const world = new DOMPoint(x, y).matrixTransform(matrix);
                if (world.x < -0.01 || world.x > box.width + 0.01 || world.y < -0.01 || world.y > box.height + 0.01) outside++;
              }
            }
            if (!hasInk) throw new Error("Label has no measured extent");
            natural.remove();
          }
          return { scale, fixed, maxOrigin, maxExtent, outside, textByLine, linePositions, placements, physicalSize, linePath, viewBox: [box.x, box.y, box.width, box.height] };
        }, { pixelsPerMm, expectedLines: item.lines });
        if (Math.abs(measured.scale - pixelsPerMm) > 0.001) throw new Error("SVG scale calibration failed");
        if (JSON.stringify(measured.textByLine) !== JSON.stringify(item.lines)) throw new Error("Authored line text changed");
        const close = (a, b) => Number.isFinite(a) && Math.abs(a - b) <= 0.001;
        for (const [index, positions] of measured.linePositions.entries()) {
          const placement = measured.placements[index];
          const startY = surface !== "canvas" ? 0 : (index === 0 ? 8 : 122) + size * 0.8;
          if (!close(placement.size, size) || positions.some((pos, row) =>
            !close(pos.x, surface === "canvas" ? 20 : 0) || !close(pos.y, startY + row * size * 1.2)
          )) throw new Error(`${item.name} ${surface}: label size, line start or baseline changed`);
          if (surface === "svg") {
            const transform = placement.transform?.match(/^translate\(([-+\d.]+) ([-+\d.]+)\) rotate\(([-+\d.]+) 0 0\) scale\(([-+\d.]+) 1\)$/);
            if (!transform || !close(Number(transform[3]), -angle) ||
                !close(Number(transform[4]), mirror ? -1 : 1)) {
              throw new Error(`${item.name}: SVG label rotation or mirror changed`);
            }
            if (mode === "natural-candidate") {
              const point = item.anchorPoints[index];
              const { minX, minY, height } = item.expectedSvg;
              if (!close(Number(transform[1]), point.x - minX) ||
                  !close(Number(transform[2]), height - point.y + minY)) {
                throw new Error(`${item.name}: SVG label position changed`);
              }
            }
          }
        }
        if (surface === "svg" && mode === "natural-candidate") {
          const { width, height, line } = item.expectedSvg;
          const dimensions = [0, 0, width, height];
          const path = measured.linePath?.match(/^M ([-+\d.]+) ([-+\d.]+) L ([-+\d.]+) ([-+\d.]+)$/)?.slice(1).map(Number);
          if (!measured.viewBox.every((value, index) => close(value, dimensions[index])) ||
              !measured.physicalSize.every((value, index) =>
                value?.endsWith("mm") && close(Number(value.slice(0, -2)), dimensions[index + 2])) ||
              !path || !path.every((value, index) => close(value, line.flat()[index]))) {
            throw new Error(`${item.name}: physical SVG dimensions/viewBox or reference line differs from the authored-coordinate oracle`);
          }
        }
        results.push({ name: item.name, surface, pixelsPerMm, ...measured });
      }
    }
  } finally {
    await browser.close();
  }
  writeFileSync(join(artifacts, `${mode}.json`), JSON.stringify(results, null, 2) + "\n");
  for (const surface of new Set(results.map(result => result.surface))) {
    const bySurface = results.filter(result => result.surface === surface);
    if (mode === "natural-base" && !bySurface.every(result => result.fixed > 0 && result.maxOrigin > 0.01 && result.maxExtent > 0.02)) {
      throw new Error(`Base did not reproduce altered starts and extents for ${surface}`);
    }
    if (mode === "natural-candidate" && !bySurface.every(result => result.fixed === 0 && result.maxOrigin <= 0.01 && result.maxExtent <= 0.02 && result.outside === 0)) {
      throw new Error(`Candidate differs from native text or clips for ${surface}`);
    }
  }
  process.exit(0);
}
if (!artifacts || mode !== "candidate") {
  throw new Error("Usage: node test/issue1770ReaderProbe.mjs <candidate-artifact-directory> candidate");
}

const python = process.env.ISSUE1770_PYTHON?.trim();
if (!python) throw new Error("Set ISSUE1770_PYTHON to the existing PyMuPDF reader executable");
accessSync(python, constants.X_OK);
const pythonVersion = execFileSync(python, ["-c", "import fitz; print(fitz.VersionBind)"], { encoding: "utf8" }).trim();
if (pythonVersion !== "1.26.7") throw new Error(`Expected PyMuPDF 1.26.7, observed ${pythonVersion}`);
const chrome = process.env.ISSUE1770_CHROME ?? "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const observation = JSON.parse(readFileSync(join(artifacts, "candidate-observation.json"), "utf8"));
if (observation.pdfReaderPython !== python) {
  throw new Error(`Artifact metadata does not record ISSUE1770_PYTHON: ${JSON.stringify(observation.pdfReaderPython)}`);
}
const probes = [
  ...observation.placements.map((placement) => ({ ...placement, kind: "placement" })),
  { ...observation.richWhitespace, name: "whitespace", kind: "whitespace" },
  { ...observation.combining, name: "combining", kind: "combining" },
  { ...observation.decomposedJapanese, name: "decomposed-japanese", kind: "decomposed-japanese" },
  { ...observation.lineEndings, name: "line-endings", kind: "line-endings" }
];
const pdfProbes = probes.filter((item) => item.kind !== "decomposed-japanese");
const pointsPerMm = 72 / 25.4;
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
const normalizedLines = (text) => text.replace(/\r\n?/g, "\n").split("\n");
const codepointAdvance = (character, size) => {
  if (/\p{Mark}/u.test(character)) return 0;
  return (character.codePointAt(0) > 0x2e80 ? 1 : 0.62) * size;
};
const transformPoint = (point, item) => {
  const scale = item.scale ?? 1;
  const mirrorX = item.mirror ? -1 : 1;
  const angle = item.angle * Math.PI / 180;
  const x = point.x * scale * mirrorX;
  const y = point.y * scale;
  return {
    x: 100 + x * Math.cos(angle) - y * Math.sin(angle),
    y: 100 + x * Math.sin(angle) + y * Math.cos(angle)
  };
};
const closeTo = (label, actual, expected, tolerance) => {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > tolerance) {
    throw new Error(`${label} exceeds ${tolerance}: actual=${actual}, expected=${expected}`);
  }
};

const pdfSource = String.raw`
import fitz, json, math, os, re, sys
root = sys.argv[1]
observation = json.load(open(os.path.join(root, "candidate-observation.json"), encoding="utf8"))
items = observation["placements"] + [observation["richWhitespace"], observation["combining"], observation["lineEndings"]]
items = [{**item, "name": item["name"]} for item in items]
legacy = observation["combining"]
items.append({
    **legacy,
    "name": "combining-legacy-baseline-control",
    "pdfFile": legacy["legacyBaselineControlPdfFile"],
    "pageOrigin": legacy["legacyBaselineControlPageOrigin"],
    "expectedLines": [{
        "baseline": legacy["legacyBaselineWorld"],
        "characterStarts": [
            {"x": legacy["legacyBaselineWorld"]["x"] + x, "y": legacy["legacyBaselineWorld"]["y"]}
            for x in [0, 4, 6.48]
        ]
    }]
})
result = {
    "version": fitz.VersionBind,
    "reader": "PyMuPDF rawdict character origins and independent 4x page raster",
    "rasterScale": 4,
    "artifacts": {}
}
if fitz.VersionBind != "1.26.7":
    raise RuntimeError(f"expected PyMuPDF 1.26.7, observed {fitz.VersionBind}")
for item in items:
    doc = fitz.open(os.path.join(root, item["pdfFile"]))
    if len(doc) != 1:
        raise RuntimeError(f'{item["name"]}: expected one PDF page, observed {len(doc)}')
    page = doc[0]
    pdf_lines = item["text"].replace("\r\n", "\n").replace("\r", "\n").split("\n")
    if len(pdf_lines) != len(item["expectedLines"]):
        raise RuntimeError(f'{item["name"]}: expected line oracle does not preserve empty lines')
    chars = []
    extracted_line_groups = []
    for block in page.get_text("rawdict")["blocks"]:
        for line in block.get("lines", []):
            line_chars = []
            for span in line.get("spans", []):
                for char in span.get("chars", []):
                    record = {"character": char["c"], "originPt": char["origin"], "bboxPt": char["bbox"]}
                    chars.append(record)
                    line_chars.append(record)
            if line_chars:
                extracted_line_groups.append(line_chars)
    expected_text_without_newlines = "".join(pdf_lines)
    extracted_text = "".join(char["character"] for char in chars)
    if extracted_text != expected_text_without_newlines:
        raise RuntimeError(f'{item["name"]}: PDF reader text/whitespace/order mismatch: {extracted_text!r} != {expected_text_without_newlines!r}')
    expected_count = sum(len(list(line)) for line in pdf_lines)
    if len(chars) != expected_count:
        raise RuntimeError(f'{item["name"]}: PDF reader returned {len(chars)} characters; expected {expected_count}')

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
            raise RuntimeError(f'{item["name"]}: PDF Tf/Tm matrix exceeds fixed 0.001 tolerance: {operator}')
        expected_e_pt = (line["baseline"]["x"] - item["pageOrigin"]["x"]) * (72 / 25.4)
        expected_f_pt = (line["baseline"]["y"] - item["pageOrigin"]["y"]) * (72 / 25.4)
        if abs(e - expected_e_pt) > 0.001 or abs(f - expected_f_pt) > 0.001:
            raise RuntimeError(f'{item["name"]}: PDF serialized line baseline exceeds 0.001pt: {operator}')
        text_operators.append({
            "fontPt": font_pt,
            "matrix": [a, b, c, d],
            "baselineWorldMm": {"x": item["pageOrigin"]["x"] + e / (72 / 25.4), "y": item["pageOrigin"]["y"] + f / (72 / 25.4)}
        })

    fonts = page.get_fonts(full=True)
    matching_fonts = [font for font in fonts if font[3] == "HeiseiKakuGo-W5" and font[5] == "UniJIS-UCS2-H"]
    if not matching_fonts or any(font[1] != "n/a" or font[2] != "Type0" for font in matching_fonts):
        raise RuntimeError(f'{item["name"]}: expected the existing non-embedded Type0 HeiseiKakuGo-W5 / UniJIS-UCS2-H resource: {fonts}')
    extracted_fonts = [{
        "name": doc.extract_font(font[0])[0],
        "extension": doc.extract_font(font[0])[1],
        "type": doc.extract_font(font[0])[2],
        "embeddedProgramBytes": len(doc.extract_font(font[0])[3]),
        "encoding": font[5]
    } for font in matching_fonts]
    if any(font["embeddedProgramBytes"] != 0 for font in extracted_fonts):
        raise RuntimeError(f'{item["name"]}: expected an empty font program for the existing non-embedded PDF font')

    raster_scale = 4
    pix = page.get_pixmap(matrix=fitz.Matrix(raster_scale, raster_scale), alpha=False)
    raster_file = f'reader-pdf-{item["name"]}.png'
    pix.save(os.path.join(root, raster_file))
    samples = pix.samples
    page_rect = page.rect
    text_records = []
    world_chars = []
    for line_index, source_line in enumerate(pdf_lines):
        expected_line = item["expectedLines"][line_index]
        actual_line = list(source_line)
        for _ in actual_line:
            char = chars[len(world_chars)]
            origin = char["originPt"]
            bbox = char["bboxPt"]
            if bbox[0] < -0.001 or bbox[1] < -0.001 or bbox[2] > page_rect.width + 0.001 or bbox[3] > page_rect.height + 0.001:
                raise RuntimeError(f'{item["name"]}: PDF text character bbox is clipped by page: {char}')
            x0 = max(0, int(math.floor(bbox[0] * raster_scale)))
            y0 = max(0, int(math.floor(bbox[1] * raster_scale)))
            x1 = min(pix.width, int(math.ceil(bbox[2] * raster_scale)))
            y1 = min(pix.height, int(math.ceil(bbox[3] * raster_scale)))
            ink_pixels = 0
            if not char["character"].isspace():
                for py in range(y0, y1):
                    for px in range(x0, x1):
                        offset = (py * pix.width + px) * pix.n
                        if sum(samples[offset:offset + 3]) < 690:
                            ink_pixels += 1
                if ink_pixels == 0:
                    raise RuntimeError(f'{item["name"]}: non-whitespace PDF character has no raster ink in its reader bbox: {char}')
            world = {
                "character": char["character"],
                "x": item["pageOrigin"]["x"] + origin[0] / (72 / 25.4),
                "y": item["pageOrigin"]["y"] + page.rect.height / (72 / 25.4) - origin[1] / (72 / 25.4)
            }
            expected_start = expected_line["characterStarts"][len(text_records) - sum(len(list(line)) for line in pdf_lines[:line_index])]
            error = math.hypot(world["x"] - expected_start["x"], world["y"] - expected_start["y"])
            if error > 0.01:
                raise RuntimeError(f'{item["name"]}: PyMuPDF character origin exceeds fixed 0.01mm tolerance: {world} != {expected_start}, error={error}')
            record = {**world, "originErrorMm": error, "rasterInkPixelsInCharacterBox": ink_pixels}
            world_chars.append(record)
            text_records.append(record)
    result["artifacts"][item["name"]] = {
        "pages": len(doc),
        "text": extracted_text,
        "characters": world_chars,
        "maximumCharacterOriginErrorMm": max((char["originErrorMm"] for char in world_chars), default=0),
        "textOperators": text_operators,
        "fonts": extracted_fonts,
        "rasterFile": raster_file,
        "rasterSizePx": [pix.width, pix.height],
        "clippedCharacters": 0,
        "missingNonWhitespaceGlyphs": 0
    }
    doc.close()

control = observation["combining"]
result["syntheticLegacyBaselineControl"] = {
    "kind": control["legacyBaselineControlKind"],
    "pdfArtifact": control["legacyBaselineControlPdfFile"],
    "lineLayout": "candidate production PDF export with the original top-left point supplied as its first-baseline control",
    "historicalBaseBytes": "unavailable; this is not the retained Base production artifact"
}
print(json.dumps(result, ensure_ascii=False))
`;
const pdf = JSON.parse(execFileSync(python, ["-c", pdfSource, artifacts], { encoding: "utf8" }));

const browser = await chromium.launch({ headless: true, executablePath: chrome });
try {
  const browserVersion = browser.version();
  const page = await browser.newPage({ viewport: { width: 1600, height: 1200 }, deviceScaleFactor: 1 });
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("DOM.enable");
  await cdp.send("CSS.enable");
  const platformFontsForText = async () => {
    const { root } = await cdp.send("DOM.getDocument");
    const { nodeId } = await cdp.send("DOM.querySelector", { nodeId: root.nodeId, selector: "text" });
    if (!nodeId) throw new Error("Chrome CDP could not find the SVG text node for platform-font inspection");
    return (await cdp.send("CSS.getPlatformFontsForNode", { nodeId })).fonts;
  };
  const captureBrowserScreenshot = async (path, clip) => {
    const params = { format: "png", captureBeyondViewport: Boolean(clip) };
    if (clip) params.clip = { ...clip, scale: 1 };
    const { data } = await cdp.send("Page.captureScreenshot", params);
    writeFileSync(path, Buffer.from(data, "base64"));
  };
  const calibrationSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="400px" height="400px" viewBox="0 0 100 100"><text id="t" font-family="sans-serif" font-size="4" dominant-baseline="alphabetic"><tspan x="10" y="20" textLength="2.48" lengthAdjust="spacingAndGlyphs">A</tspan><tspan x="12.48" y="20" textLength="2.48" lengthAdjust="spacingAndGlyphs">B</tspan><tspan x="14.96" y="20" textLength="4" lengthAdjust="spacingAndGlyphs">日</tspan><tspan x="18.96" y="20" textLength="4" lengthAdjust="spacingAndGlyphs">本</tspan></text></svg>`;
  await page.setContent(calibrationSvg);
  const calibration = await page.evaluate(() => {
    const root = document.querySelector("svg");
    const text = document.querySelector("#t");
    const rootMatrix = root.getScreenCTM();
    const matrix = text.getScreenCTM();
    return Array.from({ length: text.getNumberOfChars() }, (_, index) => {
      const point = text.getStartPositionOfChar(index).matrixTransform(matrix);
      return { x: (point.x - rootMatrix.e) / rootMatrix.a, y: (point.y - rootMatrix.f) / rootMatrix.d };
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
    await page.evaluate(() => document.fonts.ready);
    const platformFonts = await platformFontsForText();
    const lines = normalizedLines(item.text);
    const expectedLines = item.expectedLines.map((line, index) => ({ ...line, characters: [...lines[index]] }));
    const serialized = await page.evaluate(() => {
      const root = document.querySelector("svg");
      const text = root.querySelector("text");
      const rootMatrix = root.getScreenCTM();
      const textMatrix = text.getScreenCTM();
      const screenPoint = (point) => {
        const mapped = new DOMPoint(point.x, point.y).matrixTransform(textMatrix);
        return { x: mapped.x, y: mapped.y };
      };
      const runs = [...text.querySelectorAll(":scope > tspan")].map((run) => ({
        text: run.textContent ?? "",
        x: Number(run.getAttribute("x")),
        y: Number(run.getAttribute("y")),
        textLength: run.getAttribute("textLength") === null ? null : Number(run.getAttribute("textLength")),
        lengthAdjust: run.getAttribute("lengthAdjust")
      }));
      const pointCount = text.getNumberOfChars();
      const content = Array.from({ length: pointCount }, (_, index) => {
        const point = screenPoint(text.getStartPositionOfChar(index));
        return { character: [...text.textContent][index] ?? "", screenX: point.x, screenY: point.y };
      });
      const box = text.getBBox();
      const corners = [
        { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
        { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }
      ].map(screenPoint);
      const viewBox = root.viewBox.baseVal;
      const paths = [...root.querySelectorAll(":scope > path")].map((path) => ({
        d: path.getAttribute("d"),
        stroke: path.getAttribute("stroke"),
        strokeWidth: Number(path.getAttribute("stroke-width"))
      }));
      const rootAttributes = {
        width: root.getAttribute("width"),
        height: root.getAttribute("height"),
        viewBox: root.getAttribute("viewBox")
      };
      return {
        rootAttributes,
        rootMatrix: { a: rootMatrix.a, d: rootMatrix.d, e: rootMatrix.e, f: rootMatrix.f },
        viewBox: { x: viewBox.x, y: viewBox.y, width: viewBox.width, height: viewBox.height },
        textContent: text.textContent,
        xmlSpace: text.getAttribute("xml:space"),
        fontFamily: text.getAttribute("font-family"),
        fontSize: Number(text.getAttribute("font-size")),
        transform: text.getAttribute("transform"),
        computedFontFamily: getComputedStyle(text).fontFamily,
        content,
        runs,
        box: { x: box.x, y: box.y, width: box.width, height: box.height },
        boxCornersScreen: corners,
        paths
      };
    });
    const widths = lines.map((line) => [...line].reduce((sum, character) => sum + codepointAdvance(character, item.fontSizeMm), 0));
    if (item.lineWidthsMm) {
      item.lineWidthsMm.forEach((width, index) => closeTo(`${item.name} line ${index} expected width`, widths[index], width, 1e-6));
    }
    const svgWidth = Number(serialized.rootAttributes.width.replace(/mm$/, ""));
    const svgHeight = Number(serialized.rootAttributes.height.replace(/mm$/, ""));
    closeTo(`${item.name} SVG width`, svgWidth, item.svgLayout.widthMm, 0.001);
    closeTo(`${item.name} SVG height`, svgHeight, item.svgLayout.heightMm, 0.001);
    closeTo(`${item.name} viewBox width`, serialized.viewBox.width, item.svgLayout.widthMm, 0.001);
    closeTo(`${item.name} viewBox height`, serialized.viewBox.height, item.svgLayout.heightMm, 0.001);
    if (serialized.textContent !== lines.join("")) throw new Error(`${item.name}: SVG text or whitespace changed: ${JSON.stringify(serialized.textContent)}`);
    if (serialized.xmlSpace !== "preserve") throw new Error(`${item.name}: SVG does not preserve whitespace`);
    if (serialized.content.length !== [...lines.join("")].length) throw new Error(`${item.name}: Chrome returned an unexpected codepoint count`);
    closeTo(`${item.name} SVG font size`, serialized.fontSize, item.fontSizeMm, 0.001);
    if (serialized.paths.length !== 2) throw new Error(`${item.name}: expected both nontext L-shape path primitives`);

    const transformMatch = serialized.transform.match(/^translate\(([-+\d.]+) ([-+\d.]+)\) rotate\(([-+\d.]+) 0 0\) scale\(([-+\d.]+) ([-+\d.]+)\)$/);
    if (!transformMatch) throw new Error(`${item.name}: unexpected serialized SVG text transform ${serialized.transform}`);
    const firstBaseline = expectedLines[0].baseline;
    closeTo(`${item.name} SVG text translation x`, Number(transformMatch[1]), firstBaseline.x - item.svgLayout.contentOrigin.x, 0.001);
    closeTo(`${item.name} SVG text translation y`, Number(transformMatch[2]), item.svgLayout.heightMm - (firstBaseline.y - item.svgLayout.contentOrigin.y), 0.001);
    const normalizedRotation = ((Number(transformMatch[3]) % 360) + 360) % 360;
    const expectedRotation = ((-item.angle % 360) + 360) % 360;
    if (Math.min(Math.abs(normalizedRotation - expectedRotation), Math.abs(normalizedRotation - expectedRotation + 360), Math.abs(normalizedRotation - expectedRotation - 360)) > 0.001) {
      throw new Error(`${item.name}: SVG serialized rotation differs: ${serialized.transform}`);
    }
    closeTo(`${item.name} SVG mirror`, Number(transformMatch[4]), item.mirror ? -1 : 1, 0.001);
    closeTo(`${item.name} SVG vertical scale`, Number(transformMatch[5]), 1, 0.001);

    const runLineRecords = serialized.runs.map((run, lineIndex) => {
      const line = lines[lineIndex];
      if (run.text !== line) throw new Error(`${item.name} line ${lineIndex}: authored text changed`);
      closeTo(`${item.name} line ${lineIndex} x`, run.x, 0, 0.001);
      closeTo(`${item.name} line ${lineIndex} baseline`, run.y, lineIndex * item.fontSizeMm * 1.2, 0.001);
      if (run.textLength !== null || run.lengthAdjust !== null) throw new Error(`${item.name} line ${lineIndex}: fixed glyph width remained`);
      return { lineIndex, text: run.text, x: run.x, y: run.y };
    });
    if (runLineRecords.length !== lines.length) throw new Error(`${item.name}: one SVG run per authored line required`);

    const expectedGeometry = [
      transformPoint({ x: 0, y: 30 }, item),
      transformPoint({ x: 20, y: 30 }, item),
      transformPoint({ x: 20, y: 50 }, item)
    ];
    for (const [index, path] of serialized.paths.entries()) {
      const pathNumbers = [...path.d.matchAll(/[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g)].map((match) => Number(match[0]));
      if (pathNumbers.length !== 4) throw new Error(`${item.name} path ${index}: unexpected SVG path primitive ${path.d}`);
      const pathPoints = [
        { x: pathNumbers[0], y: pathNumbers[1] },
        { x: pathNumbers[2], y: pathNumbers[3] }
      ].map((point) => ({
        x: point.x + item.svgLayout.contentOrigin.x,
        y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - point.y
      }));
      const expectedPath = [expectedGeometry[index], expectedGeometry[index + 1]];
      for (const [pointIndex, point] of pathPoints.entries()) {
        closeTo(`${item.name} SVG geometry path ${index} point ${pointIndex} x`, point.x, expectedPath[pointIndex].x, 0.001);
        closeTo(`${item.name} SVG geometry path ${index} point ${pointIndex} y`, point.y, expectedPath[pointIndex].y, 0.001);
      }
    }

    const zoomErrorsMm = {};
    let browserTextRasterFile;
    for (const pixelsPerMm of [4, 20, 40]) {
      await page.evaluate(({ width, height, zoom }) => {
        const root = document.querySelector("svg");
        root.style.width = `${width * zoom}px`;
        root.style.height = `${height * zoom}px`;
        root.style.maxWidth = "none";
        root.style.maxHeight = "none";
      }, { width: serialized.viewBox.width, height: serialized.viewBox.height, zoom: pixelsPerMm });
      const measured = await page.evaluate(({ lines, fontSize }) => {
        const root = document.querySelector("svg");
        const text = root.querySelector("text");
        const rootMatrix = root.getScreenCTM();
        const textMatrix = text.getScreenCTM();
        const screenPoint = (point) => new DOMPoint(point.x, point.y).matrixTransform(textMatrix);
        const content = Array.from({ length: text.getNumberOfChars() }, (_, index) => {
          const point = screenPoint(text.getStartPositionOfChar(index));
          return { character: [...text.textContent][index] ?? "", screenX: point.x, screenY: point.y };
        });
        const normal = text.cloneNode(false);
        for (const [index, line] of lines.entries()) {
          const tspan = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
          tspan.setAttribute("x", "0");
          tspan.setAttribute("y", String(index * fontSize * 1.2));
          tspan.textContent = line;
          normal.append(tspan);
        }
        text.after(normal);
        const naturalStarts = Array.from({ length: normal.getNumberOfChars() }, (_, index) => {
          const point = screenPoint(normal.getStartPositionOfChar(index));
          return { screenX: point.x, screenY: point.y };
        });
        const maxExtentError = Array.from({ length: text.getNumberOfChars() }, (_, index) => {
          const x = text.getExtentOfChar(index);
          const y = normal.getExtentOfChar(index);
          return Math.max(Math.abs(x.x - y.x), Math.abs(x.y - y.y), Math.abs(x.width - y.width), Math.abs(x.height - y.height));
        }).reduce((highest, next) => Math.max(highest, next), 0);
        normal.remove();
        const baselines = [...text.querySelectorAll(":scope > tspan")]
          .map((run) => Number(run.getAttribute("y")))
          .filter((value, index, all) => all.indexOf(value) === index)
          .map((y) => {
            const point = screenPoint({ x: 0, y });
            return { y, screenX: point.x, screenY: point.y };
          });
        const box = text.getBBox();
        const corners = [
          { x: box.x, y: box.y }, { x: box.x + box.width, y: box.y },
          { x: box.x, y: box.y + box.height }, { x: box.x + box.width, y: box.y + box.height }
        ].map(screenPoint);
        const rect = text.getBoundingClientRect();
        return {
          rootMatrix: { a: rootMatrix.a, d: rootMatrix.d, e: rootMatrix.e, f: rootMatrix.f },
          content, naturalStarts, maxExtentError,
          baselines,
          box: { x: box.x, y: box.y, width: box.width, height: box.height },
          boxCornersScreen: corners.map(({ x, y }) => ({ x, y })),
          textRect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
        };
      }, { lines, fontSize: item.fontSizeMm });
      closeTo(`${item.name} Chrome ${pixelsPerMm}px/mm x scale`, measured.rootMatrix.a, pixelsPerMm, 0.001);
      closeTo(`${item.name} Chrome ${pixelsPerMm}px/mm y scale`, measured.rootMatrix.d, pixelsPerMm, 0.001);
      const toRoot = (point) => ({
        x: (point.screenX - measured.rootMatrix.e) / measured.rootMatrix.a,
        y: (point.screenY - measured.rootMatrix.f) / measured.rootMatrix.d
      });
      const svgWorld = measured.content.map((point) => {
        const rootPoint = toRoot(point);
        return {
          character: point.character,
          x: item.svgLayout.contentOrigin.x + rootPoint.x,
          y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - rootPoint.y
        };
      });
      const naturalWorld = measured.naturalStarts.map(point => {
        const rootPoint = toRoot(point);
        return {
          x: item.svgLayout.contentOrigin.x + rootPoint.x,
          y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - rootPoint.y
        };
      });
      const maxErrorMm = verifyPositions(`${item.name} Chrome ${pixelsPerMm}px/mm natural SVG`, svgWorld, lines.join(""), naturalWorld);
      if (measured.maxExtentError > 0.02) throw new Error(`${item.name}: SVG glyph extents differ from native text`);
      const baselineWorld = measured.baselines.map((point) => {
        const rootPoint = toRoot(point);
        return {
          x: item.svgLayout.contentOrigin.x + rootPoint.x,
          y: item.svgLayout.contentOrigin.y + item.svgLayout.heightMm - rootPoint.y
        };
      });
      const baselineErrors = baselineWorld.map((baseline, index) => distance(baseline, expectedLines[index].baseline));
      if (baselineErrors.some((error) => error > 0.01)) {
        throw new Error(`${item.name} Chrome ${pixelsPerMm}px/mm baseline exceeds 0.01mm: ${JSON.stringify({ baselineWorld, expected: expectedLines.map((line) => line.baseline), baselineErrors })}`);
      }
      if (measured.box.width <= 0 || measured.box.height <= 0 || measured.boxCornersScreen.some((point) => {
        const rootX = (point.x - measured.rootMatrix.e) / measured.rootMatrix.a;
        const rootY = (point.y - measured.rootMatrix.f) / measured.rootMatrix.d;
        return rootX < -0.01 || rootY < -0.01 || rootX > serialized.viewBox.width + 0.01 || rootY > serialized.viewBox.height + 0.01;
      })) {
        throw new Error(`${item.name} Chrome ${pixelsPerMm}px/mm text is empty or clipped by the SVG viewBox`);
      }
      zoomErrorsMm[String(pixelsPerMm)] = {
        characterStartMaxErrorMm: maxErrorMm,
        lineBaselineMaxErrorMm: Math.max(...baselineErrors, 0),
        measuredRootScale: [measured.rootMatrix.a, measured.rootMatrix.d]
      };
      if (pixelsPerMm === 20 && (item.name === "combining" || item.name === "decomposed-japanese")) {
        await page.evaluate(() => document.fonts.ready);
        await captureBrowserScreenshot(join(artifacts, `reader-browser-${item.name}.png`));
        const textRect = await page.evaluate(() => {
          const rect = document.querySelector("text").getBoundingClientRect();
          return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
        });
        if (textRect.width <= 0 || textRect.height <= 0) throw new Error(`${item.name}: Chrome rendered an empty browser text box`);
        browserTextRasterFile = `reader-browser-${item.name}-text.png`;
        await captureBrowserScreenshot(join(artifacts, browserTextRasterFile), textRect);
      }
    }
    svgResults[item.name] = {
      svgPrimitiveChecks: {
        widthMm: svgWidth,
        heightMm: svgHeight,
        serializedTextTransform: serialized.transform,
        lineRuns: runLineRecords,
        geometryPathCount: serialized.paths.length,
        geometryPathStrokeWidthsMm: serialized.paths.map((path) => path.strokeWidth)
      },
      zoomErrorsMm,
      textContent: serialized.textContent,
      lines: lines.map((text, index) => ({ index, baseline: expectedLines[index].baseline, text })),
      fontFamily: serialized.fontFamily,
      computedFontFamily: serialized.computedFontFamily,
      platformFonts,
      ...(browserTextRasterFile ? { browserTextRasterFile } : {})
    };
  }

  const combining = observation.combining;
  await page.goto(pathToFileURL(join(artifacts, combining.svgFile)).href);
  const legacySvg = await page.evaluate(({ lines, widths, fontSize }) => {
    const root = document.querySelector("svg");
    const text = root.querySelector("text");
    for (const child of [...text.childNodes]) text.removeChild(child);
    text.removeAttribute("xml:space");
    lines.forEach((line, index) => {
      const run = document.createElementNS("http://www.w3.org/2000/svg", "tspan");
      run.setAttribute("x", "0");
      run.setAttribute("y", String(index * fontSize * 1.2));
      run.setAttribute("textLength", String(widths[index]));
      run.setAttribute("lengthAdjust", "spacingAndGlyphs");
      run.textContent = line;
      text.appendChild(run);
    });
    return new XMLSerializer().serializeToString(root);
  }, {
    lines: normalizedLines(combining.text),
    widths: combining.lineWidthsMm,
    fontSize: combining.fontSizeMm
  });
  const legacySvgFile = "combining-synthetic-line-level-layout-control.svg";
  writeFileSync(join(artifacts, legacySvgFile), legacySvg);
  const renderSvgAt = async (file, name) => {
    await page.goto(pathToFileURL(join(artifacts, file)).href);
    await page.evaluate(() => document.fonts.ready);
    const platformFonts = await platformFontsForText();
    await page.evaluate((zoom) => {
      const root = document.querySelector("svg");
      const viewBox = root.viewBox.baseVal;
      root.style.width = `${viewBox.width * zoom}px`;
      root.style.height = `${viewBox.height * zoom}px`;
      root.style.maxWidth = "none";
      root.style.maxHeight = "none";
    }, 20);
    const screenshotFile = `reader-browser-${name}.png`;
    await page.evaluate(() => document.fonts.ready);
    await captureBrowserScreenshot(join(artifacts, screenshotFile));
    const textRect = await page.evaluate(() => {
      const rect = document.querySelector("text").getBoundingClientRect();
      return { x: rect.x, y: rect.y, width: rect.width, height: rect.height };
    });
    const textRasterFile = `${name}-text.png`;
    await captureBrowserScreenshot(join(artifacts, textRasterFile), textRect);
    return { screenshotFile, textRasterFile, platformFonts };
  };
  const combiningCandidateRaster = await renderSvgAt(combining.svgFile, "combining-baseline-aligned-candidate");
  const combiningLegacyRaster = await renderSvgAt(legacySvgFile, "combining-baseline-aligned-synthetic-line-control");
  const fontIdentity = (fonts) => fonts.map(({ familyName, postScriptName }) => `${familyName}/${postScriptName}`).sort();
  if (JSON.stringify(fontIdentity(svgResults.combining.platformFonts)) !== JSON.stringify(fontIdentity(combiningLegacyRaster.platformFonts))) {
    throw new Error("The combining appearance control resolved different Chrome platform fonts from the candidate");
  }
  const legacyControlEvidence = {
    kind: "synthetic old line-level SVG layout from exact Base Rust source pattern; same candidate text/font/first baseline and same Chrome renderer",
    svgArtifact: legacySvgFile,
    baselineAlignedWithCandidate: true,
    candidatePlatformFonts: svgResults.combining.platformFonts,
    syntheticControlPlatformFonts: combiningLegacyRaster.platformFonts,
    rasterFiles: [combiningCandidateRaster.screenshotFile, combiningLegacyRaster.screenshotFile],
    textCropFiles: [combiningCandidateRaster.textRasterFile, combiningLegacyRaster.textRasterFile],
    actualBaseArtifactAvailable: false
  };

  const protectedDestination = readFileSync(join(artifacts, "decomposed-japanese-protected.pdf"), "utf8");
  if (protectedDestination !== "preserve-existing-destination") throw new Error("Decomposed Japanese PDF rejection overwrote the protected destination");
  if (readFileSync(join(artifacts, observation.decomposedJapanese.svgFile), "utf8").includes("�")) {
    throw new Error("Decomposed Japanese production SVG contains a replacement character");
  }
  const browserRasterSource = String.raw`
import fitz, json, os, sys
root, candidate_path, control_path, candidate_crop, control_crop, decomposed_crop = sys.argv[1:]
def scan(path):
    pix = fitz.Pixmap(os.path.join(root, path))
    samples = pix.samples
    ink = sum(1 for offset in range(0, len(samples), pix.n) if sum(samples[offset:offset + 3]) < 690)
    return {"file": path, "widthPx": pix.width, "heightPx": pix.height, "nonWhitePixels": ink}
candidate = fitz.Pixmap(os.path.join(root, candidate_path))
control = fitz.Pixmap(os.path.join(root, control_path))
if (candidate.width, candidate.height, candidate.n) != (control.width, control.height, control.n):
    raise RuntimeError("baseline-aligned full browser screenshots differ in dimensions")
a = candidate.samples
b = control.samples
changed_pixels = 0
sum_channel_delta = 0
max_channel_delta = 0
for offset in range(0, len(a), candidate.n):
    delta = [abs(a[offset + channel] - b[offset + channel]) for channel in range(3)]
    if any(delta):
        changed_pixels += 1
    sum_channel_delta += sum(delta)
    max_channel_delta = max(max_channel_delta, *delta)
result = {
    "reader": f"PyMuPDF {fitz.VersionBind} pixel inspection of same-Chrome PNG screenshots",
    "comparison": "same font environment, same first baseline, same SVG viewport scale; synthetic former line-level SVG layout versus candidate grapheme-run SVG",
    "candidateTextCrop": scan(candidate_crop),
    "syntheticControlTextCrop": scan(control_crop),
    "decomposedJapaneseTextCrop": scan(decomposed_crop),
    "fullScreenshotDimensionsEqual": True,
    "changedPixels": changed_pixels,
    "totalRgbChannelAbsoluteDifference": sum_channel_delta,
    "maximumChannelDifference": max_channel_delta,
    "pixelIdentityRequired": False
}
if any(result[name]["nonWhitePixels"] == 0 for name in ["candidateTextCrop", "syntheticControlTextCrop", "decomposedJapaneseTextCrop"]):
    raise RuntimeError("Chrome screenshot crop has no visible text ink")
print(json.dumps(result, ensure_ascii=False))
`;
  const browserRasterEvidence = JSON.parse(execFileSync(python, ["-c", browserRasterSource, artifacts,
    combiningCandidateRaster.screenshotFile,
    combiningLegacyRaster.screenshotFile,
    combiningCandidateRaster.textRasterFile,
    combiningLegacyRaster.textRasterFile,
    svgResults["decomposed-japanese"].browserTextRasterFile
  ], { encoding: "utf8" }));
  const report = {
    mode,
    environment: {
      platform: process.platform,
      architecture: process.arch,
      chrome: browserVersion,
      userAgent: await page.evaluate(() => navigator.userAgent),
      svgRequestedFont: "HeiseiKakuGo-W5; actual per-glyph platform font resolution is recorded by Chrome CDP CSS.getPlatformFontsForNode",
      pdfFontCondition: "PDF contains a non-embedded Type0 HeiseiKakuGo-W5 / UniJIS-UCS2-H resource; PyMuPDF extract_font reports zero embedded font-program bytes",
      pdfReader: `PyMuPDF ${pythonVersion} rawdict char.origin and rendered page raster`,
      issue1770Python: python
    },
    chromeCalibration: {
      expectedCharacterStartMm: calibrationExpected,
      actualCharacterStartSvgMm: calibration.map((point) => point.x),
      maxErrorMm: Math.max(...calibrationErrors)
    },
    svgCases: svgResults,
    pdf,
    decomposedJapanesePdfRejection: {
      rejectedCodepoint: observation.decomposedJapanese.pdfRejectedCodepoint,
      protectedDestinationPreserved: true,
      supportedSvgRenderedAndChecked: true
    },
    combiningAppearanceComparison: { ...legacyControlEvidence, rasterInspection: browserRasterEvidence },
    retainedBaseArtifactComparison: {
      status: "not performed",
      reason: "Retained Base issue evidence contains hashes and reader observations but no Base production SVG/PDF bytes in the registered checkout or this artifact directory; the generated controls are explicitly synthetic."
    }
  };
  writeFileSync(join(artifacts, "reader-observation.json"), `${JSON.stringify(report, null, 2)}\n`);
  console.log(JSON.stringify(report, null, 2));
} finally {
  await browser.close();
}
