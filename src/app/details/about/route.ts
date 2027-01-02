import { NextResponse, type NextRequest } from "next/server";
import { aboutFor } from "@/lib/about";
import { getThingHead } from "@/lib/data";
import { hasPhoto } from "@/lib/images";
import { usesText } from "@/lib/venues";

export type RowAbout = { photo: string | null; facts: { label: string; value: string }[] };

/** What a row says of its thing once it stands open: a photo when there is one, and at most three facts. */
export async function GET(request: NextRequest) {
  const id = request.nextUrl.searchParams.get("id");
  if (!id || !/^\d{1,18}$/.test(id)) return new NextResponse(null, { status: 400 });
  const head = await getThingHead(id).catch(() => null);
  if (!head) return new NextResponse(null, { status: 404 });
  const { image, attrs, uses, name, categoryKey } = head;
  const size = hasPhoto(image) ? [...image!.sizes].sort((a, b) => a - b).find((s) => s >= 400) ?? Math.max(...image!.sizes) : null;
  const facts = aboutFor(categoryKey, attrs, name, usesText(uses)).slice(0, 3).map(({ label, value }) => ({ label, value }));
  return NextResponse.json({ photo: size ? `${process.env.NEXT_PUBLIC_SUPABASE_URL}/storage/v1/object/public/entity-images/${image!.storage_path}/${size}.${image!.format}` : null, facts } satisfies RowAbout, { headers: { "Cache-Control": "private, max-age=600" } });
}
