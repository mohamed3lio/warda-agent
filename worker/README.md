# Warda voice worker (Cloudflare Worker "warda-tts")

worker.js is the server that holds the Gemini key and the access token. It contains no secrets.

Secrets (set in Cloudflare, never in this repo): GEMINI_API_KEY, ACCESS_TOKEN.
Rate-limit bindings: RL_IP (20/min), RL_FAIL (5/min), RL_TOKEN (40/min).
Rules: Origin must be https://mohamed3lio.github.io; every request needs "Authorization: Bearer <ACCESS_TOKEN>"; POST {text} returns audio/wav (voice Leda, max 600 chars); GET /ping returns {"ok":true}.

Rebuild: Cloudflare dashboard > Workers > warda-tts, paste worker.js, add the two secrets and the three rate-limit bindings. Personal link format: https://mohamed3lio.github.io/warda-agent/?v=1#k=<ACCESS_TOKEN> (open once on the phone).
Rotate: set a new ACCESS_TOKEN secret and open the new link.
