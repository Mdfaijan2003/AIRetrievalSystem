import fs from "fs/promises";
import path from "path";

const MIN_WORDS = 5000;

export async function loadDocuments(directory = "data/documents") {
  const absolutePath = path.resolve(directory);

  const files = await fs.readdir(absolutePath);

  const textFiles = files
    .filter((file) => file.toLowerCase().endsWith(".txt"))
    .sort();

  if (textFiles.length === 0) {
    throw new Error(`No .txt documents found in ${absolutePath}`);
  }

  const documents = [];

  for (const file of textFiles) {
    const filePath = path.join(absolutePath, file);

    const text = await fs.readFile(filePath, "utf-8");

    const cleanText = text.trim();

    const wordCount = cleanText.split(/\s+/).filter(Boolean).length;

    const document = {
      id: path.basename(file, ".txt"),
      filename: file,
      path: filePath,
      text: cleanText,
      wordCount,
      characterCount: cleanText.length,
    };

    if (wordCount < MIN_WORDS) {
      console.warn(`⚠️ Skipping ${file}: only ${wordCount} words`);

      continue;
    }

    documents.push(document);
  }

  if (documents.length < 10) {
    throw new Error(
      `Only ${documents.length} valid documents found. ` +
        `Heva requires at least 10 documents with ` +
        `${MIN_WORDS}+ words each.`,
    );
  }

  return documents;
}
