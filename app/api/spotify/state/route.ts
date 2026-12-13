import { NextResponse } from "next/server";
import { isAuthed } from "@/lib/auth";
import { getPlaybackState, spotifyConnected, spotifyIsPremium } from "@/lib/spotify";

export async function GET() {
  if (!(await isAuthed())) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  if (!spotifyConnected()) return NextResponse.json({ connected: false });
  try {
    const state = await getPlaybackState();
    return NextResponse.json({ connected: true, premium: spotifyIsPremium(), state });
  } catch (e) {
    return NextResponse.json({ connected: true, premium: spotifyIsPremium(), state: null, error: (e as Error).message });
  }
}
