import fs from "fs/promises";

import { createEmbedding } from "./embeddings.js";

const INPUT_FILE = "data/processed/paragraph_chunks.json";

const OUTPUT_FILE = "data/processed/embedded_paragraph_chunks.json";

const CHECKPOINT_INTERVAL = 25;

async function loadExistingEmbeddings() {
  try {
    const data = await fs.readFile(OUTPUT_FILE, "utf-8");

    return JSON.parse(data);
  } catch {
    return [];
  }
}

async function main() {
  console.log("Loading paragraph chunks...");

  const chunks = JSON.parse(await fs.readFile(INPUT_FILE, "utf-8"));

  console.log(`Total chunks: ${chunks.length}`);

  const embeddedChunks = await loadExistingEmbeddings();

  console.log(`Existing embeddings: ${embeddedChunks.length}`);

  for (let i = embeddedChunks.length; i < chunks.length; i++) {
    console.log(`Embedding ${i + 1}/${chunks.length}`);

    const embedding = await createEmbedding(chunks[i].content);

    embeddedChunks.push({
      ...chunks[i],
      embedding,
    });

    if (embeddedChunks.length % CHECKPOINT_INTERVAL === 0) {
      await fs.writeFile(OUTPUT_FILE, JSON.stringify(embeddedChunks), "utf-8");

      console.log(`💾 Checkpoint: ${embeddedChunks.length}`);
    }
  }

  await fs.writeFile(OUTPUT_FILE, JSON.stringify(embeddedChunks), "utf-8");

  console.log("\n==============================");
  console.log("PARAGRAPH EMBEDDING COMPLETE");
  console.log("==============================");

  console.log(`Embeddings: ${embeddedChunks.length}`);

  console.log(`Saved to: ${OUTPUT_FILE}`);
}

main().catch((error) => {
  console.error("Embedding failed:", error);
});
