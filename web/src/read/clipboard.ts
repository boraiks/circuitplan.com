// Copying to the clipboard. Both answer false when the browser won't allow it (an old
// browser, or a page opened without https), so the page can offer another way.

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// Clipboards only take PNG images, so the photo is turned into one first.
async function toPng(image: Blob): Promise<Blob> {
  const bitmap = await createImageBitmap(image);
  const canvas = document.createElement('canvas');
  canvas.width = bitmap.width;
  canvas.height = bitmap.height;
  canvas.getContext('2d')!.drawImage(bitmap, 0, 0);
  bitmap.close();
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('no image'))), 'image/png'));
}

export async function copyImage(image: Blob): Promise<boolean> {
  try {
    // Safari only allows this when the still-loading image is handed over right on the click.
    await navigator.clipboard.write([new ClipboardItem({ 'image/png': toPng(image) })]);
    return true;
  } catch {
    return false;
  }
}
