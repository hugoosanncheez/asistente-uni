import { getSetting, setSetting } from "./db";
import { decrypt, encrypt } from "./crypto";

const CLIENT_ID = () => process.env.SPOTIFY_CLIENT_ID;
const CLIENT_SECRET = () => process.env.SPOTIFY_CLIENT_SECRET;
const REDIRECT_URI = () => process.env.SPOTIFY_REDIRECT_URI || "http://127.0.0.1:3100/api/spotify/callback";
const SCOPES = "user-read-playback-state user-modify-playback-state user-read-currently-playing user-read-private";

export const spotifyConfigured = () => !!CLIENT_ID() && !!CLIENT_SECRET();
export const spotifyConnected = () => !!getSetting("spotify_refresh_token");
// Spotify ya no deja consultar si la cuenta es Premium sin acceso ampliado a la app: se asume que sí
// (confirmado manualmente) y, si alguna vez falla, el 403 de la API ya avisa en el propio control.
export const spotifyIsPremium = () => true;

export function authorizeUrl(state: string) {
  const p = new URLSearchParams({
    client_id: CLIENT_ID()!, response_type: "code", redirect_uri: REDIRECT_URI(), scope: SCOPES, state,
  });
  return `https://accounts.spotify.com/authorize?${p}`;
}

function basicAuthHeader() {
  return "Basic " + Buffer.from(`${CLIENT_ID()}:${CLIENT_SECRET()}`).toString("base64");
}

async function tokenRequest(body: Record<string, string>) {
  const r = await fetch("https://accounts.spotify.com/api/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded", authorization: basicAuthHeader() },
    body: new URLSearchParams(body),
  });
  if (!r.ok) throw new Error(`Spotify token ${r.status}: ${(await r.text()).slice(0, 200)}`);
  return r.json();
}

export async function exchangeCode(code: string) {
  const j = await tokenRequest({ grant_type: "authorization_code", code, redirect_uri: REDIRECT_URI() });
  setSetting("spotify_refresh_token", encrypt(j.refresh_token));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
}

export function disconnectSpotify() {
  setSetting("spotify_refresh_token", null);
  cached = null;
}

let cached: { token: string; exp: number } | null = null;

async function accessToken(): Promise<string | null> {
  const rt = getSetting("spotify_refresh_token");
  if (!rt) return null;
  if (cached && cached.exp > Date.now()) return cached.token;
  const j = await tokenRequest({ grant_type: "refresh_token", refresh_token: decrypt(rt) });
  if (j.refresh_token) setSetting("spotify_refresh_token", encrypt(j.refresh_token));
  cached = { token: j.access_token, exp: Date.now() + (j.expires_in - 60) * 1000 };
  return cached.token;
}

/** Llama a la Web API de Spotify; null si no hay token o no hay nada que devolver (204). */
async function sfetch(path: string, init?: RequestInit): Promise<any> {
  const token = await accessToken();
  if (!token) return null;
  const r = await fetch(`https://api.spotify.com/v1${path}`, { ...init, headers: { ...init?.headers, authorization: `Bearer ${token}` } });
  if (r.status === 204 || r.status === 202) return null;
  if (!r.ok) throw new Error(`Spotify API ${r.status}: ${(await r.text()).slice(0, 300)}`);
  const text = await r.text();
  // Los endpoints de control (play/pause/next/previous) a veces devuelven 200 con un cuerpo que no es JSON:
  // no hace falta su contenido, basta con que la petición haya ido bien.
  if (!text) return null;
  try { return JSON.parse(text); } catch { return null; }
}

export type PlaybackState = {
  playing: boolean; track: string; artist: string; album: string; albumArt: string | null;
  progressMs: number; durationMs: number; device: string | null;
};

export async function getPlaybackState(): Promise<PlaybackState | null> {
  const j = await sfetch("/me/player?additional_types=track");
  if (!j || !j.item) return null;
  return {
    playing: !!j.is_playing, track: j.item.name, artist: (j.item.artists ?? []).map((a: any) => a.name).join(", "),
    album: j.item.album?.name ?? "", albumArt: j.item.album?.images?.[0]?.url ?? null,
    progressMs: j.progress_ms ?? 0, durationMs: j.item.duration_ms ?? 0, device: j.device?.name ?? null,
  };
}

export async function spotifyControl(action: "play" | "pause" | "next" | "previous"): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    if (action === "play") await sfetch("/me/player/play", { method: "PUT" });
    else if (action === "pause") await sfetch("/me/player/pause", { method: "PUT" });
    else if (action === "next") await sfetch("/me/player/next", { method: "POST" });
    else await sfetch("/me/player/previous", { method: "POST" });
    return { ok: true };
  } catch (e) {
    const msg = (e as Error).message;
    if (/403/.test(msg)) return { ok: false, error: "Necesitas Spotify Premium para controlar la reproducción." };
    if (/404/.test(msg)) return { ok: false, error: "Abre Spotify en algún dispositivo primero." };
    return { ok: false, error: msg };
  }
}
