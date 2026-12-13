# Lesson Prep Assistant

A question-answering service for math teachers. A teacher asks about a lesson and gets an answer grounded in the curriculum text, with citations to the lesson and section it came from.

- **For:** a Grade 6 math teacher preparing to teach a unit.
- **Loaded:** Open Up Resources 6-8 Math, Grade 6 Unit 2 (Introducing Ratios), public student pages only: 17 lessons, 129 chunks.
- **Flow:** `POST /api/ask` searches the lesson text (BM25), applies a relevance gate, asks the model, then checks its citations.

## The brief

An interview task of about 60 minutes, with shortcuts expected: a question-answering service over an open dataset, with AWS integration in theory only.

This repo is the question-answering service, in TypeScript and Next.js. The data pipeline that built its content is in Python, in a separate repo. Its output, `data/chunks.json`, is the contract between the two ([D45](DECISIONS.md)).

- This repo: [github.com/aillon/lesson-prep-assistant-next](https://github.com/aillon/lesson-prep-assistant-next)
- Data pipeline, and the first Python version of the service: [github.com/aillon/lesson-prep-assistant](https://github.com/aillon/lesson-prep-assistant)

## Run it

Needs Node.js 22.12 or newer. No API key is needed: the default model is a mock.

```bash
npm install
cp .env.example .env.local
npm run dev
```

Then open [http://localhost:3000](http://localhost:3000) to ask in the browser, or use curl.

In a second terminal:

```bash
# Health check
curl localhost:3000/api/health

# Answered, with sources
curl -X POST localhost:3000/api/ask -H 'Content-Type: application/json' \
  -d '{"question":"What are the learning targets for Lesson 5?"}'

# Not found
curl -X POST localhost:3000/api/ask -H 'Content-Type: application/json' \
  -d '{"question":"How do I teach photosynthesis?"}'

# With a filter (grade, unit or lesson)
curl -X POST localhost:3000/api/ask -H 'Content-Type: application/json' \
  -d '{"question":"What is the summary?","filters":{"lesson":7}}'
```

A response is `{ status, answer, sources[], attribution, latencyMs }`. `status` is one of:

- `answered`: the answer cites its sources; `[1]` is the first one.
- `not_found`: the materials do not support an answer. The closest passages are included when any match.
- `degraded`: the model failed, so you get the passages without a summary (still HTTP 200).

Checks: `npm test`, `npm run lint`, `npx tsc --noEmit`. Tests use the mock model only.

## Failure demo

Restart the dev server with a mock mode, then ask an answerable question. Each request logs one JSON line in the server terminal.

```bash
MOCK_LLM_MODE=down npm run dev
```

| `MOCK_LLM_MODE` | The mock model | You see |
|---|---|---|
| `normal` (default) | replies and cites `[1]` | `answered` |
| `slow` | never replies | `degraded` after 10 seconds (`llm_timeout`) |
| `down` | is unavailable | `degraded` after one retry (`llm_unavailable`); after 5 failures the circuit breaker skips the model for 30 seconds (`circuit_open`) |
| `garbage` | cites a passage that was never sent | `degraded` (`invalid_citations`) |

The names in parentheses are the `degradedReason` in the log line.

## Real model

In `.env.local`, set these and restart:

```
LLM_PROVIDER=claude
ANTHROPIC_API_KEY=your-key
```

`CLAUDE_MODEL` defaults to `claude-haiku-5-5`. Another model must support the `effort` setting. All other settings are in [.env.example](.env.example).

### Results with the real model

One run of the 16 evaluation questions on 2026-12-12 with `claude-haiku-5-5` ([D58](DECISIONS.md)):

- All 16 returned the expected status.
- 10 were answered, in 0.8 to 2.6 seconds. None was `degraded`.
- 2 passed the gate and the model replied that the passages were not enough (`not_found`).
- 4 were stopped by the gate with no model call (`not_found`).

The expected status is right in all 16, but two answers are weak (below). This is one run on a small set, not a quality measure.

## Design

- [ARCHITECTURE.md](ARCHITECTURE.md): request flow, components, failure modes and the AWS design (not built).
- [DECISIONS.md](DECISIONS.md): each decision, why, and what it traded away.

## Known limitations

Two weak answers from the real-model run:

| Question | What is weak | Next step |
|---|---|---|
| Which lessons cover equivalent ratios? | Names only Lessons 5, 11 and 12, because only 5 passages are sent to the model. | For questions across lessons, retrieve more passages and group them by lesson. |
| What vocabulary words come up in Lesson 9? | Lists terms from an activity, because search did not retrieve the lesson's glossary. | Hybrid search (keyword and meaning). |

In general:

- **The prototype's data source can't be used in production.** The content is CC BY 4.0, but the source site's Terms of Use prohibit scraping and AI use. A pre-interview blind-spot review found this; the design is unaffected, and the source gets replaced. See [D60](DECISIONS.md).
- Student pages only. Teacher guide content, such as misconceptions and answer keys, is not loaded.
- Keyword search misses synonyms ("vocabulary" does not match "glossary").
- Math is kept as LaTeX text.
- The evaluation set is small: 16 questions.
- The circuit breaker and the cache are per server instance.
- Refreshing content means running the Python pipeline and copying its output here. The file format is checked on this side only, not shared as a schema.

## Next steps

- Source the content through a sanctioned channel: a licensing agreement, another free source that passes all three checks (license, robots.txt, Terms of Use), or paid content (D60).
- Run the pipeline on a schedule and deliver versioned content to S3.
- Add licensed teacher content.
- Hybrid search.
- Semantic cache.
- Conversation memory.
- Deploy with CDK or SST.

## How I built it

The task asked for about 60 minutes. I spent more. I wanted to learn Python, so I started there. The data pipeline stayed in Python. I started the service in Python too and reached search and the relevance gate, then moved it to TypeScript and Next.js. Next.js was faster for me to build in, and it puts the user interface and the backend in one application with shared types and one deployment. Python stays where data libraries matter; Next.js runs the business application.

I used Claude Code in small slices, each planned and approved before any edit, with a separate Claude chat as design reviewer. I made the final calls. What was generated, changed and rejected is in the [AI notes](DECISIONS.md#how-ai-tools-were-used).

## Attribution

Open Up Resources 6-8 Math, 1st and 2nd Editions, © Open Up Resources, licensed under CC BY 4.0, based on IM 6-8 Math authored by Illustrative Mathematics. Download at openupresources.org.
