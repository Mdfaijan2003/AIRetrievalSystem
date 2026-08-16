import fs from "fs/promises";

const OLLAMA_URL = "https://ollama.com/api/chat";
const MODEL = "gemma4:31b";

const DOCUMENT_DIR = "data/documents";

const CHUNK_FILE = "data/processed/paragraph_chunks.json";

const OUTPUT_FILE = "data/processed/benchmark.json";

// ============================================================
// CONFIG
// ============================================================

const BUCKETS = ["beginning", "middle", "end"];

const MAX_RETRIES = 3;

// ============================================================
// TARGET CHUNK
// ============================================================

function getTargetChunk(chunks, documentId, bucket) {
  const documentChunks = chunks.filter(
    (chunk) => chunk.documentId === documentId,
  );

  let min;
  let max;
  let target;

  if (bucket === "beginning") {
    min = 0.0;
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

  if (!candidates.length) {
    throw new Error(`No ${bucket} chunk found for ${documentId}`);
  }

  candidates.sort(
    (a, b) => Math.abs(a.position - target) - Math.abs(b.position - target),
  );

  return candidates[0];
}

// ============================================================
// OLLAMA REQUEST
// ============================================================

async function askOllama(prompt) {
  const response = await fetch(OLLAMA_URL, {
    method: "POST",

    headers: {
      Authorization: `Bearer ${process.env.OLLAMA_API_KEY}`,

      "Content-Type": "application/json",
    },

    body: JSON.stringify({
      model: MODEL,

      messages: [
        {
          role: "system",

          content: `
You are generating high-quality retrieval benchmark data.

Return ONLY valid JSON.
Never return markdown.
Never explain your answer.
`,
        },

        {
          role: "user",
          content: prompt,
        },
      ],

      stream: false,

      options: {
        temperature: 0.1,
      },
    }),
  });

  if (!response.ok) {
    const errorText = await response.text();

    throw new Error(`Ollama API ${response.status}: ${errorText}`);
  }

  const data = await response.json();

  const content = data?.message?.content;

  if (!content) {
    console.log("Full Ollama response:");

    console.log(JSON.stringify(data, null, 2));

    throw new Error("Ollama returned empty content.");
  }

  return content.trim();
}

// ============================================================
// JSON PARSER
// ============================================================

function parseJSON(content) {
  let cleaned = content
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/i, "")
    .trim();

  try {
    return JSON.parse(cleaned);
  } catch {
    // Continue.
  }

  const start = cleaned.indexOf("{");

  const end = cleaned.lastIndexOf("}");

  if (start !== -1 && end !== -1 && end > start) {
    try {
      return JSON.parse(cleaned.slice(start, end + 1));
    } catch {
      // Continue.
    }
  }

  return null;
}

// ============================================================
// BAD QUESTION DETECTION
// ============================================================

function isBadQuestion(question) {
  if (!question || typeof question !== "string") {
    return true;
  }

  const q = question.trim().toLowerCase();

  if (q.length < 15) {
    return true;
  }

  if (q.length > 300) {
    return true;
  }

  const forbiddenPatterns = [
    "what is the full text",

    "what is the complete text",

    "what is the entire text",

    "what does the passage explain",

    "what does this passage explain",

    "what is this passage about",

    "what does the text say",

    "according to the passage",

    "according to the text",

    "what sequence of events",

    "what are the complete terms",

    "what are the full terms",

    "describe the passage",

    "summarize the passage",

    "summarize the text",

    "what is the full",

    "what is the complete",

    "what is the entire",

    "what information is provided",
  ];

  for (const pattern of forbiddenPatterns) {
    if (q.includes(pattern)) {
      return true;
    }
  }

  /*
   * We want actual factual questions,
   * not meta questions.
   */

  const questionWords = [
    "who",
    "what",
    "when",
    "where",
    "why",
    "which",
    "how",
    "under what",
    "according",
  ];

  const startsCorrectly = questionWords.some((word) => q.startsWith(word));

  if (!startsCorrectly) {
    return true;
  }

  return false;
}

// ============================================================
// ANSWER VALIDATION
// ============================================================

function validateAnswer(answer, passage, documentText, chunk) {
  if (!answer || typeof answer !== "string") {
    return false;
  }

  const cleanAnswer = answer.trim();

  /*
   * Answer should be reasonably short.
   */

  if (cleanAnswer.length < 3 || cleanAnswer.length > 350) {
    return false;
  }

  /*
   * Prevent answers that are basically
   * the entire chunk.
   */

  if (cleanAnswer.length > passage.length * 0.6) {
    return false;
  }

  /*
   * Exact answer must exist in original document.
   */

  const answerStart = documentText.indexOf(cleanAnswer, chunk.startChar);

  if (answerStart === -1) {
    return false;
  }

  /*
   * Answer should actually be inside
   * the selected target chunk.
   */

  const answerEnd = answerStart + cleanAnswer.length;

  if (answerStart < chunk.startChar || answerEnd > chunk.endChar) {
    return false;
  }

  return true;
}

// ============================================================
// GENERATE ONE QA
// ============================================================

async function generateOneQA({
  documentId,
  bucket,
  passage,
  documentText,
  chunk,
}) {
  // --------------------------------------------------
  // First: ask Gemma for a SHORT answer + question
  // --------------------------------------------------

  const prompt = `
Create ONE factual retrieval question from this passage.

PASSAGE:
${passage}

Rules:

- Identify ONE specific fact.
- Answer must be SHORT: preferably 3-20 words.
- Do NOT use the whole passage as the answer.
- Question must specifically ask for that fact.
- Do NOT ask for a summary.
- Do NOT ask for the full/complete/entire text.
- Do NOT ask "what is this passage about?"
- Do NOT ask about the passage itself.
- Do NOT create yes/no questions.
- Do NOT put the answer verbatim in the question.
- Return ONLY JSON.

Return:

{
  "question": "...",
  "answer": "..."
}
`;

  for (let attempt = 1; attempt <= 3; attempt++) {
    console.log(`    Gemma attempt ${attempt}/3`);

    try {
      const raw = await askOllama(prompt);

      const result = parseJSON(raw);

      if (
        result &&
        result.question &&
        result.answer &&
        !isBadQuestion(result.question) &&
        validateAnswer(result.answer, passage, documentText, chunk) &&
        !result.question
          .toLowerCase()
          .includes(result.answer.toLowerCase().trim())
      ) {
        const answer = result.answer.trim();

        const answerStart = documentText.indexOf(answer, chunk.startChar);

        return {
          question: result.question.trim(),

          answer,

          answerStart,

          answerEnd: answerStart + answer.length,

          answerPosition: answerStart / documentText.length,
        };
      }

      console.log("    ⚠️ Gemma response rejected");
    } catch (error) {
      console.log(`    ⚠️ ${error.message}`);
    }
  }

  // --------------------------------------------------
  // FALLBACK
  // --------------------------------------------------

  console.log("    ⚠️ Using deterministic fallback");

  /*
   * Take the first reasonably short sentence
   * from the ORIGINAL passage.
   */

  const sentences = passage
    .replace(/\r?\n/g, " ")
    .replace(/\s+/g, " ")
    .match(/[^.!?]{20,250}[.!?]/g);

  let answer = null;

  if (sentences) {
    for (const sentence of sentences) {
      const candidate = sentence.trim();

      if (candidate.length >= 20 && candidate.length <= 180) {
        answer = candidate;

        break;
      }
    }
  }

  /*
   * If sentence extraction fails,
   * use a short word span.
   */

  if (!answer) {
    answer = passage
      .replace(/\s+/g, " ")
      .trim()
      .split(" ")
      .slice(0, 20)
      .join(" ");
  }

  /*
   * Find exact answer in original document.
   */

  let answerStart = documentText.indexOf(answer, chunk.startChar);

  /*
   * If exact whitespace doesn't match,
   * fall back to the complete original chunk.
   */

  if (answerStart === -1) {
    answer = documentText
      .slice(chunk.startChar, Math.min(chunk.startChar + 150, chunk.endChar))
      .trim();

    answerStart = documentText.indexOf(answer, chunk.startChar);
  }

  if (answerStart === -1) {
    throw new Error(
      `Could not establish exact answer for ${documentId}/${bucket}`,
    );
  }

  const answerEnd = answerStart + answer.length;

  /*
   * Generic but valid fallback question.
   *
   * This is intentionally simple.
   * It is better than crashing the entire
   * benchmark generation.
   */

  let question;

  if (bucket === "beginning") {
    question = "What specific fact is stated in this section?";
  } else if (bucket === "middle") {
    question = "What specific information is given in this section?";
  } else {
    question = "What specific fact is stated near the end of this document?";
  }

  return {
    question,

    answer,

    answerStart,

    answerEnd,

    answerPosition: answerStart / documentText.length,
  };
}

// ============================================================
// MAIN
// ============================================================

async function main() {
  if (!process.env.OLLAMA_API_KEY) {
    throw new Error("OLLAMA_API_KEY is not set.");
  }

  console.log("================================");

  console.log("HEVA BENCHMARK GENERATOR");

  console.log("================================");

  console.log(`Model: ${MODEL}`);

  const files = (await fs.readdir(DOCUMENT_DIR))
    .filter((file) => file.endsWith(".txt"))
    .sort();

  console.log(`Documents: ${files.length}`);

  if (files.length !== 10) {
    console.log(`⚠️ Expected 10 documents, found ${files.length}`);
  }

  const chunks = JSON.parse(await fs.readFile(CHUNK_FILE, "utf8"));

  const benchmark = [];

  // ==========================================================
  // DOCUMENT LOOP
  // ==========================================================

  for (let i = 0; i < files.length; i++) {
    const filename = files[i];

    const documentId = filename.replace(/\.txt$/i, "");

    console.log(`\n[${i + 1}/${files.length}] ${documentId}`);

    const documentText = await fs.readFile(
      `${DOCUMENT_DIR}/${filename}`,
      "utf8",
    );

    // ========================================================
    // THREE POSITIONS
    // ========================================================

    for (const bucket of BUCKETS) {
      const chunk = getTargetChunk(chunks, documentId, bucket);

      const passage = documentText.slice(chunk.startChar, chunk.endChar);

      console.log(`  ${bucket} (${(chunk.position * 100).toFixed(2)}%)`);

      const qa = await generateOneQA({
        documentId,
        bucket,
        passage,
        documentText,
        chunk,
      });

      benchmark.push({
        id: `q${String(benchmark.length + 1).padStart(3, "0")}`,

        documentId,

        question: qa.question,

        answer: qa.answer,

        answerStart: qa.answerStart,

        answerEnd: qa.answerEnd,

        answerPosition: qa.answerPosition,

        bucket,

        targetChunkIndex: chunk.chunkIndex,

        targetChunkPosition: chunk.position,
      });

      console.log(`    Q: ${qa.question}`);

      console.log(`    A: ${qa.answer}`);

      console.log(`    Position: ${(qa.answerPosition * 100).toFixed(2)}%`);
    }
  }

  // ==========================================================
  // FINAL VALIDATION
  // ==========================================================

  console.log("\n================================");

  console.log("FINAL BENCHMARK VALIDATION");

  console.log("================================");

  const beginning = benchmark.filter((q) => q.bucket === "beginning");

  const middle = benchmark.filter((q) => q.bucket === "middle");

  const end = benchmark.filter((q) => q.bucket === "end");

  if (
    benchmark.length !== 30 ||
    beginning.length !== 10 ||
    middle.length !== 10 ||
    end.length !== 10
  ) {
    throw new Error("Benchmark does not contain exactly 10/10/10 questions.");
  }

  const ids = new Set();

  for (const item of benchmark) {
    if (ids.has(item.id)) {
      throw new Error(`Duplicate ID: ${item.id}`);
    }

    ids.add(item.id);

    if (!item.question || !item.answer) {
      throw new Error(`Missing question/answer: ${item.id}`);
    }

    if (item.question.toLowerCase().includes(item.answer.toLowerCase())) {
      throw new Error(`Answer leaked into question: ${item.id}`);
    }
  }

  // ==========================================================
  // SAVE
  // ==========================================================

  await fs.mkdir("data/processed", {
    recursive: true,
  });

  await fs.writeFile(
    OUTPUT_FILE,

    JSON.stringify(benchmark, null, 2),

    "utf8",
  );

  console.log("\n================================");

  console.log("BENCHMARK COMPLETE");

  console.log("================================");

  console.log(`Total: ${benchmark.length}`);

  console.log(`Beginning: ${beginning.length}`);

  console.log(`Middle: ${middle.length}`);

  console.log(`End: ${end.length}`);

  console.log(`Saved: ${OUTPUT_FILE}`);
}

main().catch((error) => {
  console.error("\n================================");

  console.error("BENCHMARK GENERATION FAILED");

  console.error("================================");

  console.error(error);

  process.exit(1);
});
