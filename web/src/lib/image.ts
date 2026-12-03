/**
 * Downscale photos on the phone and return a JPEG data URL. On the free Spark plan there is no
 * Cloud Storage, so small images are stored inside the Firestore document (rules cap their size).
 */
export async function imageToDataUrl(file: File, maxSide: number, quality: number, maxChars: number): Promise<string> {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) throw new Error("Please choose a JPG, PNG or WebP image.");
  const bitmap = await createImageBitmap(file).catch(() => null);
  if (!bitmap) throw new Error("Could not read that image.");
  let side = maxSide;
  let q = quality;
  for (let i = 0; i < 6; i++) {
    const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    canvas.getContext("2d")!.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const url = canvas.toDataURL("image/jpeg", q);
    if (url.length <= maxChars) {
      bitmap.close();
      return url;
    }
    side = Math.round(side * 0.8);
    q = Math.max(0.5, q - 0.08);
  }
  bitmap.close();
  throw new Error("That image is too detailed to attach. Try a closer crop.");
}

export const POST_IMAGE = { maxSide: 1100, quality: 0.72, maxChars: 240_000 };
export const AVATAR_IMAGE = { maxSide: 256, quality: 0.8, maxChars: 60_000 };
