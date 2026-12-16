const vision = require('@google-cloud/vision');
const { execFile } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { promisify } = require('util');
const { AppError } = require('../middleware/errorMiddleware');

const execFileAsync = promisify(execFile);

let client = null;

function getClient() {
  if (!client) {
    try {
      client = new vision.ImageAnnotatorClient();
    } catch (err) {
      throw new AppError(
        `Google Cloud Vision credentials are not configured: ${err.message}`,
        503,
        'OCR_SERVICE_UNAVAILABLE'
      );
    }
  }
  return client;
}

function isCredentialError(err) {
  const msg = String(err?.message || '').toLowerCase();
  return (
    msg.includes('could not load the default credentials') ||
    msg.includes('credentials') ||
    msg.includes('enoent') ||
    msg.includes('unauthenticated')
  );
}

/**
 * Perform OCR on an image buffer.
 */
async function processImage(imageBuffer) {
  try {
    const [result] = await getClient().documentTextDetection(imageBuffer);
    const fullTextAnnotation = result?.fullTextAnnotation;

    if (!fullTextAnnotation) {
      return { sourceType: 'IMAGE', pages: [] };
    }

    const pages = (fullTextAnnotation.pages || []).map((page, idx) => ({
      pageNumber: idx + 1,
      text: fullTextAnnotation.text,
      blocks: (page.blocks || []).map((block) => ({
        boundingBox: block.boundingBox,
        paragraphs: (block.paragraphs || []).map((para) => ({
          boundingBox: para.boundingBox,
          words: (para.words || []).map((word) => ({
            text: (word.symbols || []).map((s) => s.text).join(''),
            boundingBox: word.boundingBox,
          })),
        })),
      })),
    }));

    return { sourceType: 'IMAGE', pages };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isCredentialError(err)) {
      throw new AppError(
        'Google Cloud Vision credentials are missing or invalid. Configure GOOGLE_APPLICATION_CREDENTIALS to enable OCR.',
        503,
        'OCR_SERVICE_UNAVAILABLE'
      );
    }
    throw err;
  }
}

/**
 * Attempts local PDF-to-PNG conversion via poppler's pdftoppm when GCS_BUCKET_NAME is unavailable.
 */
async function convertPdfLocallyToPngBuffers(pdfBuffer) {
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'ttgen-pdf-'));
  const pdfPath = path.join(tmpDir, 'input.pdf');
  const outPrefix = path.join(tmpDir, 'page');
  try {
    await fs.promises.writeFile(pdfPath, pdfBuffer);
    await execFileAsync('pdftoppm', ['-png', '-r', '150', pdfPath, outPrefix], { timeout: 30000 });
    const files = (await fs.promises.readdir(tmpDir))
      .filter((f) => f.startsWith('page-') && f.endsWith('.png'))
      .sort();
    const buffers = [];
    for (const f of files) {
      buffers.push(await fs.promises.readFile(path.join(tmpDir, f)));
    }
    return buffers;
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

/**
 * Perform OCR on a PDF buffer.
 * Uses GCS asyncBatchAnnotateFiles when GCS_BUCKET_NAME is configured; otherwise falls back to local PDF-to-image conversion.
 */
async function processPdf(pdfBuffer, bucketName, fileNamePrefix) {
  if (!bucketName) {
    try {
      const pageImages = await convertPdfLocallyToPngBuffers(pdfBuffer);
      if (pageImages.length === 0) {
        return { sourceType: 'PDF', pages: [] };
      }
      const pages = [];
      for (let i = 0; i < pageImages.length; i++) {
        const imgResult = await processImage(pageImages[i]);
        for (const p of imgResult.pages) {
          pages.push({ ...p, pageNumber: i + 1 });
        }
      }
      return { sourceType: 'PDF', pages };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(
        'PDF OCR requires GCS_BUCKET_NAME (for Google Cloud Vision async PDF) or poppler-utils (pdftoppm) installed locally.',
        503,
        'PDF_OCR_UNAVAILABLE'
      );
    }
  }

  try {
    const inputConfig = {
      mimeType: 'application/pdf',
      gcsSource: {
        uri: `gs://${bucketName}/inputs/${fileNamePrefix}.pdf`,
      },
    };
    const outputConfig = {
      gcsDestination: {
        uri: `gs://${bucketName}/outputs/${fileNamePrefix}/`,
      },
    };

    const request = {
      requests: [
        {
          inputConfig,
          features: [{ type: 'DOCUMENT_TEXT_DETECTION' }],
          outputConfig,
        },
      ],
    };

    const [operation] = await getClient().asyncBatchAnnotateFiles(request);
    await operation.promise();

    return {
      sourceType: 'PDF',
      pages: [],
      note: 'GCS asyncBatchAnnotateFiles completed.',
    };
  } catch (err) {
    if (err instanceof AppError) throw err;
    if (isCredentialError(err)) {
      throw new AppError(
        'Google Cloud Vision credentials are missing or invalid. Configure GOOGLE_APPLICATION_CREDENTIALS.',
        503,
        'OCR_SERVICE_UNAVAILABLE'
      );
    }
    throw err;
  }
}

module.exports = {
  processImage,
  processPdf,
};
