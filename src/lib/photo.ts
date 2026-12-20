// Child photos: any image the browser can decode, up to 10 MB in, a 512 px centre-cropped
// square JPEG out. The bucket only takes JPEGs up to 1 MB, so this always lands well under.

export const MAX_INPUT_BYTES = 10 * 1024 * 1024;
export const MAX_OUTPUT_BYTES = 1024 * 1024;
const FALLBACK_QUALITIES = [0.7, 0.5];

export const PHOTO_ERRORS = {
  'too-large': 'That photo is too large (max 10 MB).',
  unreadable: "That file isn't a photo we can read.",
} as const;

export class PhotoError extends Error {
  constructor(public readonly code: keyof typeof PHOTO_ERRORS) {
    super(PHOTO_ERRORS[code]);
    this.name = 'PhotoError';
  }
}

export function checkInputSize(bytes: number): void {
  if (bytes > MAX_INPUT_BYTES) throw new PhotoError('too-large');
}

/** The largest centred square inside a w × h image. */
export function centreCropRect(width: number, height: number) {
  const side = Math.min(width, height);
  return {
    sx: Math.floor((width - side) / 2),
    sy: Math.floor((height - side) / 2),
    side,
  };
}

// TODO(test): resizeToSquareJpeg needs createImageBitmap and canvas, which the node test
// environment lacks. The pure parts (size check, crop maths) are tested; the rest is
// verified in the browser.
export async function resizeToSquareJpeg(file: File, size = 512, quality = 0.85): Promise<Blob> {
  checkInputSize(file.size);

  let bitmap: ImageBitmap;
  try {
    // from-image applies EXIF rotation, so portrait phone photos come out upright.
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch {
    throw new PhotoError('unreadable');
  }

  try {
    if (bitmap.width === 0 || bitmap.height === 0) throw new PhotoError('unreadable');
    const { sx, sy, side } = centreCropRect(bitmap.width, bitmap.height);
    const out = Math.min(size, side);

    const canvas = document.createElement('canvas');
    canvas.width = out;
    canvas.height = out;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new PhotoError('unreadable');
    // JPEG has no transparency: put PNG cut-outs on white rather than black.
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, out, out);
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(bitmap, sx, sy, side, side, 0, 0, out, out);

    for (const q of [quality, ...FALLBACK_QUALITIES]) {
      const blob = await toJpeg(canvas, q);
      if (blob.size <= MAX_OUTPUT_BYTES) return blob;
    }
    throw new PhotoError('too-large');
  } finally {
    bitmap.close();
  }
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob && blob.type === 'image/jpeg' ? resolve(blob) : reject(new PhotoError('unreadable'))),
      'image/jpeg',
      quality,
    );
  });
}
