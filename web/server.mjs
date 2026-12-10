#!/usr/bin/env node
/**
 * Serves the Christ Link web app (the Expo web export) on christlinksocial.com. Railway service "ChristLink-Web"
 * (Dockerfile.web, web/railway.toml); runbook: docs/CUTOVER.md.
 *
 *   /                          the app (single-page: unknown paths get index.html, the router takes over)
 *   /health                    200 for Railway's health check
 *   /.well-known/…             iOS universal links + Android App Links, generated from env
 *   POST /webhook              passed to the API, so the Stripe webhook URL of the old site keeps working
 *   /api/…                     404 JSON: the API lives on its own domain (EXPO_PUBLIC_API_BASE)
 *   /wallet/(ticket|rsvp)/<id> Apple Wallet hand-off page; …/<id>.pkpass is the pass, fetched from the API (signed link)
 *
 * Env: PORT (Railway sets it), WEB_ROOT (default ./dist), EXPO_PUBLIC_API_BASE (preconnect hint), API_ORIGIN (e.g. the API's Railway URL; enables /webhook),
 * APPLE_TEAM_ID, IOS_BUNDLE_ID, ANDROID_PACKAGE, ANDROID_SHA256_FINGERPRINTS (comma-separated),
 * CANONICAL_HOST (e.g. christlinksocial.com: other hosts such as www. get a 301 there).
 * No dependencies: Node's http, fs and zlib only.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const ROOT = path.resolve(process.env.WEB_ROOT || path.join(path.dirname(new URL(import.meta.url).pathname), '../dist'));
const PORT = Number(process.env.PORT || 8080);
const API_ORIGIN = (process.env.API_ORIGIN || '').replace(/\/+$/, '');
const CANONICAL_HOST = (process.env.CANONICAL_HOST || '').toLowerCase();
const WEBHOOK_MAX_BYTES = 1_000_000;

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.ttf': 'font/ttf',
  '.otf': 'font/otf',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};
const COMPRESSIBLE = new Set(['.html', '.js', '.css', '.json', '.map', '.svg', '.txt', '.ttf', '.otf']);

const SECURITY_HEADERS = {
  'Strict-Transport-Security': 'max-age=31536000; includeSubDomains',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Permissions-Policy': 'camera=(self), geolocation=(self), microphone=(), payment=(self "https://js.stripe.com")',
};

export function wellKnown(file, env = process.env) {
  if (file === 'apple-app-site-association') {
    if (!env.APPLE_TEAM_ID) return null;
    const appID = `${env.APPLE_TEAM_ID}.${env.IOS_BUNDLE_ID || 'com.christlink.app'}`;
    return {
      applinks: {
        details: [
          {
            appIDs: [appID],
            components: [
              { '/': '/event/*', comment: 'Event pages open in the app' },
              { '/': '/e/*', comment: 'Short event links open in the app' },
              { '/': '/church/*', comment: 'Church pages open in the app' },
            ],
          },
        ],
      },
      webcredentials: { apps: [appID] },
    };
  }
  if (file === 'assetlinks.json') {
    const prints = (env.ANDROID_SHA256_FINGERPRINTS || '').split(',').map(s => s.trim()).filter(Boolean);
    if (!prints.length) return null;
    return [
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: { namespace: 'android_app', package_name: env.ANDROID_PACKAGE || 'com.christlink.app', sha256_cert_fingerprints: prints },
      },
    ];
  }
  return null;
}

/** Resolves a URL path to a file inside ROOT, or null (never escapes ROOT). */
export function fileFor(urlPath, root = ROOT) {
  let decoded;
  try {
    decoded = decodeURIComponent(urlPath);
  } catch {
    return null;
  }
  if (decoded.includes('\0')) return null;
  const full = path.resolve(root, `.${path.posix.normalize(`/${decoded}`)}`);
  if (full !== root && !full.startsWith(root + path.sep)) return null;
  try {
    return fs.statSync(full).isFile() ? full : null;
  } catch {
    return null;
  }
}

/** Hashed build output never changes under the same name; everything else is revalidated. */
export function cacheControlFor(urlPath) {
  if (urlPath.startsWith('/_expo/static/') || urlPath.startsWith('/assets/')) return 'public, max-age=31536000, immutable';
  if (urlPath.startsWith('/brand/') || urlPath.startsWith('/fonts/')) return 'public, max-age=86400';
  return 'no-cache';
}

// The API address browsers use (the same public value the app is built with), for a preconnect hint
const PUBLIC_API = /^https:\/\/[a-z0-9.-]+$/i.test(process.env.EXPO_PUBLIC_API_BASE || '') ? process.env.EXPO_PUBLIC_API_BASE : '';

const compressed = new Map(); // `${file}:${encoding}` → Buffer (the build is immutable while this process runs)

// Fonts the first screen needs. The app only asks for them after its script has run, and waits for them before
// drawing; preloading starts those downloads with the page instead (and lets Cloudflare send 103 Early Hints).
const FIRST_PAINT_FONTS = /(Newsreader_500Medium|InstrumentSans_(400Regular|500Medium|600SemiBold|700Bold)|Ionicons)\.[0-9a-f]+\.ttf$/;
const preloadCache = new Map(); // root → Link header value

/** `Link` header for the app page: font preloads plus a preconnect to the API. Empty string when nothing applies. */
export function preloadLinks(root = ROOT, apiOrigin = PUBLIC_API) {
  const key = `${root}|${apiOrigin}`;
  if (preloadCache.has(key)) return preloadCache.get(key);
  const links = [];
  if (apiOrigin) links.push(`<${apiOrigin}>; rel=preconnect; crossorigin`);
  const walk = dir => {
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) walk(full);
      else if (FIRST_PAINT_FONTS.test(e.name)) {
        // encodeURI keeps "@" as the app's own font URLs have it, so the browser reuses the preloaded file
        const href = encodeURI(`/${path.relative(root, full).split(path.sep).join('/')}`);
        links.push(`<${href}>; rel=preload; as=font; type="font/ttf"; crossorigin`);
      }
    }
  };
  walk(path.join(root, 'assets'));
  const value = links.sort().join(', ');
  preloadCache.set(key, value);
  return value;
}

function send(req, res, status, file, urlPath, override) {
  const ext = path.extname(file).toLowerCase();
  const headers = { ...SECURITY_HEADERS, 'Content-Type': TYPES[ext] || 'application/octet-stream', 'Cache-Control': cacheControlFor(urlPath) };
  if (urlPath === '/index.html') {
    const link = preloadLinks();
    if (link) headers.Link = link;
  }
  // `override`: a page rewritten for one request (an event's link preview); compressed per response, never cached
  let body = override ?? fs.readFileSync(file);
  if (COMPRESSIBLE.has(ext) && body.length > 1024) {
    const accept = String(req.headers['accept-encoding'] || '');
    const encoding = /\bbr\b/.test(accept) ? 'br' : /\bgzip\b/.test(accept) ? 'gzip' : null;
    if (encoding) {
      const key = `${file}:${encoding}`;
      const squeeze = b => (encoding === 'br' ? zlib.brotliCompressSync(b, { params: { [zlib.constants.BROTLI_PARAM_QUALITY]: override ? 5 : 9 } }) : zlib.gzipSync(b, { level: override ? 6 : 9 }));
      if (override) body = squeeze(body);
      else {
        if (!compressed.has(key)) compressed.set(key, squeeze(body));
        body = compressed.get(key);
      }
      headers['Content-Encoding'] = encoding;
    }
    headers.Vary = 'Accept-Encoding';
  }
  headers['Content-Length'] = body.length;
  res.writeHead(status, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---- Link previews for event pages -------------------------------------------------------------------------------
// iMessage, WhatsApp and social apps read the page's og: tags without running the app, so event links get the
// event's name, description and cover written into the page here. Any failure serves the plain page.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The id (or 8-character short code) an event page path points at, or null. /event/<id>, /e/<name>-<code>. */
export function eventKeyFor(urlPath) {
  const full = /^\/event\/([^/]+)/.exec(urlPath);
  if (full) return UUID.test(full[1]) ? full[1].toLowerCase() : null;
  const short = /^\/e\/(?:[a-z0-9-]*-)?([0-9a-f]{8})\/?$/i.exec(urlPath);
  return short ? short[1].toLowerCase() : null;
}

const escapeHtml = v =>
  String(v).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

const clip = (text, max) => {
  const t = String(text || '').replace(/\s+/g, ' ').trim();
  return t.length > max ? `${t.slice(0, max - 1).trimEnd()}…` : t;
};

/** The page with the event's title, description and image in its <title>, description and og:/twitter: tags. */
export function withEventMeta(html, ev, pageUrl) {
  const title = clip(ev.name, 120) || 'Christ Link Social';
  const description = clip(ev.description, 200) || [ev.event_type, 'on Christ Link Social'].filter(Boolean).join(' ');
  const image = /^https:\/\//.test(ev.cover_url || '') ? ev.cover_url : null;
  let out = html
    .replace(/<title>[^<]*<\/title>/, `<title>${escapeHtml(title)} · Christ Link Social</title>`)
    .replace(/(<meta name="description" content=")[^"]*(")/, `$1${escapeHtml(description)}$2`)
    .replace(/(<meta property="og:title" content=")[^"]*(")/, `$1${escapeHtml(title)}$2`)
    .replace(/(<meta property="og:description" content=")[^"]*(")/, `$1${escapeHtml(description)}$2`);
  if (image) {
    out = out
      .replace(/(<meta property="og:image" content=")[^"]*(")/, `$1${escapeHtml(image)}$2`)
      .replace(/\s*<meta property="og:image:(width|height)" content="[^"]*" \/>/g, '');
  }
  const extra = [`<meta property="og:url" content="${escapeHtml(pageUrl)}" />`, `<meta name="twitter:title" content="${escapeHtml(title)}" />`];
  return out.replace('</head>', `    ${extra.join('\n    ')}\n  </head>`);
}

const metaCache = new Map(); // key → { at, ev }
const META_TTL_MS = 5 * 60_000;

async function eventForPreview(key, apiBase = PUBLIC_API) {
  if (!apiBase) return null;
  const hit = metaCache.get(key);
  if (hit && Date.now() - hit.at < META_TTL_MS) return hit.ev;
  let ev = null;
  try {
    const r = await fetch(`${apiBase}/api/events/${encodeURIComponent(key)}`, { signal: AbortSignal.timeout(1200) });
    if (r.ok) {
      const j = await r.json();
      if (j && typeof j.name === 'string') ev = { name: j.name, description: j.description, cover_url: j.cover_url, event_type: j.event_type };
    }
  } catch {
    // slow or down: the plain page
  }
  if (metaCache.size > 500) metaCache.clear();
  metaCache.set(key, { at: Date.now(), ev });
  return ev;
}

async function sendEventPage(req, res, index, key, urlPath) {
  const ev = await eventForPreview(key);
  if (!ev) return send(req, res, 200, index, '/index.html');
  const host = CANONICAL_HOST || 'christlinksocial.com';
  const html = withEventMeta(fs.readFileSync(index, 'utf8'), ev, `https://${host}${urlPath}`);
  return send(req, res, 200, index, '/index.html', Buffer.from(html));
}

function json(res, status, value, extra = {}) {
  const body = JSON.stringify(value);
  res.writeHead(status, { ...SECURITY_HEADERS, 'Content-Type': 'application/json', 'Cache-Control': 'no-cache', ...extra });
  res.end(body);
}

const WALLET_PATH = /^\/wallet\/(ticket|rsvp)\/([0-9a-f-]{36})(\.pkpass)?$/i;

/** The signed query the API issued (exp = unix seconds, sig = base64url HMAC), or null when it isn't one. */
function walletQuery(url) {
  const exp = url.searchParams.get('exp') || '';
  const sig = url.searchParams.get('sig') || '';
  return /^\d{9,11}$/.test(exp) && /^[A-Za-z0-9_-]{16,128}$/.test(sig) ? `exp=${exp}&sig=${sig}` : null;
}

const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);

/**
 * Opened in the app's in-app browser: it starts the .pkpass download straight away, so iOS shows its "Add to Apple
 * Wallet" card over this page, and says how to get back once the pass is added.
 */
function sendWalletPage(res, kind, id, query) {
  const pass = `/wallet/${kind}/${id}.pkpass?${query}`;
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex">
<title>Add to Apple Wallet · Christ Link Social</title>
<style>
:root{color-scheme:dark}
body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0E0C0A;color:#F0EBE0;
font:17px/1.45 -apple-system,BlinkMacSystemFont,"Instrument Sans",system-ui,sans-serif;text-align:center}
main{max-width:340px;padding:24px}
h1{font:600 28px/1.2 "Newsreader",Georgia,serif;margin:0 0 10px}
p{margin:0 0 22px;color:#B9B2A4}
a.btn{display:inline-block;min-height:44px;padding:12px 22px;border-radius:999px;background:#C9A84C;color:#14110C;font-weight:600;text-decoration:none}
</style></head><body><main>
<h1>Adding your ${kind === 'rsvp' ? 'RSVP' : 'ticket'}</h1>
<p>Tap <strong>Add</strong> on the Wallet card. When it's in your Wallet, tap <strong>Done</strong> to go back to Christ Link.</p>
<a class="btn" href="${esc(pass)}">Add to Apple Wallet</a>
</main><script>setTimeout(function(){location.href=${JSON.stringify(pass)}},150)</script></body></html>`;
  res.writeHead(200, { ...SECURITY_HEADERS, 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(html);
}

/** The pass itself, from the API's signed route; the signature is checked there. */
async function sendWalletPass(req, res, kind, id, query) {
  const api = API_ORIGIN || PUBLIC_API;
  if (!api) return json(res, 404, { error: 'Not found' });
  try {
    const upstream = await fetch(`${api}/api/${kind === 'rsvp' ? 'rsvps' : 'tickets'}/${id}/wallet.pkpass?${query}`, { signal: AbortSignal.timeout(20_000) });
    const body = Buffer.from(await upstream.arrayBuffer());
    if (!upstream.ok) {
      res.writeHead(upstream.status, { ...SECURITY_HEADERS, 'Content-Type': upstream.headers.get('content-type') || 'application/json', 'Cache-Control': 'no-store' });
      return res.end(body);
    }
    res.writeHead(200, {
      'Content-Type': 'application/vnd.apple.pkpass',
      'Content-Disposition': upstream.headers.get('content-disposition') || 'attachment; filename="christlink.pkpass"',
      'Content-Length': String(body.length),
      'Cache-Control': 'no-store',
    });
    res.end(req.method === 'HEAD' ? undefined : body);
  } catch (err) {
    console.error('wallet pass fetch failed', String(err));
    json(res, 502, { error: 'Apple Wallet is unavailable right now. Please try again.' });
  }
}

async function forwardWebhook(req, res, urlPath) {
  if (!API_ORIGIN) return json(res, 404, { error: 'Not found' });
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > WEBHOOK_MAX_BYTES) return json(res, 413, { error: 'Too large' });
    chunks.push(chunk);
  }
  try {
    const upstream = await fetch(`${API_ORIGIN}${urlPath}`, {
      method: 'POST',
      // Stripe signs the raw body; pass it through byte for byte with its signature
      headers: Object.fromEntries(
        ['content-type', 'stripe-signature', 'user-agent'].filter(h => req.headers[h]).map(h => [h, String(req.headers[h])]),
      ),
      body: Buffer.concat(chunks),
      signal: AbortSignal.timeout(20_000),
    });
    const text = await upstream.text();
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
    res.end(text);
  } catch (err) {
    console.error('webhook forward failed', String(err));
    json(res, 502, { error: 'Upstream unavailable' }); // Stripe retries
  }
}

export function handler(req, res) {
  const url = new URL(req.url || '/', 'http://localhost');
  const p = url.pathname;

  if (p === '/health') return json(res, 200, { status: 'ok' });

  // App-link files must answer on every associated host without a redirect (Apple's rule), and a redirected
  // webhook POST would lose its body, so only page loads move to the canonical host.
  const host = String(req.headers.host || '').toLowerCase().split(':')[0];
  const exempt = p.startsWith('/.well-known/') || p === '/webhook' || p.startsWith('/webhook/');
  if (CANONICAL_HOST && host && host !== CANONICAL_HOST && !exempt && !host.endsWith('.railway.app') && !host.endsWith('.railway.internal')) {
    res.writeHead(301, { Location: `https://${CANONICAL_HOST}${url.pathname}${url.search}` });
    return res.end();
  }

  if ((p === '/webhook' || p.startsWith('/webhook/')) && req.method === 'POST') return void forwardWebhook(req, res, p);
  if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { error: 'Method not allowed' }, { Allow: 'GET, HEAD' });

  if (p.startsWith('/.well-known/')) {
    const doc = wellKnown(p.slice('/.well-known/'.length));
    return doc ? json(res, 200, doc, { 'Cache-Control': 'public, max-age=3600' }) : json(res, 404, { error: 'Not found' });
  }
  if (p === '/api' || p.startsWith('/api/')) return json(res, 404, { error: 'The API moved; update the app.' });

  const wallet = WALLET_PATH.exec(p);
  if (wallet) {
    const query = walletQuery(url);
    if (!query) return json(res, 403, { error: 'This wallet link has expired. Please try again from your ticket.' });
    const kind = wallet[1].toLowerCase();
    const id = wallet[2].toLowerCase();
    return wallet[3] ? void sendWalletPass(req, res, kind, id, query) : sendWalletPage(res, kind, id, query);
  }

  const file = fileFor(p);
  if (file) return send(req, res, 200, file, p);
  // A missing build file is a real 404; any other path is an app route
  if (p.startsWith('/_expo/') || p.startsWith('/assets/')) return json(res, 404, { error: 'Not found' });
  const index = path.join(ROOT, 'index.html');
  if (!fs.existsSync(index)) return json(res, 503, { error: 'Web build missing' });
  const key = eventKeyFor(p);
  if (key) return void sendEventPage(req, res, index, key, p).catch(() => send(req, res, 200, index, '/index.html'));
  return send(req, res, 200, index, '/index.html');
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  http.createServer(handler).listen(PORT, () => console.log(`Christ Link web on :${PORT} from ${ROOT}${API_ORIGIN ? `, webhooks → ${API_ORIGIN}` : ''}`));
}
