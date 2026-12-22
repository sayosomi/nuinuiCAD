import { useEffect, useState } from "react";
import type { LabelFontIdentity } from "../geometry/labelFontPresentation";

type LoadedLocalFont = { fingerprint: string; family: string; ready: boolean; error: boolean };
const loadingFaces = new Map<string, Promise<string>>();
const loadLocalFont = (face: LabelFontIdentity): Promise<string> => {
  const cached = loadingFaces.get(face.fingerprint);
  if (cached) return cached;
  const family = `nuinui-label-${face.fingerprint}`;
  const pending = Promise.resolve().then(async () => {
    // The local() PostScript face, not a CSS family fallback or bundled asset.
    // Native coverage validation owns the precise supported source clusters.
    if (!/^[a-f0-9]{64}$/.test(face.fingerprint) || !/^[a-zA-Z0-9_-]+$/.test(face.postScriptName) ||
        typeof FontFace === "undefined" || !document.fonts) throw new Error("Local font identity is unavailable");
    const font = await new FontFace(family, `local("${face.postScriptName}")`).load();
    document.fonts.add(font);
    return family;
  });
  loadingFaces.set(face.fingerprint, pending);
  return pending;
};
export const useLocalLabelFont = (face: LabelFontIdentity | null | undefined) => {
  const [loaded, setLoaded] = useState<LoadedLocalFont | null>(null);
  useEffect(() => {
    if (!face) return;
    let current = true;
    void loadLocalFont(face).then(
      family => { if (current) setLoaded({ fingerprint: face.fingerprint, family, ready: true, error: false }); },
      () => { if (current) setLoaded({ fingerprint: face.fingerprint, family: "", ready: false, error: true }); }
    );
    return () => { current = false; };
  }, [face]);
  return loaded?.fingerprint === face?.fingerprint ? loaded : null;
};
