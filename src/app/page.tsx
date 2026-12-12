"use client";

import { useState, type SubmitEvent } from "react";
import type { AskResult, AskStatus, Source } from "@/lib/domain/types";

const EXAMPLES = [
  "What are the learning targets for Lesson 5?",
  "How do I teach photosynthesis?",
  "What are the answers to the practice problems in Lesson 4?",
];

const UNAVAILABLE = "Temporarily unavailable.";

const NOTES: Partial<Record<AskStatus, { title: string; style: string }>> = {
  not_found: {
    title: "Not found in the loaded lessons",
    style: "border-zinc-400 bg-zinc-500/10",
  },
  degraded: {
    title: "Summary unavailable",
    style: "border-amber-500 bg-amber-500/10",
  },
};

export default function Home() {
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<AskResult>();
  const [error, setError] = useState<string>();

  async function handleSubmit(event: SubmitEvent) {
    event.preventDefault();
    setLoading(true);
    setResult(undefined);
    setError(undefined);
    try {
      setResult(await askQuestion(question));
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : UNAVAILABLE);
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 py-10">
      <h1 className="text-2xl font-semibold">Lesson Prep Assistant</h1>
      <form onSubmit={handleSubmit} className="flex flex-col gap-3">
        <label htmlFor="question" className="font-medium">
          Your question about a lesson
        </label>
        <textarea
          id="question"
          rows={3}
          value={question}
          onChange={(event) => setQuestion(event.target.value)}
          className="w-full rounded border border-zinc-400 bg-transparent p-3"
        />
        <ExampleButtons onPick={setQuestion} />
        <button
          type="submit"
          disabled={loading || !question.trim()}
          className="self-start rounded bg-foreground px-5 py-2 font-medium text-background disabled:opacity-40"
        >
          {loading ? "Asking..." : "Ask"}
        </button>
      </form>
      {error && (
        <p role="alert" className="text-red-600">
          {error}
        </p>
      )}
      {result && <ResultView result={result} />}
    </main>
  );
}

/** Throws an Error whose message can be shown to the teacher. */
async function askQuestion(question: string): Promise<AskResult> {
  const response = await fetch("/api/ask", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ question }),
  }).catch(() => undefined);
  const body = await response?.json().catch(() => undefined);
  if (!response?.ok || !body) {
    throw new Error(body?.error ?? UNAVAILABLE);
  }
  return body;
}

function ExampleButtons({ onPick }: { onPick: (question: string) => void }) {
  return (
    <div className="flex flex-wrap gap-2">
      {EXAMPLES.map((example) => (
        <button
          key={example}
          type="button"
          onClick={() => onPick(example)}
          className="rounded-full border border-zinc-400 px-3 py-1 text-left text-sm hover:bg-zinc-500/10"
        >
          {example}
        </button>
      ))}
    </div>
  );
}

function ResultView({ result }: { result: AskResult }) {
  const note = NOTES[result.status];
  return (
    <section aria-label="Answer" className="flex flex-col gap-4">
      {note && <p className={`rounded border-l-4 p-3 font-medium ${note.style}`}>{note.title}</p>}
      <p className="whitespace-pre-wrap">{result.answer}</p>
      {result.sources.length > 0 && (
        <ol className="flex flex-col gap-3">
          {result.sources.map((source, index) => (
            <SourceCard key={source.id} number={index + 1} source={source} />
          ))}
        </ol>
      )}
      <p className="text-sm text-zinc-500">Answered in {result.latencyMs} ms</p>
      <p className="text-xs text-zinc-500">{result.attribution}</p>
    </section>
  );
}

/** The number matches the "[n]" citations in the answer. */
function SourceCard({ number, source }: { number: number; source: Source }) {
  return (
    <li className="rounded border border-zinc-300 p-3 dark:border-zinc-700">
      <p className="font-medium">
        [{number}] Lesson {source.lesson}: {source.section}
      </p>
      <p className="my-2 text-sm break-words text-zinc-600 dark:text-zinc-400">{source.snippet}</p>
      <a
        href={source.url}
        target="_blank"
        rel="noopener noreferrer"
        className="text-sm underline"
      >
        Open lesson {source.lesson}
      </a>
    </li>
  );
}
