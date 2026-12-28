import { readFile } from "node:fs/promises";
import { join } from "node:path";

/** Resolve the installed, immutable asset, not the active Source document. */
export const readBundledPrintCalibrationSource = (extensionPath: string): Promise<string> =>
  readFile(join(extensionPath, "media", "print-calibration-A4.nui"), "utf8");
