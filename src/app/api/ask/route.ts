/**
 * POST /api/ask: the entry point. Validates the request with Zod (400 with a teacher-facing
 * message), then calls the service; anything unexpected becomes a 503.
 * Explained in CONCEPTS.md, sections 1 and 2. Decisions: D50, D51, D57.
 */

import { z } from "zod";
import { getConfig, getQaService } from "@/lib/container";

export async function POST(request: Request): Promise<Response> {
  try {
    const body: unknown = await request.json().catch(() => undefined);
    if (body === undefined) {
      return badRequest('Send a JSON body like {"question": "..."}.');
    }
    const parsed = askSchema(getConfig().MAX_QUESTION_CHARS).safeParse(body);
    if (!parsed.success) {
      return badRequest(parsed.error.issues[0].message);
    }
    const { question, filters } = parsed.data;
    return Response.json(await getQaService().ask(question, filters));
  } catch (error) {
    console.error(error);
    return Response.json({ error: "Temporarily unavailable." }, { status: 503 });
  }
}

function askSchema(maxChars: number) {
  const number = z.number().int().positive().optional();
  return z.object(
    {
      question: z
        .string({ error: "Please type a question." })
        .trim()
        .min(1, "Please type a question.")
        .max(maxChars, `Questions are limited to ${maxChars} characters.`),
      filters: z.object({ grade: number, unit: number, lesson: number }).optional(),
    },
    { error: 'Send a JSON body like {"question": "..."}.' },
  );
}

function badRequest(message: string): Response {
  return Response.json({ error: message }, { status: 400 });
}
