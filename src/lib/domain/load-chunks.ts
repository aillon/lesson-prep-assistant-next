import { z } from "zod";
import chunksJson from "../../../data/chunks.json";
import type { Chunk } from "./types";

// One row of data/chunks.json (snake_case, written by the Python loader), mapped to Chunk.
const chunkRowSchema = z
  .object({
    id: z.string().min(1),
    grade: z.number().int(),
    unit: z.number().int(),
    lesson: z.number().int(),
    lesson_title: z.string().min(1),
    section: z.string().min(1),
    url: z.url(),
    text: z.string().min(1),
  })
  .transform(({ lesson_title, ...row }): Chunk => ({ ...row, lessonTitle: lesson_title }));

const chunkFileSchema = z.array(chunkRowSchema).min(1);

export function loadChunks(raw: unknown = chunksJson): Chunk[] {
  const result = chunkFileSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Bad chunk data:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
