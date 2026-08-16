import { createEmbedding } from "./embeddings.js";
import { cosineSimilarity } from "./similarity.js";

export async function buildChunkEmbeddings(chunks) {
  const embeddedChunks = [];

  for (let i = 0; i < chunks.length; i++) {
    console.log(`Embedding chunk ${i + 1}/${chunks.length}`);

    const embedding = await createEmbedding(chunks[i].content);

    embeddedChunks.push({
      ...chunks[i],
      embedding,
      chunkIndex: i,
    });
  }

  return embeddedChunks;
}

export async function retrieve(query, embeddedChunks, k = 5) {
  const queryEmbedding = await createEmbedding(query);

  const results = embeddedChunks.map((chunk) => ({
    ...chunk,
    similarity: cosineSimilarity(queryEmbedding, chunk.embedding),
  }));

  results.sort((a, b) => b.similarity - a.similarity);

  return results.slice(0, k);
}
