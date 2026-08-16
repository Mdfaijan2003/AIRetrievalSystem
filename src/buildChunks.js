import fs from "fs/promises";

import { loadDocuments } from "./documentLoader.js";

import { fixedSizeChunking, paragraphChunking } from "./chunking.js";

async function main() {
  console.log("Loading documents...\n");

  const documents = await loadDocuments();

  console.log(`Loaded ${documents.length} documents.`);

  const fixedChunks = [];
  const paragraphChunks = [];

  for (const document of documents) {
    console.log(`\nProcessing: ${document.id}`);

    // -----------------------------
    // Fixed-size chunks
    // -----------------------------

    const fixed = fixedSizeChunking(document, 2000, 400);

    fixedChunks.push(...fixed);

    // -----------------------------
    // Paragraph-aware chunks
    // -----------------------------

    const paragraph = paragraphChunking(document, 2500);

    paragraphChunks.push(...paragraph);

    console.log(`Fixed chunks: ${fixed.length}`);

    console.log(`Paragraph chunks: ${paragraph.length}`);
  }

  // Create processed directory

  await fs.mkdir("data/processed", { recursive: true });

  // Save fixed chunks

  await fs.writeFile(
    "data/processed/fixed_chunks.json",
    JSON.stringify(fixedChunks, null, 2),
    "utf-8",
  );

  // Save paragraph chunks

  await fs.writeFile(
    "data/processed/paragraph_chunks.json",
    JSON.stringify(paragraphChunks, null, 2),
    "utf-8",
  );

  console.log("\n==============================");
  console.log("CHUNKING COMPLETE");
  console.log("==============================");

  console.log(`Fixed-size chunks: ${fixedChunks.length}`);

  console.log(`Paragraph chunks: ${paragraphChunks.length}`);

  console.log("\nSaved to data/processed/");
}

main().catch((error) => {
  console.error("\nERROR:");

  console.error(error);
});
