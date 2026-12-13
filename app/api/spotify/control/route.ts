import { NextRequest, NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { spotifyControl } from "@/lib/spotify";

const ACTIONS = ["play", "pause", "next", "previous"] as const;

export async function POST(req: NextRequest) {
  if (!(await isAuthed())) return NextResponse.json({ ok: false, error: "unauthorized" }, { status: 401 });
  const { action } = await req.json().catch(() => ({}));
  if (!ACTIONS.includes(action)) return NextResponse.json({ ok: false, error: "acción desconocida" }, { status: 400 });
  const r = await spotifyControl(action);
  return NextResponse.json(r, { status: r.ok ? 200 : 400 });
}
