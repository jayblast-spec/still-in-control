// @ts-check
// GET /api/token?mint=<solana mint>  authority status now, plus the token's pools.
import { checkMint, UserError } from "../lib/mintcheck.js";

/** @param {Request} request */
export async function GET(request) {
  const mint = new URL(request.url).searchParams.get("mint")?.trim() ?? "";
  try {
    return Response.json(await checkMint(mint), { headers: { "cache-control": "public, s-maxage=60, stale-while-revalidate=300" } });
  } catch (e) {
    const user = e instanceof UserError;
    return Response.json({ error: user ? e.message : "The check failed upstream. Try again in a minute." }, { status: user ? 400 : 502 });
  }
}
