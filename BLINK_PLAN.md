# Blink 2.0 implementation plan

## Baseline and objectives

Blink currently ranks current in-memory tracker records with keyword matches, overdue reviews and linked interview context. The existing browser UI calls `assistantResults` synchronously and opens records through `sourceLink`. Practice and application lists are owner-scoped by the server. Demo records live in a separate localStorage key. The current system has no vector index, model, conversation persistence or LangGraph. A local uncommitted change improves unmatched-topic handling and must be preserved.

Deliver an opt-in, on-device assistant in increments. Standard mode remains free, immediate, and operational without model downloads. The first increment adds a field-aware source adapter and BM25 search, keeping authoritative records and citation links in the current workspace. Model downloads require explicit consent and private data never goes to a model host.

## Architecture

```mermaid
flowchart LR
    W[Owned in-memory workspace] --> A[Field-aware document adapter]
    A --> K[BM25 retrieval]
    A --> V[Optional worker embeddings and scoped index]
    Q[Question and selected round] --> G[Bounded LangGraph workflow]
    K --> G
    V --> G
    G --> M[Optional on-device generation]
    G --> F[Deterministic response]
    M --> C[Validate citations]
    F --> C
    C --> U[Source links and proposed actions]
```

```mermaid
flowchart TD
    I[Validate input] --> R[Resolve context and filters]
    R --> X[Structured metrics]
    X --> L[Lexical retrieval]
    L --> S{Semantic mode enabled?}
    S -->|yes| E[Worker embedding retrieval]
    S -->|no| H[Rank evidence]
    E --> H
    H --> J{Evidence sufficient?}
    J -->|no, first attempt| Q[Rewrite once] --> L
    J -->|no| F[Explain missing evidence]
    J -->|yes| P[Prepare bounded context]
    P --> O{Local model ready?}
    O -->|no| F
    O -->|yes| G[Generate locally] --> C[Validate citations]
    C --> Z[Finalize]
    F --> Z
```

## Milestones

- [ ] Foundation. Create source documents for problem facts, notes, reviews, applications, interview rounds and sheets. Chunk fields without merging unrelated records. Score lexical evidence using BM25. Return only currently accessible record IDs and preserve current deep links. Add deterministic tests and account-isolation cases.
- [ ] Graph prototype. Bundle actual `@langchain/langgraph` StateGraph for a browser worker with esbuild. Verify browser execution, cancellation, bounded retries and structured metric routing before integrating. Keep dependencies lazy and the existing static server functional.
- [ ] Semantic mode. Evaluate `@huggingface/transformers` with `Xenova/all-MiniLM-L6-v2` at revision `5356e92506bd45bf15c2295d5c8e19b5bc7abf94`, Apache-2.0. Verify quantization, 384-dimensional outputs, runtime assets, hardware and license before release. With consent, run inference in a worker, scope IndexedDB by identity, reuse content hashes and purge on account change or deletion.
- [ ] Hybrid retrieval. Evaluate BM25, vector similarity and reciprocal-rank fusion against at least 50 labeled synthetic queries. Target recall@5 of 90% with zero cross-account leaks and verified citation resolution.
- [ ] Optional local generation. Evaluate WebLLM and a supported, explicitly identified licensed model on WebGPU. Obtain explicit model-download consent with actual size. Validate citation IDs, reject unsupported claims, bound context, and retain deterministic fallback. Verify real generation before calling this RAG.
- [ ] Workflows. Implement daily briefing, a time-budgeted study planner, interview prep, weakness reports and job-description evidence. Add proposed actions only with explicit confirmation, ownership checks and concurrency-safe writes.
- [ ] Later workflows. Add similarity, mistake notebook, mock interviews, flashcards, application intelligence, follow-up drafts and retrospectives with evidence and explicit save actions.
- [ ] Product and privacy. Add source category controls, context, conversations, stop and retry, model status, deletion controls and mobile/keyboard support. Disable tracing and avoid logging private content. Never include authentication tokens in graph state.
- [ ] Verification. Test accounts, updates, deletes, prompt injection, stale citations, cancellation, quotas, failed downloads and reduced motion. Benchmark 100, 1,000 and 5,000 synthetic records and report hardware, latency and memory. Test signed-in and demo workflows and model failure fallback.

## Security and lifecycle

Treat user-supplied notes and job descriptions as untrusted content. Index only fields selected for Blink, keep embeddings and conversations separate from MongoDB records, and never send personal records to model download hosts. Derived state must be scoped by account and erased on logout, switching accounts or deletion. Revalidate sources and record revisions before presenting citations or applying approved changes. Cancel stale work when the workspace changes. Loading a model or storing private derived data is opt-in.

## Cost and dependencies

No paid API, subscription, cloud inference or additional database is required. LangGraph and LangChain are planned as local JavaScript dependencies. Transformers.js provides browser WASM and optional WebGPU inference. WebLLM executes in the browser with WebGPU. Downloads, model size, model license and memory requirements must be verified before consent is requested; they are not yet measured.

References: [LangGraph StateGraph](https://langchain-ai.github.io/langgraphjs/reference/classes/langgraph.StateGraph.html), [Transformers.js model](https://huggingface.co/Xenova/all-MiniLM-L6-v2/blob/5356e92506bd45bf15c2295d5c8e19b5bc7abf94/README.md), [WebLLM](https://github.com/mlc-ai/web-llm).

## Acceptance and current status

Standard retrieval must work without any model or paid service, give honest no-evidence responses and cite only records in the active workspace. Existing demo, search, edit and persistence behavior must remain intact. Semantic mode requires a real local embedding and retrieval test. Generative mode requires a real local model smoke test consuming retrieved evidence with valid citations. Do not mark these modes complete based only on mock adapters.

Initial implementation begins with the foundation and leaves the existing session and data storage intact.

## Implementation progress

- Standard-mode field-aware in-memory BM25 and a real two-node LangGraph worker are implemented. The worker validates and retrieves; structured metrics, rewrite routing and the full requested graph are pending. The existing deterministic composer remains active and falls back to direct BM25 if the worker fails.
- Optional semantic mode runs the pinned MiniLM q8 model in a separate browser worker after explicit user activation. Cosine scores are fused with lexical ranking. It uses at most 150 field chunks, recomputes them each query and stores embeddings in memory only. Incremental IndexedDB storage, category permissions, model removal controls, progress accounting and broad retrieval evaluation remain open. Model and runtime assets use the browser's standard caches.
- A WebLLM worker prototype loaded Qwen2.5-0.5B-Instruct-q4f16_1-MLC and generated text locally. Its sample answer omitted its requested citation and introduced unsupported claims. Generation is not enabled in the UI until grounding and citation validation pass. The requested generative RAG, conversation, action system and advanced workflows remain unimplemented.
- Seven automated tests passed against disposable MongoDB, including owner-scoping and stale edit checks. Five unit tests passed without the database; two integration tests skip without DEVTRACK_TEST_URL. A browser verified the actual graph worker, semantic similarity on a sample query, no-match behavior, desktop and 320 px layouts, and no external model requests in standard mode. In the semantic browser smoke test external requests were GET requests for model and runtime assets. This observation is specific to that tested flow.
- Initial synthetic BM25 evaluation retrieved 50/50 expected sources at rank 5. The fixture uses one unique topic token per document and is a smoke test, not a representative quality benchmark. Semantic and hybrid Recall@5, citation accuracy and the rest of the required evaluation set are pending.
- On Node 22.15.0, one un-warmed synthetic run for 100/1,000/5,000 records took 0.7/2.8/6.2 ms for document creation and 2.1/6.5/22.0 ms for BM25 respectively. Hardware information was unavailable in the sandbox. Browser memory, responsiveness and model warm/cold timings have not been measured.
- MiniLM q8 returned 384-dimensional normalized vectors on this machine. The five Node cache files totaled 23,685,697 bytes. WebLLM's published Qwen model repository is approximately 290 MB, and its configuration lists 944.62 MB estimated VRAM. These are not measured device memory usage.
- A direct npm ci was blocked by Windows locking bcrypt.node in another process. npm install restored the working dependencies, and npm ci passed in an isolated copy of the same manifest and lockfile. Build and backend checks passed. No paid service was configured.

### Follow-up implementation

Added deterministic graph answers for solved-problem counts, overdue follow-ups and the next interview. They use saved records and provide links to the records counted. Added daily briefing and a time-budgeted study-plan preview that can create a sheet only after explicit submission. Added an optional session-scoped IndexedDB cache for embeddings, with hashed content keys, incremental reuse, pruning, explicit clearing and sign-out cleanup. No source text or authentication token is written into that cache.

An experimental on-device Qwen excerpt selector is behind a separate opt-in. It accepts only exact excerpts present in the retrieved context with valid source IDs and otherwise shows the deterministic result. A full browser generation test timed out and the earlier direct Qwen test omitted citations. Generation quality, reliable completion and a passing real RAG smoke test remain unverified. The complete graph, wider intelligence workflows, broad retrieval evaluation, and cache failure and account-switch verification are still open.

Unit tests passed for numeric answers and citation rejection. The browser passed a smoke test for structured counts, briefing, study-plan sheet creation, 320 px layout, and vector-store clearing. These tests do not establish production readiness.

### Privacy verification follow-up

A browser test initialized vector storage for two synthetic sign-in scopes, verified the second scope could not read the first scope's vector, and confirmed the first scope was blocked after the switch. Standard-mode unmatched queries continued to return an honest no-results state. Generation now reports when no matching sources are available. The prior UI generation timeout did not establish whether the model or the test fixture caused the wait, so generation remains experimental and its real end-to-end citation test is still pending.

### Source controls and ranking follow-up

Blink now offers category controls for practice and reviews, applications and interviews, and study sheets. Changing categories clears displayed results and cancels an active request. If vector caching is enabled, it clears the derived cache before another query. Excluding practice from a problem-count question shows a prompt to include the category rather than reporting a misleading zero. Retrieval ranking includes BM25 or hybrid fusion score alongside urgency and interview relevance. Browser checks covered source exclusion, the zero-count safeguard and 390 px layout.

### Current workflow additions

The Blink view now includes source-category selection, a dated daily briefing, a time-budgeted study-plan preview with an explicit create-sheet action, a keyword-based mistake finder with links to notes, and an editable follow-up draft. Mistake categories are heuristic matches and should be reviewed against their sources. Follow-up drafts are copied only when requested.

Browser checks passed for category exclusion, avoiding misleading counts, the mistake finder, follow-up draft and mobile layout. The local generation initialization test is being investigated separately.

### Additional workflows

Added a note-backed flashcard view, a keyword-based mistake finder, and an editable follow-up draft. Each is linked to the user's own record and no message is sent automatically. The planner can now filter by difficulty and study sheet and prioritize linked interview problems and recently difficult recalls. Browser checks passed for the planner filters, saved-note flashcard reveal, mistake finder and follow-up draft at mobile width.

### Additional evidence-backed tools

Added a one-question practice interview that waits for the user's explanation and then shows their saved note without grading. Added job-description term matching with source links and an explicit missing-evidence explanation. Browser smoke checks passed for response gating and job-description evidence links. Local generation reached ready state but failed its first UI generation attempt, so the output format has been simplified for another guarded test. A passing end-to-end local RAG test and representative retrieval evaluation remain open.

### Retrieval evaluation

A preliminary local Node evaluation used ten synthetic paraphrase pairs and the pinned MiniLM model. Lexical Recall@5 was 2/10 and semantic Recall@5 was 9/10. The warm model load measured 679 ms and the complete 20-text batch 714 ms in one run on Node 22.15.0. This small fixture is diagnostic only. Hybrid ranking, 50 diverse paraphrase cases, cold-load timing, browser memory and hardware measurements remain unverified.

### Local generation and conversation verification

A fresh sample workspace was searched for “queue” after enabling the locally running Qwen model. The model produced two exact excerpts, and the UI validated and linked both to their current source records. This is one successful browser smoke test, not a broad grounding or prompt-injection evaluation. The simpler response format remains behind strict excerpt validation and falls back when validation fails.

Blink now keeps up to ten previous questions and their displayed answers in memory for the active view. New conversation clears that history, and a short follow-up can include the preceding question as retrieval context. It is not persisted. A browser check covered two questions and clearing history.

The reproducible 50-pair paraphrase fixture is in backend/test/fixtures/blink-paraphrases.json. Using the real MiniLM model, BM25 Recall@5 was 14/50, semantic Recall@5 was 43/50, and the current 0.35-cutoff hybrid was 30/50. A 0.20-cutoff experiment improved the hybrid to 40/50 but has not been checked for unrelated results, so the existing cutoff is unchanged. Both configurations fall short of the 90% target. Run backend/blink/evaluate.js with BLINK_MODEL_CACHE pointing to a local model cache. Set BLINK_ALLOW_MODEL_DOWNLOAD=1 only with permission to fetch missing assets.

The evaluation scores the retrieval stage only. The interface applies additional due-date and interview relevance rules, so these figures are not end-to-end recommendation accuracy.

A follow-up check added ten unrelated questions to the synthetic evaluation. None exceeded the tested cosine thresholds from 0.20 to 0.40 in that small set. A rerun at the current 0.35 cutoff returned 29/50 hybrid matches, compared with 30/50 in the first run. These small tests do not establish an acceptable false-positive rate. The 90% recall gate remains open.

Blink now compares selected source categories with current server records before presenting results and again after local generation. Demo mode compares against the saved demo workspace. If verification fails or records have changed, it discards the answer and asks for a reload. Local browser checks covered unchanged and changed demo data and simulated signed-in responses. This is a point-in-time check, not a guarantee against changes immediately after verification; broader concurrent-edit and real-account tests remain open. Semantic ranking also deduplicates records before applying its result limit, so many chunks from one record cannot crowd out other sources.

Semantic indexing now distributes its 150-chunk budget across source categories and records before selecting additional chunks from the same record. This improves coverage in mixed workspaces but still leaves larger workspaces partially indexed. A browser check confirmed that a weekday interview question includes practice problems linked to the matching round, even when the weekday itself is not in those problems' notes.

The browser LangGraph now routes recognized structured answers directly to completion, and the UI skips embedding retrieval for those answers. A real-worker browser check covered both structured and lexical routes. The full requested graph, semantic routing inside the graph, and retry policy remain open.

An exploratory MiniLM evaluation tested four generic query prefixes and combinations of their results. Individual variants achieved 37, 42, 43 and 41 of 50; combining them by maximum score, average score or rank fusion achieved 40, 42 and 41. None exceeded the unmodified semantic baseline of 43/50, so these expansions were not added to the product. These experiments used the same synthetic fixture and do not constitute a held-out evaluation.

The negative-query fixture now contains 50 synthetic questions, including unrelated software and career topics. At cosine thresholds 0.20, 0.25, 0.30, 0.35, 0.40, 0.45, 0.50, 0.55 and 0.60, respectively, 19, 10, 7, 7, 5, 3, 3, 3 and 1 queries had at least one match in the synthetic corpus. These are coarse corpus-level measures, not human relevance judgments or a production false-positive rate. They show that lowering the current cutoff based on the earlier ten unrelated examples would be unsafe. Semantic relevance and the 90% recall gate remain open.

An exploratory top-two similarity-margin gate did not produce an acceptable balance on the same synthetic fixtures: at the existing 0.35 threshold, a 0.10 margin reduced unrelated accepted queries from 7/50 to 5/50 but also reduced hybrid recall from 29/50 to 22/50. Raising the threshold to 0.45 reduced unrelated accepted queries to 3/50 but hybrid recall to 21/50. This is not a held-out evaluation; no margin gate was added to the product.

When source verification fails during a query, Blink now also attempts to clear its optional derived-vector cache and disables caching for that session. Workspace edits and cross-tab change notifications also trigger a cache clear; another tab invalidates displayed Blink results until the workspace is reloaded. Browser checks verified same-tab and cross-tab demo deletion, and a simulated signed-in change notification. If browser storage prevents clearing, the UI reports the failure. Changes from other devices still depend on the next source verification, and quota-failure tests remain open. Clearing the cache after an edit trades incremental reuse for timely removal of derived data.

The cross-tab demo deletion and vector-clearing check is reproducible in `backend/test/blink-browser.test.js`. Set `BLINK_BROWSER_MODULE` to an installed `playwright-core` module and `BLINK_BROWSER_EXECUTABLE` to a compatible Chromium executable, then run `node --test test/blink-browser.test.js` from `backend`. It skips when those optional browser-test dependencies are not configured.

An optional browser benchmark is available at `backend/blink/benchmark-browser.js`, using the same browser environment variables. One warm synthetic run on Windows, AMD Ryzen 5 5600H and Edge 159 measured median document-build/search times of 0.1/0.6 ms for 100 records, 0.9/6.5 ms for 1,000, and 3.5/21.8 ms for 5,000 (two chunks per record). The browser reported approximately 1.9 MB, 1.9 MB and 15.2 MB of used JS heap at the respective snapshots; those are not peak measurements. This isolates standard retrieval in the browser, not complete UI latency, model loading, embedding throughput or responsiveness under realistic data.

Past interviews now have a retrospective form with a preview of notes, related practice and optional checklist tasks. Saving rechecks application version and selected problem ownership. Browser tests verified demo preview, confirmation and preservation of existing notes, plus signed-in persistence, task selection and stale-edit rejection against disposable MongoDB. The demo flow also ran at 390 px, but a visual mobile layout audit remains open.

A follow-up signed-in browser test also verified that a practice problem renamed after preview cannot be added using its stale title. This is a client-side recheck before the application write; it is not an atomic cross-record transaction.

Additional local ranking trials found 41/50 as the best tested reciprocal-rank configuration and 43/50 for the best tested semantic-plus-small-keyword score. None met the 45/50 target. The existing cutoff remains unchanged until a larger negative set and holdout evaluation show that a change improves relevance without reintroducing unrelated suggestions.

### Bounded workflow, prompt safety and holdout evaluation

The bundled LangGraph worker now executes validate → classify → calculate → retrieve → fuse → assess → (rewrite once → fuse → assess) → prepareContext → planGeneration/finalize, with structured metrics routed directly to completion. Input is bounded to a 300-character question, 20,000 documents and 4,000 characters per document; optional semantic evidence is validated as an array of at most 200 records. Semantic fusion deduplicates records by type and ID, applies the existing 0.35 cutoff and keeps the top 40 records. Context keeps at most five sources of 500 sanitized characters, and the generation request fences untrusted source text with a per-request delimiter that is escaped inside sources. The browser UI sends semantic evidence back through the graph for fusion instead of merging rankings separately, and builds generation prompts with the same helper.

Generated citations still pass exact-substring validation against the bounded sources. Tests cover malicious note instructions, fabricated or out-of-range quotes, duplicate citations, fence breakout attempts, invalid graph input, graph/embedding/generation worker failure fallback, and a real bundled graph worker in Chrome. Cancellation uses worker termination and request versions; stale-source verification remains a point-in-time check before display. A single successful local Qwen smoke test remains the only real generation check; there is no broad injection-resistance evaluation of the model itself.

`backend/blink/evaluate.js` now loads a local model path or revision cache without network access. Reproduced paraphrase results stayed at lexical 14/50, semantic 43/50, hybrid 29/50 at the 0.35 cutoff, with 7/50 negative queries above 0.35. A new separate holdout fixture (`BLINK_EVAL_SET=holdout`, 50 realistic note/query pairs and 50 unrelated negatives) measured lexical 44/50, semantic 47/50, hybrid 45/50, and 4/1/0/0 unrelated queries above 0.20/0.25/0.30/0.35. The holdout set was evaluated after implementation and not used to tune weights. It is still synthetic and small: it shows the earlier 50-pair result is not representative of every corpus, but the paraphrase set's hybrid recall and false positives keep the 90% recall/safety gate open.

The browser benchmark now also measures graph worker requests, including structured-clone and worker messaging: 4.5/10/40.5 ms median for 100/1,000/5,000 synthetic records (200/2,000/10,000 chunks) on Windows with AMD Ryzen 5 5600H and Edge 159. These are warm retrieval-only timings, not complete UI latency, cold model loading or memory under realistic data.

### Retrieval quality follow-up (2026-12-30)

Standard lexical retrieval now applies Porter stemming, stop-word filtering and a compact local domain concept/synonym glossary before BM25 scoring. It remains fully local with no model download or paid service. Hybrid fusion no longer uses the previous cutoff alone or reciprocal-rank fusion: the shared helper computes normalized qualified lexical score x 0.4 plus semantic similarity, accepts a semantic candidate outright at `>= 0.35`, or at `>= 0.30` when a qualified lexical token/concept match supports the same record. The `matched` labels are deduplicated, while `qualified` reflects token/concept matches. Production fusion in `frontend/blink/workflow.js` and offline evaluation in `backend/blink/evaluate.js` use the same helper, and the concept lists in `frontend/blink/retrieval.js` and `backend/blink/evaluate.js` are kept aligned by tests.

Measured with the local pinned MiniLM cache on the existing synthetic fixtures:

| Fixture | Method | Expected-source recall | Unrelated queries with a match (false positives) |
| --- | --- | --- | --- |
| Paraphrase (50 pairs, 50 negatives) | Lexical BM25 + concepts | 42/50 | 16/50 |
| Paraphrase | Semantic | 43/50 | 7/50 |
| Paraphrase | Hybrid fusion | 50/50 | 7/50 |
| Holdout (50 pairs, 50 negatives) | Lexical BM25 + concepts | 45/50 | 12/50 |
| Holdout | Semantic | 47/50 | 0/50 |
| Holdout | Hybrid fusion | 46/50 | 0/50 |

The concept glossary was tuned while investigating the paraphrase fixture; the holdout fixture was evaluated afterward and was not used to choose the weights or thresholds. Both fixtures are small and synthetic, so these numbers do not prove the production relevance or safety target. The paraphrase fixture still produces 7/50 unrelated matches in hybrid mode, the holdout set misses 4/50 expected sources, and unseen synonyms or unrelated software queries can still fail or overmatch because the glossary is compact and manually tuned. The hybrid retrieval recall on these fixtures now exceeds the 90% target, but the zero-false-positive safety expectation and broader representative evaluation remain open, so the retrieval quality release gate is **not** marked complete. Unit tests in `backend/test/blink-retrieval.test.js`, `backend/test/blink-workflow.test.js` and `backend/test/blink-evaluation.test.js` cover stemming, concepts, fusion thresholds, deduplication and shared-helper parity (16 passed locally). Run `BLINK_MODEL_CACHE=<local cache> node blink/evaluate.js` from `backend` to reproduce; do not use `BLINK_ALLOW_MODEL_DOWNLOAD=1` without permission.
