import { NextResponse } from "next/server";
import { getUser } from "@/lib/data";
import { getNews } from "@/lib/news";
import { getFriendsGet } from "@/lib/profile";

/** What is behind the bell, for the small panel beside the left column of a computer. */
export async function GET() {
  const [user, news, see] = await Promise.all([getUser(), getNews(), getFriendsGet()]);
  return user && news ? NextResponse.json({ ...news, see }, { headers: { "Cache-Control": "private, no-store" } }) : new NextResponse(null, { status: 503 });
}
