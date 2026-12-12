import { describe, expect, it } from "vitest";
import { POST } from "@/app/api/ask/route";

function ask(body: string) {
  return POST(new Request("http://localhost/api/ask", { method: "POST", body }));
}

describe("POST /api/ask", () => {
  it("returns 200 with an answer and sources", async () => {
    const response = await ask(JSON.stringify({ question: "double number line" }));

    expect(response.status).toBe(200);
    const result = await response.json();
    expect(result.status).toBe("answered");
    expect(result.sources.length).toBeGreaterThan(0);
  });

  it.each([
    ["an empty question", JSON.stringify({ question: "   " }), "Please type a question."],
    ["an oversized question", JSON.stringify({ question: "a".repeat(501) }), "limited to 500"],
    ["invalid JSON", "{not json", "Send a JSON body"],
  ])("rejects %s with 400", async (_name, body, message) => {
    const response = await ask(body);

    expect(response.status).toBe(400);
    expect((await response.json()).error).toContain(message);
  });
});
