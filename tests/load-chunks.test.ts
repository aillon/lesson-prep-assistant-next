import { describe, expect, it } from "vitest";
import { loadChunks } from "@/lib/domain/load-chunks";

describe("loadChunks", () => {
  it("loads all 129 chunks with camelCase fields", () => {
    const chunks = loadChunks();

    expect(chunks).toHaveLength(129);
    expect(chunks[0]).toEqual({
      id: "g6-u2-l1-learning-targets",
      grade: 6,
      unit: 2,
      lesson: 1,
      lessonTitle: "Introducing Ratios and Ratio Language",
      section: "Learning targets",
      url: "https://access.openupresources.org/curricula/our6-8math/en/grade-6/unit-2/lesson-1/index.html",
      text: expect.stringContaining("Learning targets:"),
    });
  });

  it("fails clearly on bad data, naming the row and field", () => {
    const [good] = loadChunks();
    const rowWithoutTitle = { ...good, lessonTitle: undefined };

    expect(() => loadChunks([rowWithoutTitle])).toThrow(/Bad chunk data[\s\S]*\[0\]\.lesson_title/);
  });
});
