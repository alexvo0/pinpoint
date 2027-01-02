import { NextResponse } from "next/server";
import { getRowsToAdd } from "@/lib/data";
import { FACT } from "@/lib/list-parts";

/**
 * What somebody can add to a list of ours, while they type. A plain address and not an action, because actions wait for each
 * other: the answer to "bangkok" held up the one to "bangkok airport". The words come in the body, not in the address.
 */
export async function POST(request: Request) {
  const body = await request.json().catch(() => null) as { list?: unknown; q?: unknown; fact?: unknown; runs?: unknown; past?: unknown } | null;
  const { list, q, fact = null } = body ?? {};
  if (typeof list !== "string" || !/^\d{1,18}$/.test(list) || typeof q !== "string" || (fact !== null && (typeof fact !== "string" || !FACT.test(fact)))) return new NextResponse(null, { status: 400 });
  const got = await getRowsToAdd(list, q.trim().slice(0, 160), fact, null, body?.runs === true, body?.past === true).catch(() => null);
  return got ? NextResponse.json(got, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
