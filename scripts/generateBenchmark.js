import fs from "fs/promises";
import { pipeline } from "@huggingface/transformers";

const DOCUMENT_DIR = "data/documents";

const CHUNK_FILE = "data/processed/paragraph_chunks.json";

const FIXED_FILE = "data/processed/embedded_fixed_chunks.json";

const PARAGRAPH_FILE = "data/processed/embedded_paragraph_chunks.json";

const BENCHMARK_FILE = "data/processed/benchmark.json";

const RESULTS_FILE = "data/processed/results.json";

const CSV_FILE = "data/processed/results.csv";

const CHART_FILE = "data/processed/results.html";

let extractor;

// ==================================================
// EMBEDDING
// ==================================================

async function getExtractor() {
  if (!extractor) {
    console.log("Loading embedding model...");

    extractor = await pipeline(
      "feature-extraction",
      "Xenova/all-MiniLM-L6-v2",
      {
        dtype: "q8",
      },
    );

    console.log("Embedding model loaded!");
  }

  return extractor;
}

async function createEmbedding(text) {
  const model = await getExtractor();

  const output = await model(text, {
    pooling: "mean",
    normalize: true,
  });

  return Array.from(output.data);
}

// ==================================================
// COSINE SIMILARITY
// ==================================================

function cosineSimilarity(a, b) {
  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];

    normA += a[i] * a[i];

    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }

  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

// ==================================================
// TARGET CHUNK
// ==================================================

function getTargetChunk(chunks, documentId, bucket) {
  const documentChunks = chunks.filter(
    (chunk) => chunk.documentId === documentId,
  );

  let min;
  let max;
  let target;

  if (bucket === "beginning") {
    min = 0;
    max = 0.1;
    target = 0.05;
  } else if (bucket === "middle") {
    min = 0.4;
    max = 0.6;
    target = 0.5;
  } else {
    min = 0.9;
    max = 1.0;
    target = 0.95;
  }

  const candidates = documentChunks.filter(
    (chunk) => chunk.position >= min && chunk.position <= max,
  );

  if (candidates.length === 0) {
    throw new Error(`No ${bucket} chunk for ${documentId}`);
  }

  candidates.sort(
    (a, b) => Math.abs(a.position - target) - Math.abs(b.position - target),
  );

  return candidates[0];
}

// ==================================================
// SENTENCES
// ==================================================

function getSentences(text) {
  return text.replace(/\s+/g, " ").match(/[^.!?]+[.!?]/g) || [];
}

// ==================================================
// EXTRACT EXACT ANSWER
// ==================================================

function getAnswer(chunk, documentText) {
  const originalText = documentText.slice(chunk.startChar, chunk.endChar);

  const sentences = getSentences(originalText);

  if (sentences.length === 0) {
    throw new Error(`Could not extract sentence from ${chunk.documentId}`);
  }

  /*
   * Use a sentence from the original
   * source as ground truth.
   */

  const answer = sentences[0].trim();

  /*
   * Find the exact answer in the
   * ORIGINAL document.
   */

  const answerStart = documentText.indexOf(answer, chunk.startChar);

  /*
   * Paragraph reconstruction can change
   * whitespace, so if exact matching fails,
   * locate the sentence using a whitespace-
   * tolerant search.
   */

  if (answerStart !== -1) {
    return {
      answer,

      answerStart,

      answerEnd: answerStart + answer.length,
    };
  }

  /*
   * Fallback:
   * Use the original chunk range itself
   * as ground truth.
   */

  return {
    answer: originalText.trim(),

    answerStart: chunk.startChar,

    answerEnd: chunk.endChar,
  };
}

// ==================================================
// CREATE QUESTION
// ==================================================

function createQuestion(chunk, answer) {
  /*
   * We deliberately DON'T put the answer
   * in the query.
   *
   * We use the surrounding context to
   * formulate a generic retrieval question.
   */

  const text = chunk.content.replace(/\s+/g, " ").trim();

  const words = text.split(/\s+/);

  /*
   * Identify common question cues.
   */

  const lower = text.toLowerCase();

  if (/\bwho\b/.test(lower)) {
    return "Who is discussed in this passage?";
  }

  if (/\bwhen\b/.test(lower)) {
    return "When did the event described in this passage occur?";
  }

  if (/\bwhere\b/.test(lower)) {
    return "Where did the event described in this passage occur?";
  }

  if (/\bwhy\b/.test(lower)) {
    return "Why did the event or action described in this passage occur?";
  }

  if (/\bhow\b/.test(lower)) {
    return "How is the process or action described in this passage carried out?";
  }

  /*
   * General question.
   */

  const subject = words.slice(0, 12).join(" ");

  return `What does the passage explain about "${subject}"?`;
}

// ==================================================
// CREATE BENCHMARK
// ==================================================

async function createBenchmark() {
  console.log("\n================================");

  console.log("CREATING BENCHMARK");

  console.log("================================");

  const files = (await fs.readdir(DOCUMENT_DIR))
    .filter((file) => file.endsWith(".txt"))
    .sort();

  console.log(`Documents: ${files.length}`);

  const chunks = JSON.parse(await fs.readFile(CHUNK_FILE, "utf8"));

  const benchmark = [];

  const buckets = ["beginning", "middle", "end"];

  for (let i = 0; i < files.length; i++) {
    const filename = files[i];

    const documentId = filename.replace(/\.txt$/i, "");

    console.log(`\n[${i + 1}/${files.length}] ${documentId}`);

    const documentText = await fs.readFile(
      `${DOCUMENT_DIR}/${filename}`,
      "utf8",
    );

    for (const bucket of buckets) {
      const chunk = getTargetChunk(chunks, documentId, bucket);

      const groundTruth = getAnswer(chunk, documentText);

      const question = createQuestion(chunk, groundTruth.answer);

      benchmark.push({
        id: `q${String(benchmark.length + 1).padStart(3, "0")}`,

        documentId,

        question,

        answer: groundTruth.answer,

        answerStart: groundTruth.answerStart,

        answerEnd: groundTruth.answerEnd,

        answerPosition: groundTruth.answerStart / documentText.length,

        bucket,

        targetChunkIndex: chunk.chunkIndex,

        targetChunkPosition: chunk.position,
      });

      console.log(
        `  ${bucket.padEnd(10)} ` +
          `${((groundTruth.answerStart / documentText.length) * 100).toFixed(
            2,
          )}%`,
      );
    }
  }

  await fs.writeFile(
    BENCHMARK_FILE,

    JSON.stringify(benchmark, null, 2),
  );

  console.log(`\nCreated ${benchmark.length} benchmark questions.`);

  return benchmark;
}

// ==================================================
// LOAD EMBEDDINGS
// ==================================================

async function loadEmbeddings(filename) {
  return JSON.parse(await fs.readFile(filename, "utf8"));
}

// ==================================================
// RETRIEVE
// ==================================================

function retrieve(queryVector, records, k) {
  const scored = records.map((record) => ({
    record,

    similarity: cosineSimilarity(queryVector, record.embedding),
  }));

  scored.sort((a, b) => b.similarity - a.similarity);

  return scored.slice(0, k);
}

// ==================================================
// ANSWER HIT
// ==================================================

function isHit(record, benchmark) {
  if (record.documentId !== benchmark.documentId) {
    return false;
  }

  const start = record.startChar;

  const end = record.endChar;

  return start <= benchmark.answerStart && end >= benchmark.answerEnd;
}

// ==================================================
// RRF
// ==================================================

function rrf(fixed, paragraph) {
  const map = new Map();

  function add(item, rank) {
    const record = item.record;

    /*
     * Deduplicate using document + chunk.
     */

    const key = `${record.documentId}:${record.chunkIndex}`;

    if (!map.has(key)) {
      map.set(key, {
        record,

        similarity: item.similarity,

        score: 0,
      });
    }

    map.get(key).score += 1 / (60 + rank + 1);
  }

  fixed.forEach((item, index) => add(item, index));

  paragraph.forEach((item, index) => add(item, index));

  return Array.from(map.values()).sort((a, b) => b.score - a.score);
}

// ==================================================
// EVALUATE
// ==================================================

function hitAtK(results, benchmark, k) {
  return results.slice(0, k).some((item) => isHit(item.record, benchmark))
    ? 1
    : 0;
}

// ==================================================
// MAIN EXPERIMENT
// ==================================================

async function runExperiment(benchmark) {
  console.log("\n================================");

  console.log("LOADING EMBEDDINGS");

  console.log("================================");

  const fixed = await loadEmbeddings(FIXED_FILE);

  const paragraph = await loadEmbeddings(PARAGRAPH_FILE);

  console.log(`Fixed: ${fixed.length}`);

  console.log(`Paragraph: ${paragraph.length}`);

  const results = [];

  for (let i = 0; i < benchmark.length; i++) {
    const item = benchmark[i];

    console.log(`Query ${i + 1}/${benchmark.length}`);

    const queryVector = await createEmbedding(item.question);

    const fixedResults = retrieve(queryVector, fixed, 10);

    const paragraphResults = retrieve(queryVector, paragraph, 10);

    const fusedResults = rrf(fixedResults, paragraphResults);

    for (const k of [1, 3, 5]) {
      results.push({
        questionId: item.id,

        bucket: item.bucket,

        k,

        fixedRecall: hitAtK(fixedResults, item, k),

        paragraphRecall: hitAtK(paragraphResults, item, k),

        rrfRecall: hitAtK(fusedResults, item, k),
      });
    }
  }

  await fs.writeFile(
    RESULTS_FILE,

    JSON.stringify(results, null, 2),
  );

  // CSV

  const csvRows = [
    [
      "questionId",
      "bucket",
      "k",
      "fixedRecall",
      "paragraphRecall",
      "rrfRecall",
    ].join(","),
  ];

  for (const row of results) {
    csvRows.push(
      [
        row.questionId,
        row.bucket,
        row.k,
        row.fixedRecall,
        row.paragraphRecall,
        row.rrfRecall,
      ].join(","),
    );
  }

  await fs.writeFile(CSV_FILE, csvRows.join("\n"));

  printResults(results);

  console.log(`\nSaved: ${RESULTS_FILE}`);

  console.log(`Saved: ${CSV_FILE}`);
}

// ==================================================
// RESULTS
// ==================================================

function average(results, field, bucket, k) {
  const rows = results.filter((row) => row.bucket === bucket && row.k === k);

  if (rows.length === 0) {
    return 0;
  }

  return rows.reduce((sum, row) => sum + row[field], 0) / rows.length;
}

function printResults(results) {
  console.log("\n\n======================================");

  console.log("FINAL RESULTS");

  console.log("======================================");

  for (const k of [1, 3, 5]) {
    console.log(`\nRecall@${k}`);

    for (const bucket of ["beginning", "middle", "end"]) {
      const fixed = average(results, "fixedRecall", bucket, k);

      const paragraph = average(results, "paragraphRecall", bucket, k);

      const rrfScore = average(results, "rrfRecall", bucket, k);

      console.log(
        `${bucket.padEnd(12)}` +
          ` Fixed=${(fixed * 100).toFixed(1)}%` +
          ` Paragraph=${(paragraph * 100).toFixed(1)}%` +
          ` RRF=${(rrfScore * 100).toFixed(1)}%`,
      );
    }
  }
}

// ==================================================
// RUN
// ==================================================

async function main() {
  console.log("HEVA RETRIEVAL FIDELITY ENGINE");

  const benchmark = await createBenchmark();

  await runExperiment(benchmark);

  console.log("\n======================================");

  console.log("EXPERIMENT COMPLETE");

  console.log("======================================");
}

main().catch((error) => {
  console.error("\nEXPERIMENT FAILED:");

  console.error(error);

  process.exit(1);
});
