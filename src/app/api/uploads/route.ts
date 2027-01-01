import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { sameOrigin } from "@/lib/assistant/same-origin";
import { CHUNK_BYTES, addPiece, startBigUpload } from "@/lib/big-upload";

export const maxDuration = 120;

/** Start a big upload: { name, size, type } → { id, chunk }. */
export async function POST(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const b = (await req.json().catch(() => null)) as { name?: string; size?: number; type?: string } | null;
  if (!b?.name || typeof b.size !== "number") return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const r = await startBigUpload(user.id, String(b.name), b.size, String(b.type ?? ""));
  return NextResponse.json(r, { status: "error" in r ? 400 : 200 });
}

/** One piece: PUT /api/uploads?id=…&i=… with the bytes as the body. */
export async function PUT(req: Request) {
  if (!sameOrigin(req)) return NextResponse.json({ error: "Not allowed." }, { status: 403 });
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Sign in again." }, { status: 401 });
  const u = new URL(req.url);
  const id = u.searchParams.get("id") ?? "", i = Number(u.searchParams.get("i"));
  if (!Number.isInteger(i) || i < 0) return NextResponse.json({ error: "Bad request." }, { status: 400 });
  const buf = new Uint8Array(await req.arrayBuffer());
  if (buf.byteLength > CHUNK_BYTES) return NextResponse.json({ error: "Piece too big." }, { status: 413 });
  const r = await addPiece(user.id, id, i, buf);
  return NextResponse.json(r, { status: "error" in r ? 409 : 200 });
}
