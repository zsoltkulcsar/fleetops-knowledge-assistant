# Project knowledge assistant

Ask FleetOps a question and trace the answer back to the spec or decision that supports it.

**Status** · Project brief. Implementation and benchmark results are pending.

## Problem

Engineers and new hires spend time hunting for decisions across specs, ADRs, and tickets. A confident answer without a source forces them to do the same search again.

## Proposed implementation

Ingest FleetOps documentation with stable section links. Combine Postgres full-text search for exact terms with pgvector for paraphrased questions, then rerank the merged candidates. An ASP.NET Core API with Microsoft.Extensions.AI serves a small React chat UI. Answers cite the supporting sections, and the assistant says “not in the docs” when it lacks evidence.

## Evaluation plan

Compare vector search alone against hybrid search with reranking on the same 30-question golden set. Measure recall@5 against labeled source sections and faithfulness against the passages actually cited. Include unanswerable questions to check abstention.

## Stretch goal

Apply per-document access rules before retrieving candidate passages.
