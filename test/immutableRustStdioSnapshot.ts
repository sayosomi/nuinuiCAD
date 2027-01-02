import { accessSync, constants, lstatSync, readFileSync, realpathSync } from "node:fs";
import { createHash } from "node:crypto";
import { isAbsolute, relative, sep } from "node:path";

// Consumption only: canonical rustStdioGlobalSetup remains the sole owner of
// building, publishing and retiring the immutable native test executable.
export const requireRustStdioSnapshot = (value: unknown): { path: string; sha256: string } => {
  if (typeof value !== "string" || !isAbsolute(value)) {
    throw new Error("Expected an absolute injected rustStdioParityBinaryPath");
  }
  const stats = lstatSync(value);
  if (!stats.isFile() || (stats.mode & 0o111) === 0 || (stats.mode & 0o222) !== 0) {
    throw new Error("Expected an immutable executable Rust snapshot");
  }
  const fromCheckout = relative(realpathSync("."), realpathSync(value));
  if (!isAbsolute(fromCheckout) && fromCheckout !== ".." && !fromCheckout.startsWith(".." + sep)) {
    throw new Error("Rust snapshot must be outside the mutable checkout");
  }
  accessSync(value, constants.X_OK);
  return { path: value, sha256: createHash("sha256").update(readFileSync(value)).digest("hex") };
};

