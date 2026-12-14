# Decision log

Each entry: the decision, why, and what was traded away. Numbers continue from the Python prototype (`aillon/lesson-prep-assistant`) so both repos tell one story. Entries marked **Carried over** are unchanged in substance; **Changed** entries say what changed in the rebuild. New entries start at D45.

## Product

**D1. Teacher-facing lesson prep assistant on IM-authored curriculum.** Carried over.
Why: real user, real pain point (lesson prep time), and Imagine Learning is an IM Certified Partner. Open dataset (CC BY 4.0) meets the brief. Content comes from Open Up Resources (D25); the product name avoids the IM and Open Up names, which the license does not grant.
Traded: a website/product assistant (not open data, a buy-not-build problem).

**D2. Single question, no conversation memory.** Carried over. Simpler, cacheable, testable. Follow-ups are a next step.

**D3. Answer keys would be returned when present, because the user is a teacher.** Carried over. Student pages contain none today (D24).

**D4. CC BY 4.0 editions only.** Carried over. Open Up Resources 6-8 Math, 1st and 2nd Editions. IM v.360 and Open Up's 3rd Edition are CC BY-NC.

## Data and search

**D5. Design for all of K-12, load Grade 6 Unit 2 first.** Carried over. More content is a config change.

**D6. Chunk by curriculum section, not fixed size.** Carried over. Citations make sense to teachers. Longest chunk is 2,823 characters, so no splitting (D32).

**D7. BM25 keyword search in memory.** Carried over. Simple, explainable, no infrastructure. Traded: no meaning-based matching. Next step: hybrid search.

## Answering

**D8. Relevance gate before the model.** Carried over. Cheaper, faster, removes the main cause of invented answers.

**D9. `degraded` returns HTTP 200.** Carried over. A partial success; clients read `status`.

**D10. Verify citations after the model answers.** Carried over.

**D11. Prompt template in its own versioned file.** Changed: it is a TypeScript module exporting one template string (`answer-prompt.ts`) instead of a `.txt` file, so the bundler includes it without file system access. Still reviewable in git on its own.

## Reliability

**D12. No retry on timeout; one jittered retry on fast failures (connection errors, 5xx, 429).** Carried over. Retrying a 10 second timeout doubles the wait for a likely second failure.

**D13. Circuit breaker per server instance.** Carried over. Module-level state in Node plays the role of a singleton bean. Traded: each Lambda instance discovers an outage separately; share state in DynamoDB at scale.

**D14. Cache fails open.** Carried over.

**D15. Versioned content with an atomic pointer swap.** Changed: designed for AWS only (S3 pointer). Locally, `CONTENT_VERSION` in config stands in for the version and is part of the cache key (D46).

**D16. MockLLM with failure modes (normal, slow, down, garbage).** Carried over.

## Architecture and AWS

**D17. Ports and adapters.** Carried over. In TypeScript, ports are `interface` types, checked structurally, much like Java interfaces without `implements`.

**D18. Content loading is an offline tool, not an API endpoint.** Carried over.

**D19. Two languages: the data pipeline in Python, the question-answering service in TypeScript and Next.js.** Changed (the service was Python and FastAPI).
Why: the ingestion pipeline (fetch, validate, transform, enrich, deliver) is the kind of Python data work the role describes, and Python's libraries suit it, so it stays in Python. I started the service in Python too and reached search and the relevance gate (slices 1 and 2), then moved it to TypeScript and Next.js: it was faster for me to build in, and it puts the user interface and the backend services in one application, with shared request and response types and one deployment (D47). React and Next.js are also in my background and in the job description. The split follows where each language is strongest: Python for data and machine-learning pipelines, Next.js for the business application around them. The chunk file is the contract between the two (D45). The design, data and decisions carry over; the Python repo holds the pipeline and the record of the first service attempt.
Traded: two languages to maintain. Python is the role's main language and I am still early in it for service code; I address that gap directly rather than through this project.

**D20. Serverless (Lambda).** Carried over. Spiky usage, near zero at night and in summer.

**D21. DynamoDB TTL cache instead of ElastiCache.** Carried over. No VPC, no NAT gateway, nothing idle.

**D22. Bedrock in AWS, Claude API locally.** Carried over. Same LLMClient port.

**D23. AWS is designed, not built: no deployment and no CDK code.** Carried over. The brief asks for theoretical AWS integration.

## Content source

**D24. Student pages only.** Carried over. The teacher guide requires a login; we do not script logins. Teacher-only questions return `not_found`, which the eval set expects.

**D25. Source host: Open Up Resources, not the IM site.** Carried over. The IM site serves v.360 (CC BY-NC).

**D26. Open Up's 3rd Edition is excluded (CC BY-NC, behind a login).** Carried over.

**D27. Assessments and Spanish pages are excluded.** Carried over.

**D28. Stable chunk ids like `g6-u2-l3-activity-3.2`.** Carried over. Needed for citations, caching and evaluation.

**D29 to D34. Loader policies** (retry only transient failures, no redirects followed, math kept as LaTeX text, images as alt text, nested lists keep structure). Carried over; they shaped `data/chunks.json` and apply to the slice 6 port.

## Relevance gate (findings from the Python prototype)

**D35. Gate floors: at least 1 matched query term and a minimum best score of 0.5.** Carried over as a rule; re-measured in slice 1 with our BM25 and the Porter stemmer (D48, D49). The score floor does not separate the good questions from the bad among those that name no lesson; the term share (D40) does. "Where do I find the field trip permission form?" scores 5.96, higher than both answerable no-lesson questions (2.92 and 5.46), and is blocked because it matches only 1 of 5 terms. Any floor up to 2.92 gives the same 16 results, so 0.5 stays as a safety net against very weak matches. Traded: the floor does almost no work on this eval set, and a higher one would be fitted to two questions (D43).

Measured in slice 1. The floor applies only to rows with no lesson filter.

| Question | Expected | Lesson filter | Best score | Terms matched | Share | Gate |
|---|---|---|---|---|---|---|
| What are the learning targets for Lesson 5? | answered | 5 | 7.32 | 2/2 | 1.00 | pass |
| What misconceptions should I watch for in Lesson 3? | not_found | 3 | none | 0/2 | 0.00 | block |
| What practice problems does Lesson 4 have? | answered | 4 | 3.04 | 2/3 | 0.67 | pass |
| Which lessons cover equivalent ratios? | answered | none | 2.92 | 2/3 | 0.67 | pass |
| What do students do in the first activity of Lesson 2? | answered | 2 | 6.88 | 2/3 | 0.67 | pass |
| What is the summary of Lesson 7? | answered | 7 | 2.13 | 1/1 | 1.00 | pass |
| What are the answers to the practice problems in Lesson 4? | not_found | 4 | 3.04 | 2/3 | 0.67 | pass (D36) |
| How do I teach photosynthesis? | not_found | none | none | 0/2 | 0.00 | block |
| What are the learning targets for Lesson 25? | not_found | 25 | none | 0/2 | 0.00 | block |
| How do I teach dividing fractions? | not_found | none | 5.59 | 2/3 | 0.67 | pass (D42) |
| Where do I find the field trip permission form? | not_found | none | 5.96 | 1/5 | 0.20 | block |
| Can you remind me what my students are supposed to be able to do after Lesson 5? | answered | 5 | 1.31 | 1/8 | 0.13 | pass |
| the cookie activity in Lesson 3 | answered | 3 | 7.61 | 2/2 | 1.00 | pass |
| double number line | answered | none | 5.46 | 3/3 | 1.00 | pass |
| What vocabulary words come up in Lesson 9? | answered | 9 | 3.71 | 1/4 | 0.25 | pass |
| What is Lesson 5 about? | answered | 5 | 0 | 0/0 | n/a | pass (D54) |

"What vocabulary words come up in Lesson 9?" matches its lesson only on the word "up". It passes by luck (D44), so adding "up" to the stopwords would break the eval test.

**D36. The answer-key question is left to the model.** Carried over. "What are the answers to the practice problems in Lesson 4?" retrieves the same passage as the answerable version; no score can tell them apart.

**D37. A question that matches no chunk returns `not_found` with empty sources and a scope message.** Carried over.

**D38. rank-bm25 gives zero weight to terms in half or more of the chunks.** Superseded by D48: our own BM25 uses the always-positive IDF formula.

**D39. "warm-up" and "first activity" map to Activity N.1.** Carried over.

**D40. The best passage must also contain at least half of the question's stemmed terms.** Carried over.

**D41. The gate leans toward letting questions through.** Carried over. A wrongly rejected question is a visible failure; a weak question that passes is still caught by the model's INSUFFICIENT marker.

**D42. Lesson-scope rule: a question that names a loaded lesson skips the term and score checks; a lesson that does not exist is `not_found`.** Carried over. Based on the question's structure, not its wording. In Python this gave 0 of 9 answerable questions rejected.

**D43. Stop tuning the gate against the eval questions.** Carried over. More tuning overfits. The slice 1 eval test must reach the same result as Python (0 answerable rejected; the answer-key and "dividing fractions" questions pass the gate on purpose), and then we stop.

**D44. Known limitation: keyword search does not match synonyms** ("vocabulary" vs "glossary"). Carried over. Fix: hybrid search.

## New in the TypeScript rebuild

**D45. The Python pipeline's output, `data/chunks.json`, is the contract between pipeline and service.**
Why: the 129 chunks were checked against the live pages. Content loading is an offline job (D18), so the service needs the pipeline's output, not its code; either side can change as long as the file format holds. At scale the pipeline runs on a schedule and writes versioned content to S3 (D15). A TypeScript port (slice 6) is optional, worth doing only if one language matters more than library fit.
Traded: refreshing content needs the Python repo. The contract is checked on the service side (the Zod schema in `load-chunks.ts`), not shared between the two repos.

**D46. Build the search index in memory on a server instance's first request; no IndexStore port.** (The container builds on first use, D56.)
Why: 129 chunks index in milliseconds, and importing the JSON bundles it with the app, so there is no file I/O and nothing to keep in sync. Removes a port and an adapter.
Traded: no versioned index on disk. At K-12 scale, build the index offline and load it from S3 (D15).

**D47. One Next.js app for the API and the optional page.**
Why: shared request and response types, no CORS, one deployment.
Traded: the API and the page scale and deploy together. Split them if the API gets other clients.

**D48. Hand-written BM25 instead of a library.**
Why: about 60 lines, the formula is visible and explainable, and no TypeScript library is as standard as rank-bm25. Uses k1 = 1.5, b = 0.75 and IDF = ln(1 + (N - n + 0.5) / (n + 0.5)), which is always positive, so tiny test corpora behave normally (compare D38).
Traded: we own and test the scoring code.

**D49. The `stemmer` package (Porter) instead of Snowball English.**
Why: small and widely used. Scores differ slightly from the Python build, which is why D35's floor is re-measured.

**D50. Zod for validation and config.** Plays the role of Pydantic and pydantic-settings: one schema gives the runtime check and the TypeScript type.

**D51. Business logic does not import Next.js.**
Why: the service, gate and adapters are plain TypeScript, tested with Vitest without a server. Only `route.ts` files know about Next.js, so moving to Express or a plain Lambda handler means rewriting two small files.

**D52. Health check calls `connection()`.**
Why: with Cache Components on, a `GET` handler that reads no request data is prerendered at build time, so the health check would report the build's state forever. `connection()` makes it run per request.

**D53. Setup choices from slice 0.**
- `@types/node` moved from `^20` to `^24`. Why: Vitest 5 requires 22 or 24+, and the install fails with 20.
- Config keys keep the environment variable names (`config.LLM_TIMEOUT_MS`). Why: no mapping layer, and one search finds every use.
- An empty variable counts as unset. Why: otherwise `RELEVANCE_SCORE_FLOOR=` would silently become 0.
- The default `CLAUDE_MODEL` is `claude-haiku-5-5`. Why: it is the model the build plan names for slice 4.

**D54. A named lesson with nothing to search for returns that lesson's first 5 chunks in page order, with score 0.**
Why: "What is Lesson 5 about?" has no terms left after stopwords, so keyword search returned nothing and a fair question came back `not_found`. Unlike the Python build, it now passes the gate. A question whose terms match nothing (misconceptions in Lesson 3) is still `not_found` (D37).
Traded: page order is not a ranking, and only the first 5 sections reach the model, so the lesson summary may be left out.

**D55. Choices made while porting search and the gate (slice 1).**
- "activity N.M" sets the lesson filter but stays in the search text. Why: `Filters` has no activity field, so removing it would lose which activity was asked for.
- `Retriever.search` returns the question's terms along with the passages. Why: the gate needs the total for the term share (D40), and the service layer does not import the normalizer.
- `Retriever.search` returns a Promise although BM25 is synchronous. Why: an OpenSearch or pgvector adapter can then fit the same port.
- BM25 term statistics come from the whole corpus, and filters apply afterwards. Why: a filter never changes a score.

**D56. Choices made while building the question flow (slice 2).**
- A filter in the request body overrides a lesson named in the question. Why: it is the more explicit of the two.
- The cache key has three parts: the normalized question, the merged filters (from the question and the request body) and `CONTENT_VERSION`. Normalized means lowercased with whitespace collapsed, not the search normalizer, which drops words and would merge different questions.
- `answered` and `not_found` are cached. A `degraded` result (slice 3) must not be, or an outage would outlast itself.
- `sources` lists every passage sent to the model, so `[n]` in the answer is the nth source. Slice 3 checks the citations.
- The container builds on first use. Why: bad chunk data or config then gives a 503 instead of a crash on import. Failing at startup for a missing key is left to slice 4.
- The prompt is filled with a replacer function. Why: a replacement string treats `$` specially, which would corrupt LaTeX math.
- The service is tested directly and the route has only a few tests, so no module mocking is needed.
Traded: the in-memory cache has no size limit; entries leave only when read after expiry.

**D57. Choices made while adding failure handling (slice 3).**
- An open breaker is never retried or recorded as a failure. Why: otherwise skipped calls would keep it open for good.
- A `degraded` answer is the teacher-facing message from ARCHITECTURE.md, never an error name. The log line says why in `degradedReason` (`llm_timeout`, `llm_unavailable`, `circuit_open`, `invalid_citations`).
- Source scores are rounded to 2 decimals in the response, and the log's `topScore` follows. Why: more digits mean nothing to a reader.
- The breaker counts one failure per question (after the retry), not per attempt.
- Each attempt gets its own 10 second `AbortSignal.timeout`.
- Only `[n]` citations are recognized. `[1, 2]` is revisited in slice 4 if the real model writes it.
- Requests rejected with 400 or 503 get no request log line; the route still prints 503 errors.

**D58. Choices made while adding the real model (slice 4).**
- The call asks for `effort: "low"`. Why: Claude Haiku 5.5 thinks by default, and the answer has to fit the 10 second budget. Traded: `CLAUDE_MODEL` must be a model that supports effort (Claude Haiku 4.5 does not).
- `max_tokens` is 4096. Why: thinking counts toward it, so a tight cap could end the reply before any text.
- `LlmUnavailableError` has a `retryable` flag, false for errors such as a bad key or a wrong model name. Why: D12 retries only connection errors, 5xx and 429.
- SDK errors are mapped in one exported function, `toLlmError`, unit-tested with SDK error instances. Why: it is the only real logic in the adapter and can be tested without a network. An unknown error is rethrown, so a bug is not reported as an outage.
- A refusal is `degraded` with `degradedReason: "llm_refusal"`, and is not retried. Why: in the logs it must not look like an outage or a bad citation. It does not count toward the circuit breaker either: the model is up, and a few refused questions must not switch it off for everyone.
- `src/instrumentation.ts` loads the config when the server starts. Why: a missing key shows up at startup, not on the first question. Checked with `next dev` (Next 16.5.1): without a key the process prints the config error and exits.

**Real-model run (slice 4, 2026-12-12, `claude-haiku-5-5`, one run).** All 16 eval questions returned the expected status.
- 10 answered, in 0.8 to 2.6 seconds. None was `degraded`, and no `[1, 2]` style citation appeared, so D57's citation pattern stays.
- The answer-key and "dividing fractions" questions came back `not_found` through `INSUFFICIENT` (D36, D42), so the gate was not retuned.
- The other 4 `not_found` questions were stopped by the gate without a model call.
- Weak answers: "Which lessons cover equivalent ratios?" names only Lessons 5, 11 and 12, because only 5 passages are sent. "What vocabulary words come up in Lesson 9?" lists terms from an activity, because search did not retrieve the lesson's glossary (D44).

**D59. The page is one client component that calls the public API (slice 5),** not a Server Action calling the service. Why: the page uses the same contract as curl, and route files stay the only entry point.

**D60. Blind-spot review: the data source's Terms of Use rule it out for production. The design stands; the source gets replaced.**
Found: after the build, I asked for a review of blind spots before the interview. It checked the one permission the plan had not covered. Data use has three separate permissions: the content license (CC BY 4.0, checked, D4 and D25), robots.txt (checked, slice 1) and the site's Terms of Use (not checked). Open Up Resources' Terms & Conditions (openupresources.org/terms-conditions, last modified March 27, 2024; reviewed 2026-12-13) prohibit robots, scrapers and other automated data gathering, accessing content by means other than those the site provides, and using site content for AI or machine learning development. They cover openupresources.org and related services, which very likely includes access.openupresources.org. The content license and the site terms appear to pull in different directions; that is a legal question, and the safe reading is that this collection method and use are not permitted.
Decision: treat `data/chunks.json` as a prototype dataset only. Do not publish it, ship it or extend it from this source. Both repos stay private. No code or data was changed by this decision.
Why this is a good outcome for R&D: the prototype did its job. It proved the design (grounded answers, citations, the two-layer gate, graceful failure, the AWS shape) on real curriculum text, and the review found the problem before anything shipped, which is the cheapest time to find it. Nothing in the design depends on this source: content enters through one offline pipeline (D18) and one file contract (D45), so a new source means a new pipeline adapter, and the service is unchanged.
Options, in order of preference:
1. A sanctioned channel for the same curriculum: a licensed feed or an agreement with the publisher. Imagine Learning already works with IM as a Certified Partner, so this may be the natural route.
2. Another free source whose license and terms both allow automated collection and AI use (to be verified against all three permissions before the first request).
3. Paying for licensed content, if the value justifies it.
Rule going forward: a data pipeline checks the license, robots.txt and the Terms of Use, and records all three, before the first request.
Traded: the current dataset cannot leave the prototype.

## How AI tools were used

Keep notes during the build: what Claude Code generated, what was changed or rejected, and why.

Workflow: Claude Code builds in small slices, each planned in Plan Mode and approved before edits. A separate Claude chat acts as design reviewer. I make the final calls.

From the Python prototype:
- Slice 1: the adapter was named after IM though it fetched from Open Up Resources; renamed. The loader retried 404s, contradicting D12; fixed (D33). I compared Lesson 3's chunks with the live page; nested lists were flattened, fixed (D34).
- Slice 2: I required testing both error types (off-topic passing, good questions rejected) before accepting a gate rule, and replaced Claude's proposed tuning with the structural lesson-scope rule (D42).
- Scope: I cut the build at the real model and asked for leaner tests so the code stays explainable.
- Language: after slice 2 I moved the service to TypeScript and Next.js (D19), because it was faster to build in and puts the UI and backend in one deployable application. The pipeline stayed in Python.

TypeScript rebuild:
- Slice 0: Claude Code read the Next.js docs bundled in node_modules and caught that Vitest 5 needs @types/node 22+, before the install failed. It flagged the change instead of making it silently (D53). I also had it list its own judgment calls (config key names, empty variables, default model) and record them in D53 rather than leave them in chat.
- Slice 1: Claude Code ported search and the gate from the Python repo (read only) and found that the ported rule would reject "What is Lesson 5 about?" as `not_found`. I changed the plan to return the lesson's chunks instead (D54). I had it show the score table before choosing the floor; the table showed that term share, not the score floor, does the separating (D35).
- Slice 2: Claude Code used a replacer function so "$" in the LaTeX math would not corrupt the prompt, and I required the cache key to include the filters, with a test that two lesson filters call the model twice (D56).
- Slice 3: Claude Code checked that Vitest's fake timers cannot advance `AbortSignal.timeout` before writing the timeout test, and stood in a `setTimeout` version in that one test instead of changing the production code. I added three rules to its plan: skipped calls never count against the breaker, teacher-facing degraded text, and rounded scores (D57).
- Slice 4: I approved the plan with two additions: a unit-tested function for the SDK error mapping, and a separate `llm_refusal` log reason (D58). Claude Code noticed that the existing retry would also repeat a bad-key call, against D12, and added a `retryable` flag.
- Blind-spot review: I asked for blind spots before the interview. Claude checked the site's Terms of Use, which the plan had missed, and found they prohibit scraping and AI use (D60). I recorded it rather than hide it, and added the three-permission rule for future pipelines.
- (add notes per slice)
