import { afterEach, expect, it, vi } from "vitest";
import { imageAssetForSource, loadedImageAssetForSource } from "./imageAssetCache";

afterEach(()=>vi.unstubAllGlobals());

it("read-only Reveal never loads an unseen image and accepts only a settled successful asset",()=>{
  const asset=document.createElement("img");
  const image=vi.fn(function(){return asset;});
  vi.stubGlobal("Image",image);
  const source="https://resource.invalid/test-image-only";
  expect(loadedImageAssetForSource(source)).toBeUndefined();
  expect(image).not.toHaveBeenCalled();
  expect(imageAssetForSource(source).status).toBe("loading");
  expect(loadedImageAssetForSource(source)).toBeUndefined();
  expect(image).toHaveBeenCalledTimes(1);
  asset.dispatchEvent(new Event("load"));
  expect(loadedImageAssetForSource(source)).toBe(asset);
  expect(image).toHaveBeenCalledTimes(1);
});
