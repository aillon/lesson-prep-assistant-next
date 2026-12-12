import { describe, expect, it } from "vitest";
import { normalize } from "@/lib/adapters/text-normalizer";

describe("normalize", () => {
  it("drops LaTeX, blanks and stopwords, and stems the rest", () => {
    const text = String.raw`The cookies: \boxed{\phantom{3}} to ________ is $\frac12$ of a cookie`;

    expect(normalize(text)).toEqual(["cooki", "12", "cooki"]);
  });
});
