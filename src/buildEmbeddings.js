import fs from "fs/promises";

import { createEmbedding } from "./embeddings.js";

const INPUT_FILE = "data/processed/fixed_chunks.json";

const OUTPUT_FILE = "data/processed/embedded_fixed_chunks.json";

const CHECKPOINT_INTERVAL = 25;

async function loadExistingEmbeddings() {
  try {
    const data = await fs.readFile(OUTPUT_FILE, "utf-8");

    const embeddings = JSON.parse(data);

    console.log(`Found existing cache: ${embeddings.length} embeddings`);

    return embeddings;
  } catch {
    console.log("No existing embedding cache found.");

    return [];
  }
}

async function main() {
  console.log("Loading chunks...");

  const chunks = JSON.parse(await fs.readFile(INPUT_FILE, "utf-8"));

  console.log(`Total chunks: ${chunks.length}`);

  const embeddedChunks = await loadExistingEmbeddings();

  if (embeddedChunks.length >= chunks.length) {
    console.log("\nAll embeddings already exist.");

    return;
  }

  console.log(`\nStarting from chunk ${embeddedChunks.length + 1}...`);

  for (let i = embeddedChunks.length; i < chunks.length; i++) {
    const chunk = chunks[i];

    console.log(`Embedding ${i + 1}/${chunks.length}`);

    const embedding = await createEmbedding(chunk.content);

    embeddedChunks.push({
      ...chunk,
      embedding,
    });

    // Save progress periodically
    if (embeddedChunks.length % CHECKPOINT_INTERVAL === 0) {
      await fs.writeFile(OUTPUT_FILE, JSON.stringify(embeddedChunks), "utf-8");

      console.log(`💾 Checkpoint saved: ${embeddedChunks.length}`);
    }
  }

  // Final save
  await fs.writeFile(OUTPUT_FILE, JSON.stringify(embeddedChunks), "utf-8");

  console.log("\n==============================");

  console.log("EMBEDDING COMPLETE");

  console.log("==============================");

  console.log(`Embeddings created: ${embeddedChunks.length}`);

  console.log(`Saved to: ${OUTPUT_FILE}`);
}

main().catch((error) => {
  console.error("\nEmbedding process failed:");

  console.error(error);
});
