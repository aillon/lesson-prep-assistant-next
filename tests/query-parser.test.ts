import { describe, expect, it } from "vitest";
import { parseQuery } from "@/lib/service/query-parser";

describe("parseQuery", () => {
  it("turns a lesson number into a filter and removes it from the text", () => {
    expect(parseQuery("What is the summary of Lesson 7?")).toEqual({
      searchText: "What is the summary of ?",
      filters: { lesson: 7 },
    });
  });

  it("takes the lesson from an activity number and keeps the activity in the text", () => {
    expect(parseQuery("What happens in activity 4.2?")).toEqual({
      searchText: "What happens in activity 4.2?",
      filters: { lesson: 4 },
    });
  });

  it("maps warm-up to activity N.1", () => {
    expect(parseQuery("What is the warm-up in lesson 7?").searchText).toContain("activity 7.1");
  });

  it("sets no filter when two lessons are named", () => {
    expect(parseQuery("Compare lesson 3 and lesson 4").filters).toEqual({});
  });
});
