import { lstatSync, realpathSync, writeFileSync } from "node:fs";
import { basename, dirname, extname, join, resolve } from "node:path";

const hasEntry = (path: string): boolean => {
  try {
    lstatSync(path);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
    throw error;
  }
};

/** Include dangling links and directory aliases; never treat a destination
 * already held by an editor as free merely because it is not saved yet. */
const pathIdentity = (path: string): string => {
  const absolute = resolve(path);
  try { return realpathSync(absolute); }
  catch {
    try { return join(realpathSync(dirname(absolute)), basename(absolute)); }
    catch { return absolute; }
  }
};

// An unsaved editor has no inode for realpath to compare. On macOS we
// conservatively decline ambiguous Unicode spellings rather than claiming a
// lexical lowercase key models every filesystem. Upper/lower expands full
// case variants (ß, ligatures, final sigma); ICU base comparison also covers
// combining/compatibility ambiguities. Existing entries remain governed by
// the OS, with exclusive creation as the final disk collision boundary.
const unicodePathFold=(value:string)=>value.normalize("NFKC").toUpperCase().toLowerCase().normalize("NFC");
const macPathEquivalence=new Intl.Collator("und",{usage:"search",sensitivity:"base",ignorePunctuation:false});
export const mayAliasStandaloneSnapshotPath=(left:string,right:string,platform:NodeJS.Platform=process.platform)=>{
  const a=pathIdentity(left),b=pathIdentity(right);
  if(a===b)return true;
  if(platform==="darwin")return unicodePathFold(a)===unicodePathFold(b)||macPathEquivalence.compare(a,b)===0;
  return platform==="win32"&&unicodePathFold(a)===unicodePathFold(b);
};

export const defaultStandaloneSnapshotPath = (
  sourcePath: string, openPaths: readonly string[]
): string => {
  const folder = dirname(sourcePath);
  const stem = basename(sourcePath, extname(sourcePath));
  for (let ordinal = 1; ; ordinal++) {
    const name = `${stem}_snapshot${ordinal === 1 ? "" : `_${ordinal}`}.nui`;
    const candidate = join(folder, name);
    if (!hasEntry(candidate) && !openPaths.some(path => mayAliasStandaloneSnapshotPath(path, candidate))) return candidate;
  }
};

export type SnapshotSaveResult =
  | { status: "saved"; path: string }
  | { status: "saved-source-open-failed"; path: string }
  | { status: "cancelled" | "stale" | "destination-unavailable" | "write-failed" };

type SnapshotSaveRequest = {
  sourcePath: string;
  sourceText: string;
  /** Live, synchronous exact document/selection/publication receipt. */
  isCurrent: () => boolean;
  /** The same saved dependency proof used for ordinary Canvas commits. */
  revalidateDependencies: () => Promise<boolean>;
  openPaths: () => readonly string[];
  chooseDestination: (suggestedPath: string) => Promise<{ scheme: string; fsPath: string } | undefined>;
  openSource: (path: string) => Promise<void>;
};

/** No Source editor, workspace edit, or Canvas mutation is used here.
 * The final live receipt check and exclusive file creation are synchronous
 * with each other, so no extension-host event can intervene between them. */
export const saveStandaloneSnapshot = async (request: SnapshotSaveRequest): Promise<SnapshotSaveResult> => {
  if (!request.isCurrent()) return { status: "stale" };
  let path: string;
  try {
    if (!await request.revalidateDependencies() || !request.isCurrent()) return { status: "stale" };
    const suggested = defaultStandaloneSnapshotPath(request.sourcePath, request.openPaths());
    const destination = await request.chooseDestination(suggested);
    if (!destination) return { status: "cancelled" };
    if (destination.scheme !== "file" || !destination.fsPath) return { status: "destination-unavailable" };
    path = /\.nui$/i.test(destination.fsPath) ? destination.fsPath : destination.fsPath + ".nui";
    if (!await request.revalidateDependencies() || !request.isCurrent()) return { status: "stale" };
    if (mayAliasStandaloneSnapshotPath(path, request.sourcePath) || request.openPaths().some(open => mayAliasStandaloneSnapshotPath(open, path))) {
      return { status: "destination-unavailable" };
    }
    // The suggestion is not authority. EEXIST at the actual write is the
    // definitive collision check, including a file created during the dialog.
    writeFileSync(path, request.sourceText, { encoding: "utf8", flag: "wx" });
  } catch (error) {
    return { status: (error as NodeJS.ErrnoException).code === "EEXIST"
      ? "destination-unavailable" : "write-failed" };
  }
  try {
    await request.openSource(path);
    return { status: "saved", path };
  } catch {
    return { status: "saved-source-open-failed", path };
  }
};
