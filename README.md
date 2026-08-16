# HEVA Retrieval Fidelity Engine

A JavaScript retrieval experiment designed to investigate position-dependent retrieval quality in long documents and evaluate mitigation strategies for the Lost-in-the-Middle problem.

## 1. Problem

This project evaluates whether retrieval quality changes when the relevant answer occurs near the beginning (~5%), middle (~50%), or end (~95%) of a long document.

It compares fixed-size chunking, paragraph-aware chunking, and Reciprocal Rank Fusion (RRF).

## 2. Architecture

```text
Long Documents
      |
      v
Fixed-size + Paragraph-aware chunking
      |
      v
MiniLM embeddings (384 dimensions)
      |
      v
Cosine similarity
      |
      v
Top-K retrieval
      |
      +------------------+
      |                  |
      v                  v
Fixed ranking    Paragraph ranking
      |                  |
      +--------+---------+
               |
               v
              RRF
               |
               v
       Recall@1 / @3 / @5
               |
               v
    Beginning / Middle / End
```

## 3. Corpus

The benchmark contains 10 documents, each with more than 5,000 words.

The benchmark contains:
- 10 beginning-position questions
- 10 middle-position questions
- 10 end-position questions
- 30 questions total

Processed benchmark data is stored in `data/processed/benchmark.json`.

## 4. Chunking Strategies

### Fixed-size chunking

Documents are divided into fixed-size chunks with overlap. This provides the baseline retrieval strategy.

### Paragraph-aware chunking

Documents are split while preserving paragraph boundaries as much as possible, producing more semantically coherent retrieval units.

## 5. Embeddings

The project uses `Xenova/all-MiniLM-L6-v2` through `@huggingface/transformers`.

Embedding dimension: **384**.

Embeddings are mean-pooled and normalized.

## 6. Cosine Similarity

Cosine similarity is implemented directly in `src/similarity.js`.

```text
cosine(A,B) = (A · B) / (||A|| × ||B||)
```

The implementation explicitly calculates the dot product and both vector magnitudes. No vector database or pre-built retrieval pipeline is used.

## 7. Retrieval

For every query:

1. Create the query embedding.
2. Calculate cosine similarity against every stored chunk.
3. Sort results by similarity.
4. Return Top-K results.

Evaluation uses Recall@1, Recall@3, and Recall@5.

## 8. Benchmark

Each document contributes three questions whose answers are located around:

```text
Beginning  ~5%
Middle     ~50%
End        ~95%
```

The benchmark generator verifies that generated answers occur in the source document.

## 9. Mitigation: Reciprocal Rank Fusion

RRF combines the ranked results from fixed-size and paragraph-aware retrieval.

For rank `r`:

```text
RRF score = 1 / (60 + r)
```

The resulting candidates are ranked by RRF score.

## 10. Results

### Overall Recall

| Metric | Fixed | Paragraph | RRF |
|---|---:|---:|---:|
| Recall@1 | 10.0% | 6.7% | 10.0% |
| Recall@3 | 20.0% | 16.7% | 20.0% |
| Recall@5 | 23.3% | 20.0% | 23.3% |


### Recall@5 by Answer Position

![Recall@5 by Answer Position](data/results/recall_at5_by_position.png)

### Recall@5 by position

| Position | Fixed | Paragraph | RRF |
|---|---:|---:|---:|
| Beginning | 40% | 40% | 30% |
| Middle | 10% | 20% | 20% |
| End | 20% | 0% | 20% |

## 11. Findings

The benchmark shows clear position-dependent variation in retrieval performance.

For fixed-size retrieval at Recall@5:

- Beginning: 40%
- Middle: 10%
- End: 20%

The middle bucket therefore performed substantially worse than the beginning bucket in this benchmark.

Paragraph-aware chunking improved middle Recall@5 from 10% to 20%, but its end Recall@5 was 0%.

RRF achieved 20% middle Recall@5, but did not improve overall Recall@5 over fixed-size retrieval (23.3% for both).

Therefore, this experiment does not claim that RRF universally solves Lost-in-the-Middle. It demonstrates positional retrieval variation and empirically evaluates mitigation strategies.

## 12. Limitations

- 10 documents and 30 benchmark questions provide limited statistical power.
- Each document contributes one question per position bucket.
- Documents have different structures and writing styles.
- RRF did not improve overall Recall@K in this benchmark.
- The evaluation measures retrieval of the target evidence, not final answer-generation quality.

A larger benchmark with more questions, more documents, and multiple query formulations would provide stronger evidence.

## 13. Project Structure

```text
heva-retrieval/
├── data/
│   ├── documents/
│   └── processed/
│       ├── fixed_chunks.json
│       ├── paragraph_chunks.json
│       ├── embedded_fixed_chunks.json
│       ├── embedded_paragraph_chunks.json
│       ├── benchmark.json
│       ├── results.json
│       └── results.csv
├── scripts/
├── src/
│   ├── documentLoader.js
│   ├── chunking.js
│   ├── embeddings.js
│   ├── similarity.js
│   └── retriever.js
├── index.js
├── package.json
├── package-lock.json
├── .gitignore
└── .env
```

## 14. CLI

Start the interactive retrieval CLI:

```bash
node index.js
```

Example:

```text
Query: What is the definition of BUR?
```

The CLI displays:

- retrieved document
- chunk index
- source position
- cosine similarity
- retrieved text
- RRF score and retrieval source

Debug mode:

```bash
node index.js --debug
```

## 15. Reproducing the Experiment

Generate the benchmark:

```bash
node scripts/generateBenchmark.js
```

Run evaluation:

```bash
node scripts/evaluate.js
```

Results are written to:

```text
data/processed/results.json
data/processed/results.csv
```

## 16. Security

Store API keys in `.env` and never commit `.env` to source control.

Recommended `.gitignore`:

```text
node_modules/
.env
```

## 17. Summary

HEVA Retrieval Fidelity Engine loads long documents, creates two chunk representations, generates semantic embeddings, performs cosine-similarity retrieval, evaluates a position-controlled 30-question benchmark, and tests RRF as a retrieval mitigation.

The central finding is that retrieval quality varies by answer position in this benchmark, with the middle bucket showing a substantial drop relative to the beginning under fixed-size retrieval.
