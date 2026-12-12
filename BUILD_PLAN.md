# Build plan (TypeScript and Next.js rebuild)

Interviews: Rich Tuesday 10:00 AM ET, Amro Tuesday 1:00 PM ET (confirm with Chelsea).

**Scope:** the build ends at slice 4 (real model) plus the README. Slice 5 (a small page) is optional and only if Sunday has time. Slice 6 (loader in TypeScript) is out of scope; describe it instead (D45).

**Schedule:**
- Saturday: slices 0, 1, 2, 3 (about 6 hours)
- Sunday: slice 4, README, then walk through every file. Slice 5 only if all of that is done.
- Monday: rehearse the walkthrough and the failure demo; prepare for Amro.

**Rule for every slice:** if you cannot explain a file in two sentences, ask Claude Code to explain or simplify it before you commit.

## How to run each slice in Claude Code

1. Open the project in VS Code and open the Claude Code panel.
2. Switch to Plan Mode (Shift+Tab). Use Sonnet.
3. Paste the slice prompt below.
4. Read the plan. Bring it to the design-review chat if anything looks off. Correct it, then approve.
5. Review each diff. Ask "explain this" for anything unclear before accepting.
6. Run the checks yourself: `npm test && npm run lint && npx tsc --noEmit`.
7. Commit and push: `git add . && git commit -m "Slice N: <what it does>" && git push`.
8. Add a line to "How AI tools were used" in DECISIONS.md if something interesting happened.

If a slice goes off the rails, do not keep patching. Run `git restore . && git clean -fd` to return to the last commit, and restart the slice with a clearer prompt.

## Done before the build (Friday)

- Scaffolded with `create-next-app` (TypeScript, App Router, `src/`, ESLint, Tailwind, npm). Turbopack and Cache Components are on by default.
- Pushed to GitHub: `aillon/lesson-prep-assistant-next`.
- Copied from the Python repo: `data/chunks.json` (129 chunks), `tests/eval-questions.json` (15 questions, converted from YAML), `tests/fixtures/` (saved lesson pages, for slice 6), `content/units.yaml`.
- Added CLAUDE.md, ARCHITECTURE.md, DECISIONS.md, this plan, and `!.env.example` to `.gitignore`.

## Slice 0: Test setup and skeleton (Saturday, about 45 minutes)

> Read CLAUDE.md, ARCHITECTURE.md and DECISIONS.md. Implement slice 0 only:
> 1. Install vitest as a dev dependency, and zod, stemmer and @anthropic-ai/sdk as dependencies. Nothing else.
> 2. Add vitest.config.ts that resolves the `@/` alias to `src/`, and an `npm test` script (`vitest run`).
> 3. Create `src/lib/config.ts`: parse the environment variables listed in CLAUDE.md with Zod, with defaults (LLM_PROVIDER=mock, MOCK_LLM_MODE=normal, LLM_TIMEOUT_MS=10000, RELEVANCE_MIN_TERMS=1, RELEVANCE_SCORE_FLOOR=0.5, RELEVANCE_MIN_TERM_SHARE=0.5, CACHE_TTL_S=3600, MAX_QUESTION_CHARS=500, CONTENT_VERSION=g6-u2-v1). Fail with a clear message if LLM_PROVIDER=claude and no key is set.
> 4. Create `src/lib/domain/` types: Chunk (camelCase), Passage (a chunk plus score and matched terms), Filters, AskResult, and typed errors (LlmTimeoutError, LlmUnavailableError). Add a function that loads `data/chunks.json` and maps its snake_case keys to Chunk, with a check that fails clearly on bad data.
> 5. Add `.env.example` with no real values.
> 6. Tests: config defaults and the missing-key failure; the chunk loader returns 129 chunks with the expected fields.
> Explain each TypeScript idiom you use in one line relative to Java.

Check: `npm test` passes; `npx tsc --noEmit` is clean.

## Slice 1: Search and relevance gate (Saturday, about 2 hours)

This ports Python slice 2. The rules are already decided (D35 to D43); the numbers are re-measured.

> Implement slice 1: search and the relevance gate. Do not build the API yet.
> 1. `adapters/text-normalizer.ts`: lowercase, strip LaTeX commands and blank placeholders like `\boxed{\phantom{...}}` and runs of underscores, drop common English stopwords, stem with `stemmer`. Index text = normalized chunk text + lesson title + section name. Keep the original text for display.
> 2. `ports/retriever.ts` and `adapters/bm25-retriever.ts`: hand-written BM25 per D48 (k1 1.5, b 0.75, always-positive IDF), built in memory from the chunks, with filters by grade, unit and lesson. Returns the top 5 passages with score and matched terms; only chunks that match at least one term.
> 3. `service/query-parser.ts`: detect "lesson N" and "activity N.M" and turn them into filters, removing them from the search text; map "warm-up" and "first activity" to Activity N.1 when one lesson is named (D39).
> 4. `service/relevance-gate.ts`: the lesson-scope rule (D42), then the D35 and D40 checks for questions that name no lesson.
> 5. First, write a small script or test that prints the best score and matched-term share for all 15 questions in `tests/eval-questions.json`, and show me the table before choosing RELEVANCE_SCORE_FLOOR. Then set the floor and write the eval test: every answerable question has an expected lesson in the top 5 and passes the gate; every not_found question fails the gate, except the answer-key and "dividing fractions" questions, which pass on purpose (D36, D42).
> 6. Unit tests: BM25 ranks an exact match first on a small corpus; the parser extracts lesson and activity filters; the gate passes a loaded lesson, rejects Lesson 25, and applies the term rules otherwise.
> Record the measured scores and the chosen floor in DECISIONS.md D35.

Check: the score table makes sense to you, and the eval test reaches the Python result (0 answerable questions rejected). Then stop tuning (D43).

## Slice 2: The question flow with the mock model (Saturday, about 2 hours)

> Implement slice 2: `ports/llm-client.ts` and `ports/cache.ts`; `adapters/mock-llm.ts` (normal mode only: answers from the passages it is given and cites [1]); `adapters/memory-cache.ts` (Map with TTL); `prompts/answer-prompt.ts`; `container.ts` with `getQaService()`; `service/qa-service.ts` implementing flow B steps 1 to 6 (no retries or circuit breaker yet); `src/app/api/ask/route.ts` (POST) and `src/app/api/health/route.ts` (GET, calls `await connection()` first, per D52). Read `node_modules/next/dist/docs/app/getting-started/route-handlers.md` before writing the routes.
> The prompt tells the model to answer only from the numbered passages, cite them as [1], [2], and reply with exactly INSUFFICIENT when they do not answer the question; map that to not_found. Include the attribution in every response. Cache key: normalized question + filters + CONTENT_VERSION.
> Tests (call the exported POST with `new Request(...)`): answered with sources; not_found with closest passages; not_found with the scope message; INSUFFICIENT mapped to not_found; empty question 400; oversized question 400; invalid JSON 400; second identical request is a cache hit.

Check: `npm run dev`, then try the eval questions with curl (command in CLAUDE.md). Read one full response and confirm the sources point to the right lessons.

## Slice 3: Failure handling (Saturday, about 1.5 hours)

The most important slice for the brief. Do not cut it.

> Implement slice 3: MockLLM modes slow (sleeps past the timeout), down (throws unavailable) and garbage (cites passages that were not sent); the 10 second timeout with `AbortSignal.timeout`; one jittered retry on fast failures only (D12); `service/circuit-breaker.ts` (5 failures in 60 seconds opens it for 30 seconds, module-level state, D13); citation verification (D10); cache fail-open (D14); one JSON log line per request with requestId, status, per-step timings, topScore, cacheHit, model. One focused test per failure mode in ARCHITECTURE.md section 4. Use fake timers for the timeout and breaker tests so they run fast.

Check: restart `npm run dev` with `MOCK_LLM_MODE=slow`, then `down`, then `garbage`, and watch the response and the log line each time. This is your live demo.

## Slice 4: Real model (Sunday, about 1 hour)

> Implement slice 4: `adapters/claude-llm.ts` using @anthropic-ai/sdk, with the key and model from config. Set the SDK's own retries to 0 so our retry policy (D12) is the only one, and pass our timeout. Map SDK errors to LlmTimeoutError and LlmUnavailableError. Tests still use MockLLM only.

Put your key in `.env.local` (`LLM_PROVIDER=claude`, `ANTHROPIC_API_KEY=...`, `CLAUDE_MODEL=claude-haiku-5-5`). Check: answerable eval questions return grounded answers with valid citations; the answer-key and "dividing fractions" questions come back not_found through the INSUFFICIENT marker (D36, D42). Record what happened in DECISIONS.md. Do not retune the gate unless the model layer clearly fails.

## README (Sunday, about 45 minutes)

- What it is, who it is for, the brief it answers, and that it is a rebuild of the Python prototype (link both repos)
- How to run: `npm install`, `.env.local`, `npm run dev`, curl examples, switching MOCK_LLM_MODE
- The attribution line, including "Download at openupresources.org."
- Links to ARCHITECTURE.md and DECISIONS.md
- Known limitations: student pages only, keyword search misses synonyms, math as LaTeX, small eval set, per-instance breaker and cache, loader still in Python
- Next steps: loader in TypeScript, licensed teacher content, hybrid search, semantic cache, conversation memory, CDK or SST deployment

## Slice 5: Small page (optional, Sunday if time)

> Implement slice 5: replace `src/app/page.tsx` with a client component: a question box, the answer, source cards (lesson, section, snippet, link), distinct notes for not_found and degraded, and the latency. It calls POST /api/ask and reuses the AskResult type. Tailwind only, no new dependencies. No tests beyond a quick manual check.

## Slice 6: Loader in TypeScript (out of scope)

Port Python slice 1 with cheerio, using `tests/fixtures/` for parser tests. Describe it in the interview instead of building it (D45).

## Rehearsal (Monday)

- Walk through every file and say what it does and why in two sentences.
- 5 minute walkthrough: problem and user, the flow, a live failure demo, AWS and scaling, how AI tools were used, and why you switched from Python (D19).
- Honest answers ready: time spent, what you would change, and your plan for the Python gap.
