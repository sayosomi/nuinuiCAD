import { initWasm, Resvg } from "@resvg/resvg-wasm";
import type { RenderPng } from "../output/sewingTexture";

let ready: Promise<void> | undefined;

// The bundled extension supplies its own bytes. Node callers can load the
// same dependency from disk. Initialization only happens on texture export.
export async function prepareSewingPng(load: () => Promise<Uint8Array>): Promise<RenderPng> {
  ready ??= load()
    .then((bytes) => initWasm(Uint8Array.from(bytes)))
    .catch((error) => {
      ready = undefined;
      throw error;
    });
  await ready;
  return (svg) => {
    const renderer = new Resvg(svg);
    try {
      const image = renderer.render();
      try {
        if (!image.pixels.some((n, i) => i % 4 === 3 && n > 0)) throw Error("型紙の範囲内に模様がありません。");
        return Buffer.from(image.asPng()).toString("base64");
      } finally {
        image.free();
      }
    } finally {
      renderer.free();
    }
  };
}
