import { loadConfig } from "@/lib/config";

/** Next.js runs this once when the server starts, so bad config shows up before any request. */
export function register() {
  loadConfig();
}
