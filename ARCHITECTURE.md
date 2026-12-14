# Architecture: Lesson Prep Assistant (Grade 6 math)

The question-answering service, in TypeScript and Next.js. The Python data pipeline that produced its content is in `aillon/lesson-prep-assistant`, along with the first, Python version of the service. Stack choices and simplifications are recorded in `DECISIONS.md` (D19, D45 to D52).

## 1. Users and requirements

**Primary user:** a Grade 6 math teacher preparing to teach a unit, typically evenings or Sunday night.
**Out of scope:** students, coaches, administrators, login, multi-turn conversation, content editing.
**Loaded now:** Grade 6, Unit 2 (Introducing Ratios): 17 lessons, 129 chunks. Designed for all of K-12 (D5).

### Example questions (also the evaluation set)

Content is the public student pages only, because the teacher guide requires a login (D24). Questions that need teacher-only content are expected to return `not_found`. The full set of 16 questions is in `tests/eval-questions.json`.

1. What are the learning targets for Lesson 5?
2. What misconceptions should I watch for in Lesson 3? (Expected `not_found`: teacher-only content.)
3. What practice problems does Lesson 4 have?
4. Which lessons cover equivalent ratios?
5. What do students do in the first activity of Lesson 2?
6. What is the summary of Lesson 7?
7. What are the answers to the practice problems in Lesson 4? (Expected `not_found`: answer keys are teacher-only.)
8. How do I teach photosynthesis? (Must return `not_found`.)

### Functional requirements

| ID | Requirement |
|---|---|
| F1 | A teacher asks a question in plain English and gets an answer |
| F2 | Every answer shows its sources: grade, unit, lesson, section, link |
| F3 | If the content does not support an answer, say so and show the closest passages when any match; if nothing matches, return `not_found` with empty sources and a message naming the loaded grade and unit |
| F4 | Optional filter by grade, unit or lesson |

### Non-functional requirements

| Area | Requirement |
|---|---|
| Grounding | Answers use only retrieved curriculum text |
| Failure | Model slow or down: still return relevant passages with a clear note |
| Validation | Reject empty or over-500-character questions with a helpful message |
| Speed | Most answers under 5 seconds; model timeout 10 seconds |
| Cost | Repeated questions served from cache |
| Privacy | No personal data logged; no student data in the system |
| Licensing | Open Up Resources 6-8 Math, 1st and 2nd Editions only (CC BY 4.0), with attribution (D4, D24 to D27) |

### Scale assumptions

- 50,000 teachers across many districts
- Spiky usage: Sunday evenings and back-to-school; near zero at night and in summer
- Peak about 500 questions per minute (about 8 per second)

These are stated assumptions, not measured data.

## 2. Request flow

### Flow A: content loading (offline)

Done by the Python data pipeline in `aillon/lesson-prep-assistant`. Its output, `data/chunks.json`, is the contract between pipeline and service (D45). A TypeScript port with cheerio (slice 6) is optional.

1. Fetch the lesson pages listed in `content/units.yaml` (polite: 1 request per second, no redirects followed).
2. Clean each page into curriculum sections (learning targets, activities, summary, glossary, practice problems). Student pages only (D24); assessments skipped (D27).
3. Chunk by section. Tag each chunk with a stable id (for example `g6-u2-l3-activity-3.2`), grade, unit, lesson, lesson title, section, URL.

The search index is built in memory from the chunks when the server instance starts (D46).

### Flow B: answering a question (`POST /api/ask`)

1. Validate input with Zod (empty, over 500 characters, bad JSON) -> 400 with a helpful message
2. Parse: pull "Lesson N" or "Activity N.M" out of the question as a filter, map "warm-up" and "first activity" to Activity N.1 (D39); filters sent in the request override it (D56)
3. Check cache (key: normalized question + merged filters + content version) -> hit returns stored answer; on a miss, search and take the top 5 passages
4. Relevance gate (D42), no model call when it fails:
   - Names a lesson that exists: pass, and let the model decide. With no search terms left after stopwords, the passages are the lesson's first 5 chunks (D54); with terms that match nothing, `not_found`
   - Names a lesson that does not exist: `not_found`
   - Names no lesson: the best passage must match at least 1 query term, reach the score floor, and match at least half of the stemmed query terms
   - The gate leans toward passing (D41); the model's INSUFFICIENT marker is the second layer
5. Call the model: 10 second timeout, one retry on fast failures, circuit breaker -> failure returns `degraded` with passages
6. Verify citations, cache the result, return answer with sources

### Response shape

```json
{
  "status": "answered | not_found | degraded",
  "answer": "...",
  "sources": [
    {"id": "g6-u2-l3-activity-3.2", "grade": 6, "unit": 2, "lesson": 3,
     "section": "Activity 3.2: Powdered Drink Mix",
     "snippet": "...", "url": "https://...", "score": 4.12}
  ],
  "attribution": "Open Up Resources 6-8 Math, 1st and 2nd Editions, ... Download at openupresources.org.",
  "latencyMs": 1840
}
```

`score` is a raw BM25 score, not a 0 to 1 value: it depends on question length and word rarity (D35).

HTTP codes: 200 for `answered`, `not_found` and `degraded`; 400 for invalid input; 503 if search itself is unavailable. `GET /api/health` returns 200 with the chunk count and content version, or 503.

## 3. Components (ports and adapters)

| Component | File | Responsibility |
|---|---|---|
| Route handlers | `src/app/api/*/route.ts` | Parse, validate with Zod, call the service, return JSON |
| QA service | `service/qa-service.ts` | Runs flow B |
| Query parser | `service/query-parser.ts` | Pulls lesson and activity filters out of the question |
| Relevance gate | `service/relevance-gate.ts` | Decides whether search results justify a model call |
| Circuit breaker | `service/circuit-breaker.ts` | Skips the model after repeated failures |
| Retriever (port) | `ports/retriever.ts` | Question + filters -> scored passages |
| LLMClient (port) | `ports/llm-client.ts` | Prompt -> text, or typed error |
| Cache (port) | `ports/cache.ts` | Get/put answers by key |
| Config | `config.ts` | All settings from environment variables, validated once |
| Container | `container.ts` | Picks adapters from config, one set per server instance |

| Port | Built now | AWS / at scale |
|---|---|---|
| Retriever | Bm25Retriever (in memory, hand-written) | OpenSearch or pgvector (hybrid search) |
| LLMClient | MockLLM, ClaudeLLM | BedrockLLM |
| Cache | MemoryCache (module-level Map) | DynamoDBCache (TTL) |
| Content | `data/chunks.json` bundled at build | Versioned chunks or index in S3 (D46) |

## 4. Failure modes

| # | Failure | Detection | Behavior | Teacher sees |
|---|---|---|---|---|
| 1 | Empty question | Zod | 400 | "Please type a question." |
| 2 | Over 500 characters | Zod | 400 | "Questions are limited to 500 characters..." |
| 3 | Off-topic question | Relevance gate | `not_found`, no model call | "I couldn't find that..." + closest passages, or the loaded grade and unit when nothing matches |
| 4 | Passages don't answer it | Model returns the INSUFFICIENT marker | `not_found` | Same as above |
| 5 | Model timeout | 10s `AbortSignal` timeout | No retry, `degraded` | Passages + "summary isn't available right now" |
| 6 | Model 5xx / 429 / connection error, or another API error (400, 401, 404) | Typed error, with a `retryable` flag | 5xx, 429 and connection errors: one jittered retry, then `degraded`. 400, 401 and 404: no retry, `degraded` (D58) | Same as above |
| 7 | Repeated model failures | Circuit breaker (5 in 60s) | Skip model for 30s | Same, instantly |
| 8 | Invalid citation | Citation check | Drop it; none left -> `degraded` | Only verified citations |
| 9 | Cache unavailable | Exception | Fail open | Nothing; slightly slower |
| 10 | Bad or missing chunk data | Load check on the first request (the container builds on first use, D56) | Health check 503; ask returns 503 | "Temporarily unavailable" |
| 11 | Missing key / bad config | Zod config check | Refuse to start | Caught before deployment |
| 12 | Model refuses the request | Stop reason `refusal` | `degraded` (`llm_refusal`), no retry, not counted by the circuit breaker (D58) | Same as 5 |

MockLLM modes `normal`, `slow`, `down`, `garbage` (set by `MOCK_LLM_MODE`) drive tests and the live failure demo.

**Observability:** one JSON log line per request (requestId, status, per-step timings, topScore, cacheHit, model, and when they happen degradedReason and cacheError). Never the question text. Alarms on the `degraded` rate (model trouble) and the `not_found` rate (content gaps); `not_found` questions feed a content-gap report for the curriculum team.

## 5. AWS design

Design only. Nothing is deployed and no CDK code is written (D23).

**Request path:** Browser -> CloudFront (CDN, WAF, rate limiting) -> Lambda running the Next.js server (packaged with OpenNext; AWS Amplify Hosting is the managed alternative) -> DynamoDB cache, S3 content, Bedrock (Claude).
**Static assets:** the optional page's assets go to S3 behind the same CloudFront distribution.
**Content loading:** EventBridge Scheduler -> loader Lambda -> S3 raw pages and versioned chunks -> pointer update. The question Lambda reads content but never writes it.
**Secrets and auth:** Bedrock via IAM (no key). Secrets Manager for any third-party key. Cognito for teacher login (future).
**Observability:** CloudWatch logs, metrics, alarms; X-Ray tracing.
**IaC:** AWS CDK (TypeScript, same language as the app), or SST, which wraps OpenNext and CDK.

### Key decisions

- DynamoDB with TTL as the cache instead of ElastiCache: no VPC, so no NAT gateway, and zero cost when idle (D21).
- Bedrock in AWS, Claude API locally: same port, two adapters (D22).
- Timeouts budgeted from the outside in: Lambda timeout 30s > model 10s + one fast retry.
- One Next.js deployment for the API and the optional page; split the API into its own service only if it needs to scale or deploy separately (D47).

### Scaling

- Peak 8 requests/second x about 3 seconds each = about 25 concurrent Lambdas. Compute is not the constraint.
- The constraint is the model: provider rate limits and token cost. Levers: cache, relevance gate, short prompts (5 passages), Bedrock quota planning before back-to-school.
- Module-level state (cache, circuit breaker) is per Lambda instance. Shared state moves to DynamoDB at scale (D13).
- All of K-12 is about 1,500 lessons and roughly 15,000 chunks: still fine for in-memory BM25, but build the index offline and load it from S3 instead of building it at cold start (D46). Move to OpenSearch or pgvector for search quality (hybrid keyword and embedding search), not for size.
- Cold starts: Node with a 129-chunk index is fast; schedule provisioned concurrency for the Sunday-evening peak.
