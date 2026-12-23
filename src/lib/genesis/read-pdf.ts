import type { PageText } from './schedule';

const MAX_BYTES = 10 * 1024 * 1024;
// A printed course history holds about six courses a page.
const MAX_PAGES = 40;

/**
 * The file's text with its place on each page. Runs in the browser: the file is never sent
 * anywhere. pdf.js is large, so it loads only here, once a file is chosen. Throws on anything
 * it can't open.
 */
export async function readPdf(file: File): Promise<PageText[]> {
  if (file.size > MAX_BYTES) throw new Error('File too large');
  // The legacy build carries what older iPhones' Safari is missing.
  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  pdfjs.GlobalWorkerOptions.workerSrc ||= new URL('pdfjs-dist/legacy/build/pdf.worker.min.mjs', import.meta.url).toString();
  const task = pdfjs.getDocument({ data: new Uint8Array(await file.arrayBuffer()) });
  try {
    const doc = await task.promise;
    const out: PageText[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, MAX_PAGES); n++) {
      const page = await doc.getPage(n);
      // Genesis stores the schedule upside down with a rotation flag; the viewport undoes it.
      const view = page.getViewport({ scale: 1 });
      const { items } = await page.getTextContent();
      for (const item of items) {
        if (!('str' in item) || item.str.trim() === '') continue;
        const [x, y] = view.convertToViewportPoint(item.transform[4], item.transform[5]);
        out.push({ page: n, x, y, text: item.str });
      }
    }
    return out;
  } finally {
    await task.destroy();
  }
}
