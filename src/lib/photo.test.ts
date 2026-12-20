import { describe, expect, it } from 'vitest';
import { centreCropRect, MAX_INPUT_BYTES, PhotoError, resizeToSquareJpeg } from './photo';

describe('centreCropRect', () => {
  it('crops landscape from the middle', () => {
    expect(centreCropRect(4000, 3000)).toEqual({ sx: 500, sy: 0, side: 3000 });
  });
  it('crops portrait from the middle', () => {
    expect(centreCropRect(3024, 4032)).toEqual({ sx: 0, sy: 504, side: 3024 });
  });
  it('leaves a square alone', () => {
    expect(centreCropRect(512, 512)).toEqual({ sx: 0, sy: 0, side: 512 });
  });
});

describe('resizeToSquareJpeg input checks', () => {
  it('rejects files over 10 MB with the size copy', async () => {
    const big = new File([new Uint8Array(MAX_INPUT_BYTES + 1)], 'big.jpg', { type: 'image/jpeg' });
    await expect(resizeToSquareJpeg(big)).rejects.toMatchObject({
      code: 'too-large',
      message: 'That photo is too large (max 10 MB).',
    });
  });

  it('rejects a file that will not decode with the unreadable copy', async () => {
    // No createImageBitmap in node, which is the same path as a failed decode.
    const text = new File(['hello'], 'notes.txt', { type: 'text/plain' });
    const err = await resizeToSquareJpeg(text).catch((e) => e);
    expect(err).toBeInstanceOf(PhotoError);
    expect(err.message).toBe("That file isn't a photo we can read.");
  });
});
