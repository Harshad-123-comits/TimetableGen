const vision = require('@google-cloud/vision');

let client = null;

function getClient() {
  if (!client) {
    client = new vision.ImageAnnotatorClient();
  }
  return client;
}

/**
 * Perform OCR on an image buffer
 */
async function processImage(imageBuffer) {
  const [result] = await getClient().documentTextDetection(imageBuffer);
  const fullTextAnnotation = result.fullTextAnnotation;
  
  if (!fullTextAnnotation) {
    return { sourceType: 'IMAGE', pages: [] };
  }

  const pages = fullTextAnnotation.pages.map(page => {
    return {
      pageNumber: 1, // single page for typical image
      text: fullTextAnnotation.text,
      blocks: page.blocks.map(block => ({
        boundingBox: block.boundingBox,
        paragraphs: block.paragraphs.map(para => ({
          boundingBox: para.boundingBox,
          words: para.words.map(word => {
            const wordText = word.symbols.map(s => s.text).join('');
            return {
              text: wordText,
              boundingBox: word.boundingBox
            };
          })
        }))
      }))
    };
  });

  return {
    sourceType: 'IMAGE',
    pages
  };
}

/**
 * Perform OCR on a PDF buffer
 * Note: Real implementation with Google Cloud Vision for PDF requires Google Cloud Storage (gs://) bucket
 * for input and output. For this system, we assume a storage bucket is configured if real PDF OCR is used.
 * We will structure the call properly but it may fail if env vars for GCS are not set.
 */
async function processPdf(pdfBuffer, bucketName, fileNamePrefix) {
  if (!bucketName) {
    throw new Error('PDF processing requires a Google Cloud Storage bucket name for asyncBatchAnnotate.');
  }
  
  // Real implementation involves uploading pdfBuffer to GCS, then calling:
  const inputConfig = {
    mimeType: 'application/pdf',
    gcsSource: {
      uri: `gs://${bucketName}/inputs/${fileNamePrefix}.pdf`
    }
  };
  
  const outputConfig = {
    gcsDestination: {
      uri: `gs://${bucketName}/outputs/${fileNamePrefix}/`
    }
  };
  
  const features = [{ type: 'DOCUMENT_TEXT_DETECTION' }];
  const request = {
    requests: [
      {
        inputConfig: inputConfig,
        features: features,
        outputConfig: outputConfig
      }
    ]
  };

  const [operation] = await client.asyncBatchAnnotateFiles(request);
  const [filesResponse] = await operation.promise();

  // Then fetch results from GCS output destination...
  // For the sake of the node.js backend without hard dependencies on an actual GCS bucket during this phase, 
  // we will outline the structure. In the tests, we mock this entirely.
  
  return {
    sourceType: 'PDF',
    pages: [],
    note: 'Real PDF requires GCS bucket setup and fetching resulting JSON from GCS.'
  };
}

module.exports = {
  processImage,
  processPdf
};
