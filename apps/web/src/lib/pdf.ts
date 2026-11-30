import * as pdfjs from 'pdfjs-dist';
import PdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?worker';
import { EvidenceFileError } from './image';

export const MAX_PDF_PAGES = 30;

let workerReady = false;
function ensureWorker(): void {
  if (workerReady) return;
  pdfjs.GlobalWorkerOptions.workerPort = new PdfWorker();
  workerReady = true;
}

export interface PdfPage {
  pageIndex: number;
  image: Blob;
  text: string;
}

export interface OpenedPdf {
  pageCount: number;
  renderPage: (pageIndex: number) => Promise<PdfPage>;
  close: () => Promise<void>;
}

/**
 * Open a PDF locally in a bundled worker. Scripts are disabled, nothing is fetched over the network
 * and pages are rendered one at a time on request.
 */
export async function openPdf(file: Blob): Promise<OpenedPdf> {
  ensureWorker();
  const data = new Uint8Array(await file.arrayBuffer());
  let doc: pdfjs.PDFDocumentProxy;
  const task = pdfjs.getDocument({
    data,
    enableXfa: false,
    disableAutoFetch: true,
    disableStream: true,
    stopAtErrors: false,
  });
  try {
    doc = await task.promise;
  } catch (error) {
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new EvidenceFileError('unreadable', 'This PDF is password protected. Enter the invoice details manually or choose an unlocked copy.');
    }
    throw new EvidenceFileError('unreadable', 'This file cannot be read. Choose a clear JPEG or PNG image, or convert it first.');
  }
  if (doc.numPages > MAX_PDF_PAGES) {
    await task.destroy();
    throw new EvidenceFileError('too_large', `This PDF has more than ${MAX_PDF_PAGES} pages. Choose the relevant pages only.`);
  }
  return {
    pageCount: doc.numPages,
    async renderPage(pageIndex: number) {
      const page = await doc.getPage(pageIndex + 1);
      const base = page.getViewport({ scale: 1 });
      const scale = Math.min(2, 2048 / Math.max(base.width, base.height));
      const viewport = page.getViewport({ scale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.round(viewport.width);
      canvas.height = Math.round(viewport.height);
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new EvidenceFileError('unreadable', 'This device could not render the PDF page.');
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas, canvasContext: ctx, viewport }).promise;
      const content = await page.getTextContent();
      const text = content.items
        .map((item) => ('str' in item ? item.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 4000);
      const image = await new Promise<Blob>((resolve, reject) =>
        canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('render failed'))), 'image/jpeg', 0.9),
      );
      page.cleanup();
      return { pageIndex, image, text };
    },
    async close() {
      await task.destroy();
    },
  };
}
