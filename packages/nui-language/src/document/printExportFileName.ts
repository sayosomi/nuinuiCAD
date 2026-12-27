import { fileNameFromPath } from "./nuiFormat";

type PrintExportFileNameInput = {
  outputName: string;
  documentPath: string | null;
  extension: "pdf" | "svg";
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
  // Preserve the standard naming rule. If appending an unusually long
  // profile would exceed a common filesystem filename-component limit,
  // retain the correction marker with a neutral editable candidate.
  const corrected = `${base}__補正-${safeName}.${extension}`;
  const suffix = hasCalibration
    ? new TextEncoder().encode(corrected).length > 255 ? "__補正-プロファイル" : `__補正-${safeName}`
    : "";
  return `${base}${suffix}.${extension}`;
};

export const defaultOutputExportPath = (input: PrintExportFileNameInput) => {
  const fileName = defaultOutputExportFileName(input);
  const directory = directoryName(input.documentPath);
  return directory ? `${directory}/${fileName}` : fileName;
};

export const ensureOutputExportExtension = (path: string, extension: "pdf" | "svg") =>
  path.toLowerCase().endsWith(`.${extension}`) ? path : `${path}.${extension}`;
