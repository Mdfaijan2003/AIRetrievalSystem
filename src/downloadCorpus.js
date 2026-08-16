import fs from "fs/promises";
import path from "path";

const documents = [
  {
    id: "moby_dick",
    url: "https://www.gutenberg.org/cache/epub/2701/pg2701.txt",
  },
  {
    id: "pride_and_prejudice",
    url: "https://www.gutenberg.org/cache/epub/1342/pg1342.txt",
  },
  {
    id: "jane_eyre",
    url: "https://www.gutenberg.org/cache/epub/1260/pg1260.txt",
  },
  {
    id: "sherlock_holmes",
    url: "https://www.gutenberg.org/cache/epub/1661/pg1661.txt",
  },
  {
    id: "dracula",
    url: "https://www.gutenberg.org/cache/epub/345/pg345.txt",
  },
  {
    id: "alice_wonderland",
    url: "https://www.gutenberg.org/cache/epub/11/pg11.txt",
  },
  {
    id: "picture_of_dorian_gray",
    url: "https://www.gutenberg.org/cache/epub/174/pg174.txt",
  },
  {
    id: "frankenstein",
    url: "https://www.gutenberg.org/cache/epub/84/pg84.txt",
  },
  {
    id: "great_expectations",
    url: "https://www.gutenberg.org/cache/epub/1400/pg1400.txt",
  },
  {
    id: "tale_of_two_cities",
    url: "https://www.gutenberg.org/cache/epub/98/pg98.txt",
  },
];

const outputDir = path.resolve("data/documents");

await fs.mkdir(outputDir, { recursive: true });

for (const document of documents) {
  console.log(`\nDownloading: ${document.id}`);

  try {
    const response = await fetch(document.url);

    if (!response.ok) {
      throw new Error(`HTTP ${response.status} ${response.statusText}`);
    }

    const text = await response.text();

    const wordCount = text.trim().split(/\s+/).length;

    if (wordCount < 5000) {
      console.log(`SKIPPED: only ${wordCount} words`);
      continue;
    }

    const filePath = path.join(outputDir, `${document.id}.txt`);

    await fs.writeFile(filePath, text, "utf-8");

    console.log(`Saved: ${filePath}`);

    console.log(`Words: ${wordCount}`);
  } catch (error) {
    console.error(`FAILED: ${document.id}`);

    console.error(error.message);
  }
}
