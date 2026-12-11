// The one place pixiedust touches a canvas implementation. Applets and the
// renderer import these helpers from "pixiedust" instead of a canvas library,
// so the backend can change without touching them.
import {
  createCanvas as createSkiaCanvas,
  loadImage as loadSkiaImage,
} from "@napi-rs/canvas";

// Anything drawImage() accepts that also knows its size.
export type PixieImage = CanvasImageSource & { width: number; height: number };

// @napi-rs/canvas implements the same 2D API as the browser canvas; the casts
// let applets keep using the standard DOM types.
export function createCanvas(width: number, height: number): HTMLCanvasElement {
  return createSkiaCanvas(width, height) as unknown as HTMLCanvasElement;
}

export async function loadImage(source: Buffer | string): Promise<PixieImage> {
  return (await loadSkiaImage(source)) as unknown as PixieImage;
}

// Fetches and decodes a remote image, failing (instead of hanging) on a bad
// response or after timeoutMs.
export async function fetchImage(
  url: string,
  timeoutMs = 5000
): Promise<PixieImage> {
  const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
  if (!res.ok) throw new Error(`Image fetch failed (${res.status}): ${url}`);
  return loadImage(Buffer.from(await res.arrayBuffer()));
}
