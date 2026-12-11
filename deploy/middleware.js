// Vercel Routing Middleware (Edge runtime). Runs on Vercel's servers BEFORE anything is served.
//  1. Pre-launch access gate (when GATE is "on"). The code is NOT in this file: it is the
//     ACCESS_CODE environment variable (type "sensitive") on the Vercel project.
//     Sessions: browser-session cookie + sign-out when the visitor leaves + 12-hour hard limit.
//  2. Real 404s: unknown URLs get the site's own 404 page with HTTP status 404.
// deploy/make_proxy.py fills in the two placeholders below; use --live to switch the gate off.

const GATE = "__GATE__";                 // "on" | "off" (set at deploy time; fails closed)
const NOT_FOUND_URL = "__NOT_FOUND_URL__";

const COOKIE = "yiasemi_access";      // HttpOnly session cookie: "<issued-ms>.<sha256>"
const FLAG = "yiasemi_gated";          // readable flag so the page knows to sign out when the visitor leaves
const MAX_MS = 12 * 60 * 60 * 1000;    // hard limit even if the browser restores its session
// No Max-Age/Expires: the cookies are deleted when the browser closes, and main.js
// signs out (sendBeacon /__logout) when the tab is closed or the visitor leaves the site.

async function sha256(text) {
  const buf = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(buf)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function safeEqual(a, b) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}
function cookieValue(req) {
  const m = (req.headers.get("cookie") || "").match(new RegExp("(?:^|;\\s*)" + COOKIE + "=(\\d{13}\\.[a-f0-9]{64})"));
  return m ? m[1] : "";
}
async function makeToken(secret, ts) { return ts + "." + await sha256(secret + ":" + ts); }
async function validToken(secret, value) {
  if (!value) return false;
  const ts = Number(value.split(".")[0]);
  if (!Number.isFinite(ts) || Date.now() - ts > MAX_MS || ts - Date.now() > 60000) return false;
  return safeEqual(await makeToken(secret, ts), value);
}
const CLEAR = [`${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`, `${FLAG}=; Path=/; Max-Age=0; Secure; SameSite=Lax`];
function safeNext(v) {
  return typeof v === "string" && v.startsWith("/") && !v.startsWith("//") && !v.startsWith("/__access") ? v : "/";
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function gatePage(next, error, status) {
  const esc = (s) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const html = `<!doctype html><html lang="el"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex, nofollow">
<title>Γιασεμί · Yiasemi</title>
<style>
:root{--bg:#f6f0e6;--paper:#fcf9f3;--ink:#2a2620;--muted:#645d52;--line:#cbbfa9;--clay:#9a4d2b;--olive:#55633e}
*{box-sizing:border-box;margin:0}body{min-height:100vh;display:grid;place-items:center;padding:24px;background:var(--bg);color:var(--ink);font:400 16px/1.6 Georgia,"Times New Roman",serif}
main{width:min(420px,100%);background:var(--paper);border:1px solid var(--line);border-radius:18px;padding:36px 28px;text-align:center}
svg{width:40px;height:40px;color:var(--olive);margin:0 auto 14px;display:block}h1{font-weight:400;font-size:1.9rem;line-height:1.15}
p{color:var(--muted);font:400 .95rem/1.6 system-ui,-apple-system,"Segoe UI",sans-serif;margin-top:10px}
label{display:block;text-align:left;font:500 .85rem system-ui,sans-serif;margin:22px 0 6px}
input{width:100%;height:50px;padding:0 16px;border:1px solid var(--line);border-radius:999px;background:#fff;color:var(--ink);font:500 1.15rem system-ui,sans-serif;letter-spacing:.25em;text-align:center}
input:focus{outline:2px solid var(--clay);outline-offset:2px}
button{width:100%;height:50px;margin-top:12px;border:0;border-radius:999px;background:var(--ink);color:var(--bg);font:500 1rem system-ui,sans-serif;cursor:pointer}
button:hover{background:var(--olive)}.err{color:#a3341b;font-weight:500}
</style></head><body><main>
<svg viewBox="0 0 40 40" aria-hidden="true"><g fill="currentColor"><ellipse cx="20" cy="10.5" rx="5.2" ry="8.5"/><ellipse cx="20" cy="10.5" rx="5.2" ry="8.5" transform="rotate(72 20 20)"/><ellipse cx="20" cy="10.5" rx="5.2" ry="8.5" transform="rotate(144 20 20)"/><ellipse cx="20" cy="10.5" rx="5.2" ry="8.5" transform="rotate(216 20 20)"/><ellipse cx="20" cy="10.5" rx="5.2" ry="8.5" transform="rotate(288 20 20)"/></g><circle cx="20" cy="20" r="3.4" fill="#fcf9f3"/></svg>
<h1>Γιασεμί</h1>
<p>Ο ιστότοπος δεν είναι ακόμη δημόσιος.<br><span lang="en">This website is not public yet.</span></p>
<form method="post" action="/__access">
<input type="hidden" name="next" value="${esc(next)}">
<label for="code">Κωδικός πρόσβασης · <span lang="en">Access code</span></label>
<input id="code" name="code" type="password" inputmode="numeric" autocomplete="current-password" required autofocus${error ? ' aria-describedby="err" aria-invalid="true"' : ""}>
${error ? '<p id="err" class="err" role="alert">Λάθος κωδικός. <span lang="en">Incorrect code.</span></p>' : ""}
<button type="submit">Είσοδος · <span lang="en">Enter</span></button>
</form></main></body></html>`;
  return new Response(html, {
    status,
    headers: {
      "content-type": "text/html; charset=utf-8",
      "cache-control": "no-store",
      "x-robots-tag": "noindex, nofollow",
      "x-frame-options": "DENY",
      "referrer-policy": "no-referrer",
      "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
    },
  });
}

// Every address the site really has. Anything else is a 404.
const PAGE_RE = /^(?:\/el)?(?:\/(?:menu|photos|visit|credits|privacy))?$/;
const FILE_RE = /^\/(?:images|fonts|css|js)\/[\w.\-]+$|^\/(?:sitemap\.xml|robots\.txt|manifest\.webmanifest|favicon\.ico)$/;
const isKnown = (p) => p === "/" || PAGE_RE.test(p.replace(/\/+$/, "")) || FILE_RE.test(p);

// With a Git-connected deployment Vercel serves public/404.html itself: NOT_FOUND_URL is left empty
// and unknown paths are simply passed through.
const NATIVE_404 = !NOT_FOUND_URL || NOT_FOUND_URL.startsWith("__");

async function notFound() {
  if (NATIVE_404) return pass();
  let body = "<!doctype html><title>404</title><p>Page not found · Η σελίδα δεν βρέθηκε. <a href=\"/\">Yiasemi</a></p>";
  try {
    const r = await fetch(NOT_FOUND_URL);
    if (r.ok) body = await r.text();
  } catch (e) { /* fall back to the minimal page */ }
  return new Response(body, { status: 404, headers: {
    "content-type": "text/html; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex",
    "x-content-type-options": "nosniff", "referrer-policy": "strict-origin-when-cross-origin", "x-frame-options": "SAMEORIGIN",
    "content-security-policy": "default-src 'self'; script-src 'self' '__THEME_HASH__'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'self'",
  } });
}
const pass = () => new Response(null, { headers: { "x-middleware-next": "1" } });   // continue to the site

// Images and fonts skip the middleware entirely: they are openly licensed and already public in the
// repository, and skipping the edge function makes every photo load faster.
export const config = { matcher: ["/((?!images/|fonts/).*)"] };

export default async function middleware(request) {
  const url = new URL(request.url);
  if (GATE === "off") return isKnown(url.pathname) ? pass() : notFound();
  const code = process.env.ACCESS_CODE;
  if (!code) return new Response("Site temporarily unavailable.", { status: 503, headers: { "cache-control": "no-store" } });   // fail closed
  const secret = await sha256("yiasemi-gate-v2:" + code);   // changing ACCESS_CODE invalidates every session

  if (url.pathname === "/__logout") {
    const h = new Headers({ "cache-control": "no-store" });
    CLEAR.forEach((c) => h.append("set-cookie", c));
    if (request.method === "POST") return new Response(null, { status: 204, headers: h });   // sendBeacon on leave
    h.set("location", "/");
    return new Response(null, { status: 303, headers: h });
  }

  if (url.pathname === "/__access") {
    if (request.method !== "POST") return gatePage("/", false, 401);
    const form = await request.formData().catch(() => null);
    const given = String(form?.get("code") || "").trim().slice(0, 64);
    const next = safeNext(String(form?.get("next") || "/"));
    if (safeEqual(await sha256("yiasemi-gate-v2:" + given), secret)) {
      const h = new Headers({ location: next, "cache-control": "no-store" });
      h.append("set-cookie", `${COOKIE}=${await makeToken(secret, Date.now())}; Path=/; HttpOnly; Secure; SameSite=Lax`);
      h.append("set-cookie", `${FLAG}=1; Path=/; Secure; SameSite=Lax`);
      return new Response(null, { status: 303, headers: h });
    }
    await sleep(1200);                                   // slow down guessing
    return gatePage(next, true, 401);
  }

  if (await validToken(secret, cookieValue(request))) {
    return isKnown(url.pathname) ? pass() : notFound();
  }
  return gatePage(url.pathname + url.search, false, 401);
}
