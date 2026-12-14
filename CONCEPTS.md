# Concepts

The technical ideas this service actually uses, in the order a question flows through it. Each concept has the same five parts: what it is, how it works (with an example from our Grade 6, Unit 2 data), where it is in the code, why we chose it, and its limits.

Written for two readers: someone explaining the system in an interview, and an engineer new to the codebase. Decision numbers (D1, D2, ...) refer to [DECISIONS.md](DECISIONS.md). The overall design is in [ARCHITECTURE.md](ARCHITECTURE.md).

**The running example.** Most sections follow one question: *"What do students do in the cookie activity in Lesson 3?"* The numbers quoted for it were measured by running this repo's search code on `data/chunks.json`.

## Contents

1. [Retrieval-augmented generation](#1-retrieval-augmented-generation)
2. [Input and config validation](#2-input-and-config-validation)
3. [Query parsing](#3-query-parsing)
4. [Caching and the cache key](#4-caching-and-the-cache-key)
5. [Section chunks](#5-section-chunks)
6. [Text normalization and stemming](#6-text-normalization-and-stemming)
7. [BM25 ranking](#7-bm25-ranking)
8. [The two-layer relevance gate](#8-the-two-layer-relevance-gate)
9. [Prompt grounding and the INSUFFICIENT marker](#9-prompt-grounding-and-the-insufficient-marker)
10. [Timeouts and retries with jitter](#10-timeouts-and-retries-with-jitter)
11. [The circuit breaker](#11-the-circuit-breaker)
12. [Citation verification](#12-citation-verification)
13. [Degraded mode](#13-degraded-mode)
14. [Structured request logging](#14-structured-request-logging)
15. [Ports and adapters](#15-ports-and-adapters) (cross-cutting: the structure around all the others)

---

## 1. Retrieval-augmented generation

**What it is.** Retrieval-augmented generation (RAG) means: find the relevant text first, then ask the language model to answer *only* from that text. The model never sees the whole curriculum, and it isn't asked to answer from its own general knowledge. RAG is the standard pattern behind most business AI assistants.

**How it works.** For the running example, search picks 4 passages from Lesson 3, led by "Activity 3.3: Batches of Cookies." The service numbers them `[1]` to `[4]`, sends them to the model with the question and strict instructions, and returns the model's answer together with the passages as sources. The teacher sees an answer whose every `[n]` matches a numbered source card. Around that core sit the gate (should we call the model at all?), the checks on the reply, and the failure handling, each covered below.

**Where it is in the code.**
- `src/lib/service/qa-service.ts`: `QaService.ask` runs the whole flow; `answer` does search and the gate; `answerFromModel` calls the model and checks the reply.
- `src/app/api/ask/route.ts`: the HTTP entry point, `POST /api/ask`.

**Why we chose it.** The product is "Curriculum-Informed AI": answers must come from the curriculum, not from the model's general knowledge (D1). Keeping retrieval and generation separate also lets each be tested and improved on its own: search with the evaluation set, the model with a mock (D16).

**Limits and what we'd do next.** The model only knows what search hands it. If search misses the right passage, the answer is weak even though the model did its job: "What vocabulary words come up in Lesson 9?" missed the glossary (D44, D58 real-model run). Next: better retrieval (hybrid search, see concept 7), and a faithfulness check (see concept 12).

---

## 2. Input and config validation

**What it is.** Two checks at the edges of the system: every request is checked before any work is done, and every setting is checked before the server serves anything. Both use Zod, a library that defines a schema once and gives both a runtime check and a TypeScript type (much like Bean Validation in Java).

**How it works.**
- **Requests.** The route rejects bad input with HTTP 400 and a message a teacher can act on: a body that isn't JSON ("Send a JSON body like {"question": "..."}."), an empty or whitespace-only question ("Please type a question."; the question is trimmed first), and a question over 500 characters ("Questions are limited to 500 characters."). Optional filters must be positive whole numbers.
- **Settings.** `loadConfig` reads the environment variables, treats an empty value as unset (otherwise `RELEVANCE_SCORE_FLOOR=` would silently become 0), applies defaults such as `LLM_TIMEOUT_MS=10000` and `CACHE_TTL_S=3600`, and refuses `LLM_PROVIDER=claude` without `ANTHROPIC_API_KEY`. The error names the variable but never prints its value.

**Where it is in the code.**
- `src/app/api/ask/route.ts`: `POST` and `askSchema`.
- `src/lib/config.ts`: `configSchema` and `loadConfig`.
- `src/instrumentation.ts`: `register` calls `loadConfig` once when the server starts.
- `src/lib/domain/load-chunks.ts` validates the content file the same way (see concept 5).

**Why we chose it.** Zod plays the role of Pydantic from the Python build (D50). Checking config at startup means a missing key stops the server immediately rather than failing on the first teacher's question (D58; failure mode 11 in ARCHITECTURE.md). Empty-as-unset and the default model are recorded in D53.

**Limits and what we'd do next.** Requests rejected with 400 get no request log line (D57), so bad-input rates aren't visible in the logs. The 500-character limit is a starting value, not measured against real teacher questions.

---

## 3. Query parsing

**What it is.** Pulling structure out of the question before searching. "Lesson 3" isn't a search word: it's an instruction to look only in Lesson 3.

**How it works.** Regular expressions find "lesson N" and "activity N.M." If exactly one lesson is mentioned:
- "Lesson N" becomes the filter `{ lesson: N }` and is removed from the search text.
- "Activity N.M" sets the same lesson filter but stays in the text, so that activity's section ranks first.
- "warm-up," "warmup" or "first activity" is rewritten to "activity N.1."

If no lesson, or two different lessons, are named, there's no filter and the text is unchanged. A filter sent in the request body overrides one found in the question.

| Question | Filter | Text sent to search |
|---|---|---|
| What do students do in the cookie activity in Lesson 3? | lesson 3 | "What do students do in the cookie activity in ?" |
| What do students do in the first activity of Lesson 2? | lesson 2 | "What do students do in the activity 2.1 of ?" |
| Compare Lesson 3 and Lesson 5 | none | unchanged |

**Where it is in the code.**
- `src/lib/service/query-parser.ts`: `parseQuery`.
- `src/lib/service/qa-service.ts`: `ask` merges the request's filters over the parsed ones.

**Why we chose it.** To BM25, "3" is an ordinary word that also matches "3 cups of flour," so a filter is far more precise. The gate also relies on knowing which lesson was named (D42). Keeping "activity N.M" in the text is D55; the warm-up mapping is D39, because in this curriculum the first activity of every lesson is the warm-up, numbered N.1; the request-filter override is D56.

**Limits and what we'd do next.** Only digits are recognized: "lesson five" or "L5" gets no filter. Grade and unit are never parsed from the question, because only one unit is loaded; with several units, "Lesson 3" becomes ambiguous (noted in D42). The warm-up rule assumes every unit numbers its warm-up N.1 (D39). An LLM-based query rewriter could handle all of these, at the cost of a model call per question.

---

## 4. Caching and the cache key

**What it is.** Remembering answers, so a repeated question returns instantly without calling the model again.

**How it works.** The key is built after parsing, from the lowercased question with spaces collapsed, plus the merged filters and the content version. For the running example:

```
["what do students do in the cookie activity in lesson 3?",null,null,3,"g6-u2-v1"]
```

(grade, unit, lesson, then `CONTENT_VERSION`; `JSON.stringify` writes the missing grade and unit as `null`.)

- **On a hit,** search, the gate and the model are all skipped. The stored answer is returned with a freshly measured `latencyMs` of about 1 ms.
- **On a miss,** the full flow runs, then the result is stored for `CACHE_TTL_S` (1 hour). `answered` and `not_found` are cached; `degraded` never is, and a hit is never written back.
- **Fail-open:** if the cache throws on read or write, the error goes into the log line as `cacheError` and the request carries on as a miss.

**Where it is in the code.**
- `src/lib/service/qa-service.ts`: `cacheKey`, `readCache`, `writeCache`, and the condition in `ask`.
- `src/lib/adapters/memory-cache.ts`: `MemoryCache`, a `Map` whose expired entries are removed when read.
- `src/lib/ports/cache.ts`: the `Cache` interface (async, so a network cache fits).

**Why we chose it.** Model calls cost money and take seconds, and teachers preparing the same lesson ask the same questions. The key includes the filters so Lesson 5 and Lesson 7 never share an answer, and the content version so new content never gets an old answer (D56, D15). The question is not run through the search normalizer, because that drops words and would merge different questions (D56). Never caching `degraded` keeps a short outage from being replayed for an hour (D56). Fail-open is D14.

**Limits and what we'd do next.** The cache has no size limit and lives in one server instance, lost on restart (D56). Two identical questions arriving at the same moment both miss and both call the model (a "cache stampede"); request coalescing would fix that. On AWS it becomes DynamoDB with automatic expiry (D21). A semantic cache would also match similar, not just identical, questions.

---

## 5. Section chunks

**What it is.** The curriculum, split into passages at its own natural boundaries, one passage ("chunk") per section of a lesson. This is the content search runs over.

**How it works.** Each chunk is one section: learning targets, an activity, an "Are you ready for more?" extension, the lesson summary, glossary terms or practice problems. Each carries grade, unit, lesson, lesson title, section name, URL and a stable ID. Lesson 3 has 7 chunks, including "Activity 3.3: Batches of Cookies," whose ID is `g6-u2-l3-activity-3.3`. Unit 2 has 129 chunks in all.

**Where it is in the code.** The chunks are **made in the other repo** and **used in this one**:
- Made by the Python pipeline in `aillon/lesson-prep-assistant`: `backend/ingestion/chunker.py` (`chunk_lesson`) builds one chunk per section and its ID; `backend/app/adapters/open_up_parser.py` (`parse_lesson`) finds the sections.
- Used here: `data/chunks.json` (the pipeline's output, bundled at build time) and `src/lib/domain/load-chunks.ts` (`loadChunks`), which validates every row with Zod and maps `lesson_title` to `lessonTitle`. Bad data fails with an error naming the row and field. `data/README.md` records how the file was made.

**Why we chose it.** A section is a complete thought, and a citation like "Activity 3.2" means something to a teacher, unlike fixed-size slices of text (D6). Stable IDs make citations, caching and evaluation repeatable (D28). The file is the contract between the Python pipeline and this service (D45).

**Limits and what we'd do next.** Sections vary in length (the longest is 2,823 characters), and very long ones might need splitting (D6). The contract is checked on this side only, not shared as a schema between the repos (D45). Most importantly, the data source's Terms of Use rule it out for production, so the content must come through a sanctioned channel (D60); the chunk format and the service stay the same.

---

## 6. Text normalization and stemming

**What it is.** Turning text into search terms, so the question and the curriculum can be compared on equal footing. The same function processes both.

**How it works.** In order:
1. Remove LaTeX math commands (like `\frac`), blank answer boxes (`\boxed{\phantom{...}}`) and runs of underscores.
2. Lowercase.
3. Split into tokens, keeping a number like `3.2` whole.
4. Drop stopwords: common words such as "what," "do," "the," plus "lesson," since nearly every question says it.
5. Stem each word to its root with the Porter algorithm, so "cookies" and "cookie" both become `cooki`.

The running example becomes `[student, cooki, activ]`. A line of curriculum text, `Batches of Cookies: 5 cups of flour, \frac12 cup ______`, becomes `[batch, cooki, 5, cup, flour, 12, cup]`.

**Where it is in the code.** `src/lib/adapters/text-normalizer.ts`: `normalize`, with the `STOPWORDS` list. It's called by `Bm25Retriever` for both the index and the question.

**Why we chose it.** Teachers don't phrase questions the way the curriculum does. Stemming matches word forms, and dropping stopwords keeps filler from counting as a match. The `stemmer` package (Porter) is D49. Stripping LaTeX follows from keeping math as LaTeX text (D31, within D29 to D34).

**Limits and what we'd do next.** Stemming matches word forms, not meanings: "vocabulary" never matches "glossary" (D44). The LaTeX stripping turns `\frac12` (one half) into the token `12`, so "½" is indexed as "twelve"; converting fractions to "1/2" before searching would fix it. The stopword list is short and hand-written.

---

## 7. BM25 ranking

**What it is.** The standard formula for ranking passages by how well they match a question's words. It was developed in the 1990s at City University London (the "Okapi" system) and is the default ranking in Elasticsearch, Amazon OpenSearch and Apache Lucene. Three ideas drive it:
- **Rare words count more** (inverse document frequency, IDF).
- **Repeating a word helps, but less each time** (saturation, controlled by k1 = 1.5).
- **Long passages are penalized,** so they can't win just by containing more words (length normalization, b = 0.75).

**How it works.** The index is built once from the 129 chunks. Each chunk is indexed on its lesson title, section name and text, normalized (concept 6). For the running example:

| Term | Chunks containing it | Weight (IDF) |
|---|---|---|
| `cooki` | 3 | 3.61 |
| `student` | 3 | 3.61 |
| `activ` | 72 | 0.58 |

IDF is `ln(1 + (N - n + 0.5) / (n + 0.5))`, with N = 129 chunks and n = chunks containing the term. "activity" is in most section names, so it's worth little. Within Lesson 3's chunks, the results:

| Passage | Score | Where the points came from |
|---|---|---|
| Activity 3.3: Batches of Cookies | 7.61 | `cooki` 5 times: +7.01; `activ` once: +0.60 |
| Are you ready for more? (Activity 3.2) | 0.75 | `activ` once |
| Activity 3.1: Flower Pattern | 0.74 | `activ` once |
| Activity 3.2: Powdered Drink Mix | 0.52 | `activ` once, in a longer chunk |

Saturation is visible in the first row: 5 mentions earn about 7.0, not 5 × 3.61. Length is visible in the last three: one match each, scored lower the longer the chunk. Only chunks matching at least one term are returned, sorted by score then ID, top 5. Scores are relative, not 0 to 1.

**Where it is in the code.** `src/lib/adapters/bm25-retriever.ts`: `Bm25Retriever` (`constructor` builds the index, `search`, `score`, `idf`, `hasChunks`). Constants `K1` and `B` are at the top of the file.

**Why we chose it.** Explainable, deterministic, no infrastructure, and exact terms matter in curriculum ("Activity 3.2," "equivalent ratios") (D7). Written by hand in under 100 lines, since no TypeScript library is as standard as Python's rank-bm25, with an IDF that is never negative (D48, compare D38). Term statistics come from the whole corpus and filters apply afterward, so a filter never changes a score (D55). The index is built in memory, with no index store (D46).

**Limits and what we'd do next.** It can't match synonyms or meaning (D44). Only 5 passages are returned, which limits questions that span lessons: "Which lessons cover equivalent ratios?" named only 3 lessons (D58 real-model run). Next: hybrid search (BM25 plus embeddings, for example in Amazon OpenSearch), and more passages grouped by lesson for cross-lesson questions. At K-12 scale, build the index offline and load it from S3 (D46).

---

## 8. The two-layer relevance gate

**What it is.** A decision, made before calling the model, about whether search found enough to be worth asking. Off-topic questions stop here with no cost and no chance of an invented answer. It's the first of two layers; the second is the model's INSUFFICIENT reply (concept 9).

**How it works.** Rules, in order:
1. **No passages matched:** blocked.
2. **A lesson was named:** passes if that lesson exists, blocked if it doesn't. The term rules are skipped.
3. **No lesson named:** passes only if the best passage matches at least 1 query term, scores at least 0.5, and contains at least half of the question's terms.

| Question | Rule applied | Result |
|---|---|---|
| Cookie activity in Lesson 3 | Lesson 3 exists | Pass |
| Learning targets for Lesson 25 | No passages (no Lesson 25) | Blocked |
| Misconceptions in Lesson 3 | No passages ("misconcept" isn't in Lesson 3) | Blocked |
| Which lessons cover equivalent ratios? | Score 2.92, 2 of 3 terms | Pass |
| Field trip permission form | Score 5.96, but 1 of 5 terms | Blocked |
| How do I teach dividing fractions? | Score 5.59, 2 of 3 terms | Pass, left to the model |

A blocked question returns `not_found` with the closest passages, or, when nothing matched, "I couldn't find that. Only Grade 6, Unit 2 is loaded." Separately, a question that names a lesson but has no search terms left ("What is Lesson 5 about?") gets that lesson's first 5 sections in page order, and passes.

**Where it is in the code.**
- `src/lib/service/relevance-gate.ts`: `passesRelevanceGate`, a pure function.
- `src/lib/service/qa-service.ts`: `answer` calls it, with `lessonExists` from `retriever.hasChunks`; `notFound` builds the message.
- The "no search terms" case is in `src/lib/adapters/bm25-retriever.ts`, `search`.
- Thresholds come from config: `RELEVANCE_MIN_TERMS`, `RELEVANCE_SCORE_FLOOR`, `RELEVANCE_MIN_TERM_SHARE`.

**Why we chose it.** A gate before the model is cheaper and removes the main cause of invented answers (D8). The numbers were measured, not guessed: the field-trip question outscored both good no-lesson questions, so the score can't separate them and the term share does (D35, D40). A named lesson is judged on structure, not wording (D42). The gate leans toward passing, because rejecting a good question is the more visible failure, and the model is the second layer (D41). Tuning stopped at 16 questions to avoid overfitting (D43). The scope message is D37; the "no search terms" rule is D54.

**Limits and what we'd do next.** Keywords can't judge meaning, which is why "dividing fractions" passes and relies on the model (D42). The thresholds are provisional, from a small evaluation set (D41). "What is Lesson 5 about?" gets sections in page order, so the summary may be left out (D54). Next: retune with real teacher questions.

---

## 9. Prompt grounding and the INSUFFICIENT marker

**What it is.** Instructions that keep the model to the given passages ("grounding"), require a citation for each claim, and give it one exact reply for "these passages don't answer the question": `INSUFFICIENT`. That reply is the gate's second layer.

**How it works.** The service fills a fixed template with the passages, numbered in search order with a header each, and the question:

```
Answer the question using only the numbered passages below. Do not use other knowledge.
After each statement, cite the passage it came from, like [1] or [2].
If the passages do not answer the question, reply with exactly INSUFFICIENT and nothing else.

Passages:
[1] Lesson 3, Activity 3.3: Batches of Cookies
...
Question: What do students do in the cookie activity in Lesson 3?
```

If the trimmed reply is exactly `INSUFFICIENT`, the result is `not_found` with the passages shown as closest matches. Example: "What are the answers to the practice problems in Lesson 4?" retrieves the practice problems, but they contain no answers (answer keys are teacher-only content), and the real model replied `INSUFFICIENT`.

**Where it is in the code.**
- `src/lib/prompts/answer-prompt.ts`: `ANSWER_PROMPT`.
- `src/lib/service/qa-service.ts`: `buildPrompt` numbers the passages and fills the template; `answerFromModel` checks for `INSUFFICIENT`.

**Why we chose it.** Grounding keeps answers to *this* curriculum. Citations make every claim checkable by the teacher. The exact marker lets code detect the model's judgment reliably. The answer-key case is left to the model because no search score can tell it apart from the answerable version (D36). The template is its own file so prompt changes are reviewable (D11). It's filled with a replacer function, because a replacement string treats `$` specially and would corrupt LaTeX math (D56).

**Limits and what we'd do next.** A model can ignore instructions. If it replies "INSUFFICIENT." with a period or extra words, the exact check misses it; the reply then has no citations and comes back `degraded` (concept 12), which fails safe. Structured output (asking for JSON) would make the reply easier to parse if formats started to vary.

---

## 10. Timeouts and retries with jitter

**What it is.** Limits on how long the service waits for the model, and a single, careful retry for failures that are likely to be brief.

**How it works.**
- **Timeout:** each attempt gets its own 10-second `AbortSignal.timeout` (a cancellation token), passed through to the SDK. A timeout is **not** retried: it already cost 10 seconds.
- **Retry:** a fast failure that is marked retryable (no connection, HTTP 429 rate limit, or a 5xx server error) is retried **once**, after a random wait of 200 to 500 ms.
- **Not retried:** errors a second attempt can't fix (400, 401 bad key, 404 wrong model) and refusals.
- The SDK's own retries are turned off, so this is the only retry policy.

Live checks in development: a model that never replies comes back `degraded` after 10,002 ms; a model that's down comes back in about 250 to 470 ms (one retry); a dummy API key in about 174 ms (no retry). The worst case is about 10.5 seconds: a fast failure, the longest wait, then a timeout.

**Where it is in the code.**
- `src/lib/service/call-model.ts`: `generateWithRetry`.
- `src/lib/adapters/claude-llm.ts`: `ClaudeLlm` (`maxRetries: 0`, the timeout) and `toLlmError`, which maps SDK errors to the two domain errors and sets `retryable`.
- `src/lib/domain/errors.ts`: `LlmTimeoutError`, `LlmUnavailableError` (with `retryable`), `LlmRefusalError`.

**Why we chose it.** Retrying a timeout doubles the wait for a likely second failure; fast failures are cheap and often clear (D12). The random wait ("jitter") keeps many requests that failed together from retrying at the same moment, the approach AWS recommends. One retry policy, in one tested place (D58). Each attempt's own signal is D57.

**Limits and what we'd do next.** The 10-second timeout and 200 to 500 ms wait are reasonable starting values, not tuned against production latency. A bad API key degrades every answer until someone reads the logs; a health check that calls the model would catch it sooner.

---

## 11. The circuit breaker

**What it is.** A switch that stops calling the model for a while after repeated failures, so teachers get an instant answer during an outage instead of waiting for each call to fail. The pattern comes from Michael Nygard's book *Release It!* and is available in libraries such as Resilience4j.

**How it works.** 5 failures within 60 seconds open the breaker for 30 seconds. While it's open, the model isn't called and the answer is `degraded` immediately (`circuit_open` in the log). One failure is counted per question, after the retry. After 30 seconds the breaker closes; failures still inside the 60-second window keep counting, so one more failure reopens it straight away. That lets a single call test whether the model has recovered.

In the development check with the mock model "down," questions 1 to 5 each came back in about 250 to 470 ms; question 6 came back immediately, logged as `CircuitOpenError`.

**Where it is in the code.**
- `src/lib/service/circuit-breaker.ts`: `CircuitBreaker` (`isOpen`, `recordFailure`).
- `src/lib/service/call-model.ts`: `callModel` checks the breaker **outside** its `try`, so a skipped call is never retried or counted, and doesn't count refusals.
- `src/lib/container.ts`: one breaker per server instance.

**Why we chose it.** During an outage, an instant "summary unavailable, here are the passages" beats a 10-second wait on every question, and it stops hammering a struggling provider (D13). An open breaker never counts as a failure, or it would keep itself open (D57). A refusal means the model is up, so it doesn't count either (D58).

**Limits and what we'd do next.** The breaker is per server instance: with many Lambda instances, each discovers an outage separately (D13). At scale, its state would move to a shared store such as DynamoDB. The thresholds are starting values.

---

## 12. Citation verification

**What it is.** A check on the model's reply that every `[n]` points to a passage that was actually sent.

**How it works.** The service finds every `[n]` in the reply. A citation from `[1]` to the number of passages sent is kept; any other is removed, along with the space before it. If no valid citation remains, the answer isn't trusted and the result is `degraded`.

| Reply (4 passages sent) | Result |
|---|---|
| "Students make batches of cookies [1]." | Unchanged, `answered` |
| "Students compare recipes [1] and scale them up [9]." | "[9]" removed, `answered` |
| "Mock answer citing a passage that was never sent [9]" | No valid citation, `degraded` (`invalid_citations`) |

The third row is the mock model's `garbage` mode, used in tests and the failure demo.

**Where it is in the code.** `src/lib/service/qa-service.ts`: `verifyCitations` (with the `CITATION` pattern), called from `answerFromModel`. Sources are listed in prompt order (`outcome`), so `[n]` is always the nth source card.

**Why we chose it.** A cheap guard against fabricated references (D10). An answer that cites nothing can't be checked by the teacher, so it's `degraded`, not `answered`; and not `not_found`, because the answer may be fine (D57).

**Limits and what we'd do next.** It checks that a citation is *real*, not that the passage *supports* the claim. Only the `[n]` form is recognized; `[1, 2]` would be treated as no citation (D57; the real model never produced it, per the D58 run). One valid citation lets the whole answer through. Next: a faithfulness check, such as a second model call asking whether each cited passage supports its sentence.

---

## 13. Degraded mode

**What it is.** A partial success: when the model fails, or its answer can't be trusted, the teacher still gets the relevant passages, with a clear note instead of a summary. Never an error page.

**How it works.** The answer reads: "The summary isn't available right now. Here are the most relevant passages." The status is `degraded`, the HTTP code is 200, and the log line says why in `degradedReason`:

| Cause | `degradedReason` |
|---|---|
| Model took longer than 10 seconds | `llm_timeout` |
| Model unreachable, or a non-retryable error such as a bad key | `llm_unavailable` |
| Model refused the request | `llm_refusal` |
| Circuit breaker open | `circuit_open` |
| No valid citation in the reply | `invalid_citations` |

A `degraded` result is never cached. Only the expected model errors become `degraded`: any other error is treated as a bug and reaches the route, which returns 503.

**Where it is in the code.** `src/lib/service/qa-service.ts`: `answerFromModel` (the `catch` and the citation check), `degradedReason`, and the `DEGRADED_ANSWER` message. The page shows an amber "Summary unavailable" note (`src/app/page.tsx`).

**Why we chose it.** The teacher still gets something useful, so it's a 200, and clients read `status` (D9). Teacher-facing wording, with the technical reason only in the log (D57). Refusals get their own reason so they don't look like an outage (D58). Not caching it keeps an outage from outlasting itself (D56).

**Limits and what we'd do next.** HTTP 200 for a partial failure is debatable: clients must read `status`, not just the HTTP code (D9). Rising `degraded` rates are the signal for model trouble, so they need an alarm (ARCHITECTURE.md, section 5).

---

## 14. Structured request logging

**What it is.** One machine-readable log line per question, written in JSON so a log service can count, graph and alarm on it.

**How it works.** The entry is filled in as the request moves through the flow and written once at the end. For example, a model timeout:

```json
{"requestId":"…","timings":{"cache":0,"search":2,"llm":10002,"total":10005},"cacheHit":false,
 "model":"claude-haiku-5-5","degradedReason":"llm_timeout","status":"degraded","topScore":7.61}
```

Fields: `requestId`, `status`, `timings` per step (cache, search, llm, total; a step that didn't run is absent), `topScore`, `cacheHit`, `model`, and when they happen, `degradedReason` and `cacheError`. A cache hit shows only `cache` and `total` timings. **The question text is never logged.**

**Where it is in the code.** `src/lib/service/qa-service.ts`: the `RequestLog` type, built up in `ask`, `readCache`, `answer` and `answerFromModel`. `src/lib/container.ts` passes the `log` function (`console.log(JSON.stringify(entry))`), so tests can capture entries instead of printing them.

**Why we chose it.** The fields feed the operational signals in ARCHITECTURE.md: the `degraded` rate for model trouble, the `not_found` rate for content gaps, and per-step timings for latency. No question text, for privacy: a teacher might type a student's name. Requests rejected with 400 or 503 get no line (D57).

**Limits and what we'd do next.** Without the question text, a content-gap report can't say *which* questions failed; that would need a separate, privacy-reviewed store. On AWS, these lines go to CloudWatch, with alarms and X-Ray tracing.

---

## 15. Ports and adapters

**What it is.** A way of structuring the code so the core logic depends only on interfaces ("ports"), and the concrete implementations ("adapters") can be swapped. Also called hexagonal architecture (Alistair Cockburn, 2005). This is the structure around every concept above, not a step in the flow.

**How it works.** Three ports, each with its adapters:

| Port | What it does | Adapters today | On AWS |
|---|---|---|---|
| `Retriever` | Question and filters in, scored passages out | `Bm25Retriever` | Amazon OpenSearch |
| `LLMClient` | Prompt in, text out, or a typed error | `MockLlm`, `ClaudeLlm` | Bedrock |
| `Cache` | Get and set answers by key | `MemoryCache` | DynamoDB |

`QaService` receives all of its dependencies through its constructor and never creates them. The container is the only place that chooses adapters, from config: `LLM_PROVIDER=mock` gives `MockLlm`, `claude` gives `ClaudeLlm`. It builds everything once per server instance, on the first request.

**Where it is in the code.**
- `src/lib/ports/`: `retriever.ts`, `llm-client.ts`, `cache.ts`.
- `src/lib/adapters/`: the implementations.
- `src/lib/container.ts`: `build`, `createLlm`, `getQaService`.
- Only the `src/app/api/*/route.ts` files import Next.js.

**Why we chose it.** The same core runs on a laptop, in tests with fakes, or on AWS with different adapters (D17). Tests build `QaService` directly with a failing model or a throwing cache, which is how every failure mode is tested without a network. Keeping Next.js out of the core means a different web framework only changes the route files (D51). Building on first use turns bad data into a 503 instead of a crash on import (D56).

**Limits and what we'd do next.** Module-level state (the cache and the breaker) is per server instance (D13). Moving to AWS means new adapters (`DynamoDbCache`, `BedrockLlm`, content from S3) and new branches in `container.ts`, with no service changes.
