import { describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/ask/route";

// Replaces the chunk loader for this file only, like a @MockBean that throws.
vi.mock("@/lib/domain/load-chunks", () => ({
  loadChunks: () => {
    throw new Error("Bad chunk data");
  },
}));

describe("POST /api/ask with bad chunk data", () => {
  it("returns 503", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const body = JSON.stringify({ question: "double number line" });

    const response = await POST(new Request("http://localhost/api/ask", { method: "POST", body }));

    expect(response.status).toBe(503);
  });
});
