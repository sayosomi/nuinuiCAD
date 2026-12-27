import { accessSync, constants, statSync } from "node:fs";

/** The bulk edit service can edit an in-memory read-only model. Check the
 * real local file, following the same URI's symlink, before a hidden edit. */
export const isNativeCanvasFileWritable = (filePath: string): boolean => {
  try {
    const stat = statSync(filePath);
    if (!stat.isFile() || (stat.mode & 0o200) === 0) return false;
    accessSync(filePath, constants.W_OK);
    return true;
  } catch {
    return false;
  }
};
