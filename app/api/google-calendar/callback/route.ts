import { NextRequest, NextResponse } from "next/server";
import { cookies } from "next/headers";
import { isAuthed } from "@/lib/auth";
import { exchangeCode } from "@/lib/google-calendar";

export async function GET(req: NextRequest) {
  const url = req.nextUrl;
  const back = (msg: string, kind: "ok" | "err" = "ok") => NextResponse.redirect(new URL(`/integrations?msg=${encodeURIComponent(msg)}&k=${kind}`, url));
  if (!(await isAuthed())) return back("Sesión caducada, vuelve a entrar e inténtalo de nuevo.", "err");

  const err = url.searchParams.get("error");
  if (err) return back(`Google Calendar: ${err}`, "err");

  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const jar = await cookies();
  const expected = jar.get("google_calendar_oauth_state")?.value;
  jar.delete("google_calendar_oauth_state");
  if (!code || !state || !expected || state !== expected) return back("No se pudo verificar la autorización de Google, prueba a conectar de nuevo.", "err");

  try { await exchangeCode(code); } catch (e) { return back((e as Error).message, "err"); }
  return back("Google Calendar conectado");
}
