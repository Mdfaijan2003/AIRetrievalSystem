import fs from "fs/promises";
import path from "path";

const OUTPUT_DIR = path.resolve("data/documents");

const API_URL =
  "https://huggingface.co/api/datasets/" +
  "theatticusproject/cuad/tree/main/" +
  "CUAD_v1/full_contract_txt" +
  "?recursive=true";

const BASE_URL =
  "https://huggingface.co/datasets/" + "theatticusproject/cuad/resolve/main/";

const MIN_WORDS = 5000;

// We already have 4 science documents.
// We want at least 6 CUAD contracts.
const REQUIRED_CONTRACTS = 6;

async function getContractFiles() {
  console.log("Fetching CUAD file list...");

  const response = await fetch(API_URL);

  if (!response.ok) {
    throw new Error(`Failed to fetch CUAD file list: ${response.status}`);
  }

  const files = await response.json();

  return files.filter(
    (file) => file.type === "file" && file.path.toLowerCase().endsWith(".txt"),
  );
}

function countWords(text) {
  return text.trim().split(/\s+/).filter(Boolean).length;
}

async function downloadContract(file) {
  const relativePath = file.path;

  const url =
    BASE_URL + relativePath.split("/").map(encodeURIComponent).join("/");

  const response = await fetch(url);

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  const text = await response.text();

  return text;
}

async function main() {
  await fs.mkdir(OUTPUT_DIR, {
    recursive: true,
  });

  const files = await getContractFiles();

  console.log(`Found ${files.length} CUAD TXT files.`);

  let saved = 0;

  // Shuffle so we don't always select the same first contracts.
  files.sort(() => Math.random() - 0.5);

  for (const file of files) {
    if (saved >= REQUIRED_CONTRACTS) {
      break;
    }

    console.log(`\nChecking: ${file.path}`);

    try {
      const text = await downloadContract(file);

      const wordCount = countWords(text);

      console.log(`Words: ${wordCount}`);

      if (wordCount < MIN_WORDS) {
        console.log("Skipped — below 5000 words.");

        continue;
      }

      const originalName = path.basename(file.path, ".txt");

      const safeName = `cuad_${String(saved + 1).padStart(2, "0")}.txt`;

      const outputPath = path.join(OUTPUT_DIR, safeName);

      await fs.writeFile(outputPath, text, "utf-8");

      console.log(`✅ Saved: ${safeName}`);

      saved++;
    } catch (error) {
      console.log(`❌ Failed: ${error.message}`);
    }
  }

  console.log("\n==============================");
  console.log("CUAD DOWNLOAD COMPLETE");
  console.log("==============================");

  console.log(`Contracts saved: ${saved}/${REQUIRED_CONTRACTS}`);

  if (saved < REQUIRED_CONTRACTS) {
    console.log("⚠️ Not enough contracts were downloaded.");
  }
}

main().catch((error) => {
  console.error("\nFatal error:");
  console.error(error);
});
