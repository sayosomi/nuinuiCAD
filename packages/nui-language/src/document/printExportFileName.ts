import { fileNameFromPath } from "./nuiFormat";

type PrintExportFileNameInput = {
  outputName: string;
  documentPath: string | null;
  extension: "pdf" | "svg" | "sewing.json";
  calibrationProfileName?: string;
};

const sanitizeExportBaseName = (name: string, fallback: string) => {
  const sanitized = Array.from(name.trim(), (character) => {
    const code = character.charCodeAt(0);
    return code < 32 || /[<>:"/\\|?*]/.test(character) ? "_" : character;
  }).join("");
  return sanitized.length > 0 ? sanitized : fallback;
};

const documentBaseName = (documentPath: string | null) => {
  if (!documentPath) return "pattern";
  return sanitizeExportBaseName(
    fileNameFromPath(documentPath).replace(/\.nui$/i, ""),
    "pattern"
  );
};

const outputBaseName = (outputName: string) =>
  sanitizeExportBaseName(outputName, "output");

const directoryName = (path: string | null) => {
  if (!path) return null;
  const normalized = path.replace(/\\/g, "/");
  const index = normalized.lastIndexOf("/");
  if (index < 0) return null;
  return index === 0 ? "/" : normalized.slice(0, index);
};

export const defaultOutputExportFileName = ({
  outputName,
  documentPath,
  extension,
  calibrationProfileName
}: PrintExportFileNameInput) => {
  const hasCalibration = extension === "pdf" && calibrationProfileName !== undefined;
  const safeName = hasCalibration && Array.from(calibrationProfileName.trim()).some(character =>
    character.charCodeAt(0) >= 32 && !/[<>:"/\\|?*]/.test(character))
    ? sanitizeExportBaseName(calibrationProfileName, "プロファイル") : "プロファイル";
  const base = `${documentBaseName(documentPath)}_${outputBaseName(outputName)}`;
  if (!hasCalibration) return `${base}.${extension}`;
  // Preserve the standard naming rule. If a corrected component would
  // exceed the common UTF-8 filename limit, retain a neutral correction
  // marker and as much of the original base as fits at code-point boundaries.
  const encoder = new TextEncoder();
  const corrected = `${base}__補正-${safeName}.${extension}`;
  if (encoder.encode(corrected).length <= 255) return corrected;
  const neutralSuffix = `__補正-プロファイル.${extension}`;
  const budget = 255 - encoder.encode(neutralSuffix).length;
  let prefix = "", bytes = 0;
  for (const character of base) {
    const width = encoder.encode(character).length;
    if (bytes + width > budget) break;
    prefix += character;
    bytes += width;
  }
  return `${prefix}${neutralSuffix}`;
};

export const defaultOutputExportPath = (input: PrintExportFileNameInput) => {
  const fileName = defaultOutputExportFileName(input);
  const directory = directoryName(input.documentPath);
  return directory ? `${directory}/${fileName}` : fileName;
};

export const ensureOutputExportExtension = (path: string, extension: "pdf" | "svg" | "sewing.json") =>
  path.toLowerCase().endsWith(`.${extension}`) ? path : `${path}.${extension}`;
