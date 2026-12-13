import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { isAuthed } from "@/lib/auth";
import { exchangeCode } from "@/lib/spotify";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, kind: "ok" | "err" = "ok") => NextResponse.redirect(new URL(`/integrations?msg=${encodeURIComponent(msg)}&k=${kind}`, url));
  if (!(await isAuthed())) return back("Sesión caducada, vuelve a entrar e inténtalo de nuevo.", "err");

  const err = url.searchParams.get("error");
  if (err) return back(`Spotify: ${err}`, "err");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get("spotify_oauth_state")?.value;
  jar.delete("spotify_oauth_state");
  if (!code || !state || !expected || state !== expected) return back("No se pudo verificar la autorización de Spotify, prueba a conectar de nuevo.", "err");

  try { await exchangeCode(code); } catch (e) { return back((e as Error).message, "err"); }
  return back("Spotify conectado");
}
