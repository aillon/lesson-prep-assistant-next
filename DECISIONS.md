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

**D19. TypeScript and Next.js route handlers.** Changed (was Python and FastAPI).
Why: the Python prototype reached search and the relevance gate (slices 1 and 2), but I was producing code I could not yet defend line by line in Python. The interview is about explaining decisions, so I rebuilt it in a stack I know: React and Next.js are in my background and in the job description. The design, data and decisions carry over unchanged. The Python repo stays as the record of that work and of my Python learning.
Traded: Python is the role's main language; that gap is real and I address it directly rather than through this project.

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

**D35. Gate floors: at least 1 matched query term and a minimum best score.** Carried over as a rule; the number must be re-measured. In Python, answerable questions scored 1.57 to 7.37 and off-topic questions with no shared words scored 0, so a 0.5 floor was a safety net. Our hand-written BM25 and a different stemmer give different scores (D49), so slice 1 re-measures before choosing the floor.

**D36. The answer-key question is left to the model.** Carried over. "What are the answers to the practice problems in Lesson 4?" retrieves the same passage as the answerable version; no score can tell them apart.

**D37. A question that matches no chunk returns `not_found` with empty sources and a scope message.** Carried over.

**D38. rank-bm25 gives zero weight to terms in half or more of the chunks.** Superseded by D48: our own BM25 uses the always-positive IDF formula.

**D39. "warm-up" and "first activity" map to Activity N.1.** Carried over.

**D40. The best passage must also contain at least half of the question's stemmed terms.** Carried over.

**D41. The gate leans toward letting questions through.** Carried over. A wrongly rejected question is a visible failure; a weak question that passes is still caught by the model's INSUFFICIENT marker.

**D42. Lesson-scope rule: a question that names a loaded lesson skips the term and score checks; a lesson that does not exist is `not_found`.** Carried over. Based on the question's structure, not its wording. In Python this gave 0 of 9 answerable questions rejected.

**D43. Stop tuning the gate against 15 questions.** Carried over. More tuning overfits. The slice 1 eval test must reach the same result as Python (0 answerable rejected; the answer-key and "dividing fractions" questions pass the gate on purpose), and then we stop.

**D44. Known limitation: keyword search does not match synonyms** ("vocabulary" vs "glossary"). Carried over. Fix: hybrid search.

## New in the TypeScript rebuild

**D45. Reuse the Python loader's output instead of porting the loader first.**
Why: the 129 chunks in `data/chunks.json` are plain JSON and were checked against the live pages in the Python build. Porting the loader would spend the first day recreating data we already have. Content loading is an offline job (D18), so a different language for it is a normal setup.
Traded: until slice 6, refreshing content needs the Python repo.

**D46. Build the search index in memory when the server instance starts; no IndexStore port.**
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

## How AI tools were used

Keep notes during the build: what Claude Code generated, what was changed or rejected, and why.

Workflow: Claude Code builds in small slices, each planned in Plan Mode and approved before edits. A separate Claude chat acts as design reviewer. I make the final calls.

From the Python prototype:
- Slice 1: the adapter was named after IM though it fetched from Open Up Resources; renamed. The loader retried 404s, contradicting D12; fixed (D33). I compared Lesson 3's chunks with the live page; nested lists were flattened, fixed (D34).
- Slice 2: I required testing both error types (off-topic passing, good questions rejected) before accepting a gate rule, and replaced Claude's proposed tuning with the structural lesson-scope rule (D42).
- Scope: I cut the build at the real model and asked for leaner tests so the code stays explainable.
- Language: after slice 2 I switched to TypeScript (D19) because I could not yet explain the Python line by line.

TypeScript rebuild:
- Slice 0: Claude Code read the Next.js docs bundled in node_modules and caught that Vitest 5 needs @types/node 22+, before the install failed. It flagged the change instead of making it silently (D53). I also had it list its own judgment calls (config key names, empty variables, default model) and record them in D53 rather than leave them in chat.
- (add notes per slice)
