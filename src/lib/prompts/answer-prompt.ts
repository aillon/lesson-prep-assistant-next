export const ANSWER_PROMPT = `You help a math teacher prepare a lesson.

Answer the question using only the numbered passages below. Do not use other knowledge.
After each statement, cite the passage it came from, like [1] or [2].
If the passages do not answer the question, reply with exactly INSUFFICIENT and nothing else.

Passages:
{passages}

Question: {question}`;
