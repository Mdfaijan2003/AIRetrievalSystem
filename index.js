import { loadDocuments } from "./src/documentLoader.js";

import { fixedSizeChunking, paragraphChunking } from "./src/chunking.js";

const documents = await loadDocuments();

console.log(`Loaded ${documents.length} documents.\n`);

const document = documents[0];

console.log("Testing document:");
console.log(document.id);

const fixedChunks = fixedSizeChunking(document, 2000, 400);

const paragraphChunks = paragraphChunking(document, 2500);

console.log("\n==============================");
console.log("FIXED SIZE");
console.log("==============================");

console.log("Chunks:", fixedChunks.length);

console.log(fixedChunks[0]);

console.log("\n==============================");
console.log("PARAGRAPH AWARE");
console.log("==============================");

console.log("Chunks:", paragraphChunks.length);

console.log(paragraphChunks[0]);
