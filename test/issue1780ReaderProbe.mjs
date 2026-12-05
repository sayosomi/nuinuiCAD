import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { chromium } from "playwright";

const root = resolve(process.argv[2] ?? "");
const chrome = process.env.CHROME_BIN;
const python = process.env.ISSUE1780_PYTHON;
if (!process.argv[2] || !chrome || !python) {
  throw new Error("Provide the artifact directory, CHROME_BIN and ISSUE1780_PYTHON (PyMuPDF 1.26.7).");
}
const observations = JSON.parse(readFileSync(join(root, "observation.json"), "utf8"));
if (observations.length !== 8) throw new Error("Missing rotation/mirror scenarios");
const close = (file, actual, expected) => {
  if (!Number.isFinite(actual) || Math.abs(actual - expected) > 0.01) {
    throw new Error(`${file}: reader logical position ${actual} differs from ${expected} mm`);
  }
};

const browser = await chromium.launch({ executablePath: chrome, headless: true });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 900 }, deviceScaleFactor: 1 });
  for (const row of observations) {
    await page.goto(pathToFileURL(join(root, row.svgName)).href);
    await page.evaluate(() => document.fonts.ready);
    const measured = await page.evaluate(() => {
      const svg = document.documentElement;
      const labels = [...svg.querySelectorAll("text")];
      if (labels.length !== 1) throw new Error("Expected one logical label");
      const label = labels[0];
      const matrix = svg.getScreenCTM().inverse().multiply(label.getScreenCTM());
      const mapped = (point) => new DOMPoint(point.x, point.y).matrixTransform(matrix);
      const positions = [0, 2].map(index => {
        const { x, y } = mapped(label.getStartPositionOfChar(index));
        return { x, y };
      });
      const viewport = svg.viewBox.baseVal;
      let validGlyphs = 0;
      for (let i = 0; i < label.getNumberOfChars(); i++) {
        const { x, y, width, height } = label.getExtentOfChar(i);
        const corners = [mapped({ x, y }), mapped({ x: x + width, y }),
          mapped({ x, y: y + height }), mapped({ x: x + width, y: y + height })];
        if (width > 0 && height > 0 && corners.every(p =>
          p.x >= -0.01 && p.y >= -0.01 && p.x <= viewport.width + 0.01 && p.y <= viewport.height + 0.01
        )) validGlyphs++;
      }
      return { positions, validGlyphs, lines: [...label.querySelectorAll("tspan")].map(span => span.textContent) };
    });
    if (measured.lines.join("\n") !== "AB\n日本" || measured.validGlyphs !== 4) {
      throw new Error(`${row.svgName}: missing/reordered/clipped SVG glyphs ${JSON.stringify(measured)}`);
    }
    measured.positions.forEach((pos, index) => {
      const expected = row.lines[index].baseline;
      close(row.svgName, row.svgOrigin.x + pos.x, expected.x);
      close(row.svgName, row.svgOrigin.y + row.svgHeight - pos.y, expected.y);
    });
  }
} finally {
  await browser.close();
}

const pdfCheck = String.raw`
import fitz, json, math, os, sys

root = sys.argv[1]
if fitz.VersionBind != "1.26.7":
    raise RuntimeError(f"Expected PyMuPDF 1.26.7, observed {fitz.VersionBind}")
with open(os.path.join(root, "observation.json"), encoding="utf-8") as data:
    cases = json.load(data)
for case in cases:
    name = case["pdfName"]
    with fitz.open(os.path.join(root, name)) as document:
        if len(document) != 1:
            raise RuntimeError(f"{name}: expected one page")
        page = document[0]
        font_names = {font[3] for font in page.get_fonts()}
        if "HeiseiKakuGo-W5" not in font_names:
            raise RuntimeError(f"{name}: production PDF font changed")
        glyphs = [char for block in page.get_text("rawdict")["blocks"]
                  for line in block.get("lines", [])
                  for span in line.get("spans", [])
                  for char in span.get("chars", [])]
        if "".join(char["c"] for char in glyphs) != "AB日本":
            raise RuntimeError(f"{name}: glyphs lost or reordered: {glyphs}")
        scale = 4
        pixels = page.get_pixmap(matrix=fitz.Matrix(scale, scale), alpha=False)
        samples = pixels.samples
        for char, expected in zip(glyphs, [p for line in case["lines"] for p in line["starts"]]):
            x, y = char["origin"]
            pt_per_mm = 72 / 25.4
            world_x = case["pageOrigin"]["x"] + x / pt_per_mm
            world_y = case["pageOrigin"]["y"] + (page.rect.height - y) / pt_per_mm
            if math.hypot(world_x - expected["x"], world_y - expected["y"]) > 0.01:
                raise RuntimeError(f"{name}: glyph {char['c']} logical origin {(world_x, world_y)} != {expected}")
            left, top, right, bottom = char["bbox"]
            if left < -0.001 or top < -0.001 or right > page.rect.width + 0.001 or bottom > page.rect.height + 0.001:
                raise RuntimeError(f"{name}: clipped glyph {char}")
            ink = False
            for py in range(max(0, math.floor(top * scale)), min(pixels.height, math.ceil(bottom * scale))):
                for px in range(max(0, math.floor(left * scale)), min(pixels.width, math.ceil(right * scale))):
                    offset = (py * pixels.width + px) * pixels.n
                    ink = ink or sum(samples[offset:offset + 3]) < 690
            if not ink:
                raise RuntimeError(f"{name}: no rendered ink for {char['c']}")
with open(os.path.join(root, "boundary-observation.json"), encoding="utf-8") as data:
    boundary = json.load(data)
if len(boundary) != 3:
    raise RuntimeError("Missing A4 boundary controls")
for case in boundary:
    with fitz.open(os.path.join(root, case["name"])) as document:
        if len(document) != len(case["pageOrigins"]):
            raise RuntimeError(f"{case['name']}: wrong A4 page count")
        for page, origin in zip(document, case["pageOrigins"]):
            pt_per_mm = 72 / 25.4
            if abs(page.rect.width / pt_per_mm - 210) > 0.001 or abs(page.rect.height / pt_per_mm - 297) > 0.001:
                raise RuntimeError(f"{case['name']}: wrong physical size")
            glyphs = [char for block in page.get_text("rawdict")["blocks"]
                      for line in block.get("lines", []) for span in line.get("spans", [])
                      for char in span.get("chars", [])]
            indices = []
            for character, expected in zip("AB日本", case["starts"]):
                matched = []
                for i, char in enumerate(glyphs):
                    x, y = char["origin"]
                    world = (origin["x"] + x / pt_per_mm, origin["y"] + (page.rect.height - y) / pt_per_mm)
                    if char["c"] == character and math.hypot(world[0] - expected["x"], world[1] - expected["y"]) <= 0.01:
                        matched.append(i)
                if len(matched) != 1:
                    raise RuntimeError(f"{case['name']}: missing, moved, or duplicated boundary glyph {character}")
                left, top, right, bottom = glyphs[matched[0]]["bbox"]
                if left < -0.001 or top < -0.001 or right > page.rect.width + 0.001 or bottom > page.rect.height + 0.001:
                    raise RuntimeError(f"{case['name']}: boundary glyph clipped")
                indices.extend(matched)
            if sorted(indices) != indices:
                raise RuntimeError(f"{case['name']}: boundary glyph order changed")
print(f"PyMuPDF {fitz.VersionBind}: {len(cases)} transform cases and {len(boundary)} A4 controls passed")
`;
console.info(execFileSync(python, ["-c", pdfCheck, root], { encoding: "utf8", timeout: 30_000 }).trim());
console.info(`Chromium SVG reader: ${observations.length} cases passed, 4 glyphs each`);
