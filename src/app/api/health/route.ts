import { connection } from "next/server";
import { getHealth } from "@/lib/container";

//export const GET = async (): Promise<Response> => {
export async function GET(): Promise<Response> {
  // Without this, the response would be prerendered once at build time (D52).
  await connection();
  try {
    return Response.json(getHealth());
  } catch (error) {
    console.error(error);
    return Response.json({ status: "unavailable" }, { status: 503 });
  }
}
