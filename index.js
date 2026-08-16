import fs from "fs/promises";
import readline from "readline";

import { createEmbedding } from "./src/embeddings.js";

const FIXED_FILE = "data/processed/embedded_fixed_chunks.json";

const PARAGRAPH_FILE = "data/processed/embedded_paragraph_chunks.json";

const TOP_K = 5;
const RRF_K = 60;

// ============================================
// HELPERS
// ============================================

function getText(chunk) {
  return chunk.content ?? chunk.text ?? "";
}

function getDocumentId(chunk) {
  return chunk.documentId ?? chunk.document ?? "unknown";
}

function getChunkIndex(chunk) {
  return chunk.chunkIndex ?? chunk.index ?? 0;
}

function getPosition(chunk) {
  if (typeof chunk.position === "number") {
    return chunk.position;
  }

  if (
    typeof chunk.startChar === "number" &&
    typeof chunk.documentLength === "number" &&
    chunk.documentLength > 0
  ) {
    return chunk.startChar / chunk.documentLength;
  }

  return null;
}

// ============================================
// COSINE SIMILARITY
// ============================================

function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  const length = Math.min(a.length, b.length);

  for (let i = 0; i < length; i++) {
    dot += a[i] * b[i];

    normA += a[i] * a[i];

    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// ============================================
// NORMAL RETRIEVAL
// ============================================

function retrieve(queryEmbedding, chunks, topK) {
  return chunks
    .map((chunk) => {
      const embedding = chunk.embedding;

      const similarity = cosineSimilarity(queryEmbedding, embedding);

      return {
        chunk,
        similarity,
      };
    })
    .sort((a, b) => b.similarity - a.similarity)
    .slice(0, topK);
}

// ============================================
// RRF
// ============================================

function reciprocalRankFusion(fixedResults, paragraphResults) {
  const candidates = [];

  fixedResults.forEach((result, index) => {
    candidates.push({
      source: "fixed",

      rank: index + 1,

      rrfScore: 1 / (RRF_K + index + 1),

      chunk: result.chunk,

      similarity: result.similarity,
    });
  });

  paragraphResults.forEach((result, index) => {
    candidates.push({
      source: "paragraph",

      rank: index + 1,

      rrfScore: 1 / (RRF_K + index + 1),

      chunk: result.chunk,

      similarity: result.similarity,
    });
  });

  return candidates.sort((a, b) => b.rrfScore - a.rrfScore).slice(0, TOP_K);
}

// ============================================
// DISPLAY
// ============================================

function displayResults(title, results, debug = false) {
  console.log(`\n================================`);

  console.log(title);

  console.log(`================================`);

  results.forEach((result, index) => {
    const chunk = result.chunk;

    const position = getPosition(chunk);

    console.log(`\n#${index + 1}`);

    console.log(`Document   : ${getDocumentId(chunk)}`);

    console.log(`Chunk      : ${getChunkIndex(chunk)}`);

    if (position !== null) {
      console.log(`Position   : ${(position * 100).toFixed(2)}%`);
    }

    console.log(`Similarity : ${result.similarity.toFixed(4)}`);

    if (result.rrfScore !== undefined) {
      console.log(`RRF Score  : ${result.rrfScore.toFixed(6)}`);

      console.log(`Source     : ${result.source}`);
    }

    console.log(
      `Text       : ${getText(chunk)
        .replace(/\s+/g, " ")
        .slice(0, debug ? 1000 : 400)}...`,
    );
  });
}

// ============================================
// LOAD DATA
// ============================================

async function loadData() {
  console.log("\nLoading retrieval index...");

  const fixed = JSON.parse(await fs.readFile(FIXED_FILE, "utf8"));

  const paragraph = JSON.parse(await fs.readFile(PARAGRAPH_FILE, "utf8"));

  console.log(`Fixed chunks     : ${fixed.length}`);

  console.log(`Paragraph chunks : ${paragraph.length}`);

  return {
    fixed,
    paragraph,
  };
}

// ============================================
// QUERY
// ============================================

async function answerQuery(query, data, debug) {
  console.log("\nCreating query embedding...");

  const queryEmbedding = await createEmbedding(query);

  console.log("Running fixed-size retrieval...");

  const fixedResults = retrieve(queryEmbedding, data.fixed, TOP_K);

  console.log("Running paragraph retrieval...");

  const paragraphResults = retrieve(queryEmbedding, data.paragraph, TOP_K);

  console.log("Running RRF...");

  const rrfResults = reciprocalRankFusion(fixedResults, paragraphResults);

  displayResults("FIXED-SIZE RETRIEVAL", fixedResults, debug);

  displayResults("PARAGRAPH-AWARE RETRIEVAL", paragraphResults, debug);

  displayResults("RRF RETRIEVAL", rrfResults, debug);
}

// ============================================
// CLI
// ============================================

async function main() {
  console.log(`
========================================
      HEVA RETRIEVAL FIDELITY ENGINE
========================================
`);

  const data = await loadData();

  const debug = process.argv.includes("--debug");

  if (debug) {
    console.log("\nDEBUG MODE: ON");
  }

  const rl = readline.createInterface({
    input: process.stdin,
    output: process.stdout,
  });

  console.log("\nType your question.");

  console.log("Type 'exit' to quit.\n");

  const askQuestion = () => {
    rl.question("Query: ", async (query) => {
      query = query.trim();

      if (query.toLowerCase() === "exit") {
        rl.close();

        return;
      }

      if (!query) {
        console.log("Please enter a question.");

        askQuestion();

        return;
      }

      try {
        await answerQuery(query, data, debug);
      } catch (error) {
        console.error("\nQuery failed:");

        console.error(error.message);
      }

      console.log();

      askQuestion();
    });
  };

  askQuestion();
}

main().catch((error) => {
  console.error("\nHEVA CLI failed:");

  console.error(error);

  process.exit(1);
});
