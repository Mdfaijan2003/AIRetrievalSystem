function createChunk({ document, content, startChar, endChar, chunkIndex }) {
  return {
    documentId: document.id,
    chunkIndex,
    content,
    startChar,
    endChar,

    // Position of this chunk inside the document.
    // Example: 0.52 = 52%
    position: startChar / document.characterCount,
  };
}

// --------------------------------------------------
// Strategy 1: Fixed-size chunks with overlap
// --------------------------------------------------

export function fixedSizeChunking(document, chunkSize = 2000, overlap = 400) {
  const chunks = [];

  let start = 0;
  let chunkIndex = 0;

  while (start < document.text.length) {
    const end = Math.min(start + chunkSize, document.text.length);

    const content = document.text.slice(start, end);

    chunks.push(
      createChunk({
        document,
        content,
        startChar: start,
        endChar: end,
        chunkIndex,
      }),
    );

    chunkIndex++;

    if (end === document.text.length) {
      break;
    }

    start += chunkSize - overlap;
  }

  return chunks;
}

// --------------------------------------------------
// Strategy 2: Paragraph-aware chunks
// --------------------------------------------------

export function paragraphChunking(document, maxChunkSize = 2500) {
  const chunks = [];

  // Preserve the ORIGINAL character positions.
  const paragraphRegex = /[^\n]+(?:\n|$)/g;

  const paragraphs = [];

  let match;

  while ((match = paragraphRegex.exec(document.text)) !== null) {
    const raw = match[0];

    const content = raw.trim();

    if (!content) {
      continue;
    }

    const leadingWhitespace = raw.search(/\S/);

    const startChar = match.index + Math.max(0, leadingWhitespace);

    const endChar = startChar + content.length;

    paragraphs.push({
      content,
      startChar,
      endChar,
    });
  }

  let currentParagraphs = [];

  let currentLength = 0;

  function saveChunk() {
    if (currentParagraphs.length === 0) {
      return;
    }

    const first = currentParagraphs[0];

    const last = currentParagraphs[currentParagraphs.length - 1];

    const content = currentParagraphs.map((p) => p.content).join("\n\n");

    chunks.push(
      createChunk({
        document,
        content,
        startChar: first.startChar,
        endChar: last.endChar,
        chunkIndex: chunks.length,
      }),
    );

    currentParagraphs = [];
    currentLength = 0;
  }

  for (const paragraph of paragraphs) {
    const additionalLength =
      currentParagraphs.length === 0
        ? paragraph.content.length
        : paragraph.content.length + 2;

    if (
      currentParagraphs.length > 0 &&
      currentLength + additionalLength > maxChunkSize
    ) {
      saveChunk();
    }

    currentParagraphs.push(paragraph);

    currentLength +=
      currentParagraphs.length === 1
        ? paragraph.content.length
        : paragraph.content.length + 2;
  }

  saveChunk();

  return chunks;
}
