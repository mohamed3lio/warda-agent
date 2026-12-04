const ORIGIN = "https://mohamed3lio.github.io";
const MAX_CHARS = 600;
const MODELS = ["gemini-3.8-flash-tts", "gemini-3.8-flash-lite-tts", "gemini-2.5-flash-preview-tts"];
const VOICE = "Leda";

function cors(extra) {
  return Object.assign({
    "Access-Control-Allow-Origin": ORIGIN,
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Max-Age": "86400",
    "Vary": "Origin"
  }, extra || {});
}
function json(obj, status) {
  return new Response(JSON.stringify(obj), { status: status, headers: cors({ "Content-Type": "application/json" }) });
}
function b64ToBytes(b64) {
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function wrapWav(pcm, rate) {
  const h = new ArrayBuffer(44);
  const v = new DataView(h);
  const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + pcm.length, true); w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true);
  v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, pcm.length, true);
  const out = new Uint8Array(44 + pcm.length);
  out.set(new Uint8Array(h), 0); out.set(pcm, 44);
  return out;
}
async function sha(s) { return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s))); }
async function tokenOk(request, env) {
  if (!env.ACCESS_TOKEN) return false;
  const h = request.headers.get("Authorization") || "";
  const given = h.startsWith("Bearer ") ? h.slice(7).trim() : "";
  if (!given) return false;
  const a = await sha(given), b = await sha(env.ACCESS_TOKEN);
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a[i] ^ b[i];
  return d === 0;
}
async function allow(rl, key) {
  if (!rl) return true;
  try { const r = await rl.limit({ key: key }); return r.success; } catch (e) { return true; }
}

export default {
  async fetch(request, env) {
    if (request.method === "OPTIONS") {
      if (request.headers.get("Origin") !== ORIGIN) return new Response(null, { status: 403 });
      return new Response(null, { status: 204, headers: cors() });
    }
    if (request.headers.get("Origin") !== ORIGIN) return json({ error: "forbidden" }, 403);
    const ip = request.headers.get("CF-Connecting-IP") || "unknown";
    // per-IP cap on every request, including bad-token guesses
    if (!(await allow(env.RL_IP, ip))) return json({ error: "slow down" }, 429);
    if (!(await tokenOk(request, env))) {
      if (!(await allow(env.RL_FAIL, ip))) return json({ error: "slow down" }, 429);
      return json({ error: "locked" }, 401);
    }
    const url = new URL(request.url);
    if (request.method === "GET" && url.pathname === "/ping") return json({ ok: true }, 200);
    if (request.method !== "POST") return json({ error: "POST only" }, 405);
    // per-token cap (protects the Gemini quota even if the token leaks)
    if (!(await allow(env.RL_TOKEN, "token"))) return json({ error: "slow down" }, 429);
    let body;
    try { body = await request.json(); } catch (e) { return json({ error: "bad json" }, 400); }
    const text = String((body && body.text) || "").trim();
    if (!text) return json({ error: "text required" }, 400);
    if (text.length > MAX_CHARS) return json({ error: "text too long, max " + MAX_CHARS }, 413);
    let lastErr = "";
    for (const model of MODELS) {
      const gurl = "https://generativelanguage.googleapis.com/v1beta/models/" + model + ":generateContent";
      const r = await fetch(gurl, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": env.GEMINI_API_KEY },
        body: JSON.stringify({
          contents: [{ parts: [{ text: text }] }],
          generationConfig: {
            responseModalities: ["AUDIO"],
            speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: VOICE } } }
          }
        })
      });
      if (!r.ok) { lastErr = model + " " + r.status; continue; }
      const data = await r.json();
      const parts = (data.candidates && data.candidates[0] && data.candidates[0].content && data.candidates[0].content.parts) || [];
      const inl = parts.map(p => p.inlineData || p.inline_data).find(Boolean);
      if (!inl || !inl.data) { lastErr = model + " no audio"; continue; }
      let bytes = b64ToBytes(inl.data);
      const mime = String(inl.mimeType || inl.mime_type || "");
      if (!mime.includes("wav")) {
        const m = mime.match(/rate=(\d+)/);
        bytes = wrapWav(bytes, m ? parseInt(m[1], 10) : 24000);
      }
      return new Response(bytes, { status: 200, headers: cors({ "Content-Type": "audio/wav", "Cache-Control": "no-store", "X-Model": model }) });
    }
    return json({ error: "tts failed", detail: lastErr }, 502);
  }
};
