import fs from "fs/promises";
import { pipeline } from "@huggingface/transformers";

const BENCHMARK_FILE = "data/processed/benchmark.json";

const FIXED_FILE = "data/processed/embedded_fixed_chunks.json";

const PARAGRAPH_FILE = "data/processed/embedded_paragraph_chunks.json";

const RESULTS_FILE = "data/processed/final_results.json";

let extractor;

// =====================================================
// EMBEDDING MODEL
// =====================================================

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

// =====================================================
// COSINE SIMILARITY
// =====================================================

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

// =====================================================
// LOAD
// =====================================================

async function loadJSON(file) {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

// =====================================================
// RETRIEVAL
// =====================================================

function retrieve(queryVector, records, k = 10) {
  const scored = records.map((record, index) => ({
    index,

    record,

    similarity: cosineSimilarity(queryVector, record.embedding),
  }));

  scored.sort((a, b) => b.similarity - a.similarity);

  return scored.slice(0, k);
}

// =====================================================
// DOES RESULT CONTAIN THE GROUND TRUTH?
// =====================================================

function containsAnswer(record, benchmark) {
  /*
   * First make sure retrieval returned
   * a chunk from the correct document.
   */

  if (record.documentId !== benchmark.documentId) {
    return false;
  }

  /*
   * Chunk boundaries.
   */

  const chunkStart = Number(record.startChar);

  const chunkEnd = Number(record.endChar);

  /*
   * Ground-truth answer boundaries.
   */

  const answerStart = Number(benchmark.answerStart);

  const answerEnd = Number(benchmark.answerEnd);

  if (
    !Number.isFinite(chunkStart) ||
    !Number.isFinite(chunkEnd) ||
    !Number.isFinite(answerStart) ||
    !Number.isFinite(answerEnd)
  ) {
    return false;
  }

  /*
   * Chunk must contain the COMPLETE answer.
   */

  return chunkStart <= answerStart && chunkEnd >= answerEnd;
}

// =====================================================
// RRF
// =====================================================

function reciprocalRankFusion(fixedResults, paragraphResults) {
  const RRF_K = 60;

  const candidates = [];

  // -----------------------------------------
  // Fixed ranking
  // -----------------------------------------

  fixedResults.forEach((result, rank) => {
    candidates.push({
      source: "fixed",

      rank: rank + 1,

      score: 1 / (RRF_K + rank + 1),

      record: result.record,
    });
  });

  // -----------------------------------------
  // Paragraph ranking
  // -----------------------------------------

  paragraphResults.forEach((result, rank) => {
    candidates.push({
      source: "paragraph",

      rank: rank + 1,

      score: 1 / (RRF_K + rank + 1),

      record: result.record,
    });
  });

  // -----------------------------------------
  // Sort by RRF score
  // -----------------------------------------

  candidates.sort((a, b) => b.score - a.score);

  return candidates;
}

// =====================================================
// HIT @ K
// =====================================================

function hitAtK(results, benchmark, k) {
  return results
    .slice(0, k)
    .some((item) => containsAnswer(item.record, benchmark));
}

// =====================================================
// MAIN
// =====================================================

async function main() {
  console.log("\n==========================================");

  console.log("HEVA FINAL RETRIEVAL EVALUATION");

  console.log("==========================================");

  const benchmark = await loadJSON(BENCHMARK_FILE);

  const fixed = await loadJSON(FIXED_FILE);

  const paragraph = await loadJSON(PARAGRAPH_FILE);

  console.log(`Benchmark questions : ${benchmark.length}`);

  console.log(`Fixed chunks        : ${fixed.length}`);

  console.log(`Paragraph chunks    : ${paragraph.length}`);

  const results = [];

  // ===================================================
  // PROCESS 30 QUESTIONS
  // ===================================================

  for (let i = 0; i < benchmark.length; i++) {
    const item = benchmark[i];

    console.log(`\nQuery ${i + 1}/${benchmark.length}`);

    console.log(`Bucket: ${item.bucket}`);

    console.log(`Q: ${item.question}`);

    /*
     * Embed question.
     */

    const queryVector = await createEmbedding(item.question);

    /*
     * Retrieve top 10.
     */

    const fixedResults = retrieve(queryVector, fixed, 10);

    const paragraphResults = retrieve(queryVector, paragraph, 10);

    /*
     * RRF.
     */

    const fusedResults = reciprocalRankFusion(fixedResults, paragraphResults);

    /*
     * Evaluate K = 1,3,5.
     */

    for (const k of [1, 3, 5]) {
      const fixedHit = hitAtK(fixedResults, item, k);

      const paragraphHit = hitAtK(paragraphResults, item, k);

      const rrfHit = hitAtK(fusedResults, item, k);

      results.push({
        questionId: item.id,

        documentId: item.documentId,

        bucket: item.bucket,

        k,

        fixedHit: fixedHit ? 1 : 0,

        paragraphHit: paragraphHit ? 1 : 0,

        rrfHit: rrfHit ? 1 : 0,
      });
    }

    /*
     * Show top result for debugging.
     */

    console.log(
      `Fixed top similarity: ${fixedResults[0]?.similarity?.toFixed(4)}`,
    );

    console.log(
      `Paragraph top similarity: ${paragraphResults[0]?.similarity?.toFixed(
        4,
      )}`,
    );
  }

  // ===================================================
  // SAVE RAW RESULTS
  // ===================================================

  await fs.writeFile(
    RESULTS_FILE,

    JSON.stringify(results, null, 2),

    "utf8",
  );

  // ===================================================
  // SUMMARY
  // ===================================================

  console.log("\n\n==========================================");

  console.log("FINAL RESULTS");

  console.log("==========================================");

  const buckets = ["beginning", "middle", "end"];

  const methods = [
    {
      name: "Fixed",
      field: "fixedHit",
    },

    {
      name: "Paragraph",
      field: "paragraphHit",
    },

    {
      name: "RRF",
      field: "rrfHit",
    },
  ];

  for (const k of [1, 3, 5]) {
    console.log(`\n========== Recall@${k} ==========`);

    for (const bucket of buckets) {
      const bucketResults = results.filter(
        (row) => row.k === k && row.bucket === bucket,
      );

      const values = {};

      for (const method of methods) {
        const sum = bucketResults.reduce(
          (total, row) => total + row[method.field],
          0,
        );

        values[method.name] = sum / bucketResults.length;
      }

      console.log(
        bucket.padEnd(12) +
          ` Fixed=${(values.Fixed * 100).toFixed(1)}%` +
          ` Paragraph=${(values.Paragraph * 100).toFixed(1)}%` +
          ` RRF=${(values.RRF * 100).toFixed(1)}%`,
      );
    }
  }

  // ===================================================
  // OVERALL
  // ===================================================

  console.log("\n========== OVERALL ==========");

  for (const k of [1, 3, 5]) {
    const rows = results.filter((row) => row.k === k);

    const fixed =
      rows.reduce((sum, row) => sum + row.fixedHit, 0) / rows.length;

    const paragraph =
      rows.reduce((sum, row) => sum + row.paragraphHit, 0) / rows.length;

    const rrf = rows.reduce((sum, row) => sum + row.rrfHit, 0) / rows.length;

    console.log(
      `Recall@${k}` +
        ` Fixed=${(fixed * 100).toFixed(1)}%` +
        ` Paragraph=${(paragraph * 100).toFixed(1)}%` +
        ` RRF=${(rrf * 100).toFixed(1)}%`,
    );
  }

  console.log("\n==========================================");

  console.log("EVALUATION COMPLETE");

  console.log("==========================================");

  console.log(`Saved: ${RESULTS_FILE}`);
}

main().catch((error) => {
  console.error("\n==========================================");

  console.error("EVALUATION FAILED");

  console.error("==========================================");

  console.error(error);

  process.exit(1);
});
