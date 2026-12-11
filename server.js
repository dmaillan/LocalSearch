const express = require("express");
const session = require("express-session");
const { chromium } = require("playwright");
const dns = require("node:dns").promises;
const net = require("node:net");
const path = require("node:path");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const PASSWORD = process.env.LOCALSEARCH_PASSWORD;
const SESSION_SECRET = process.env.SESSION_SECRET;
const MAX_BROWSERS = Number(process.env.MAX_BROWSERS || 2);
const browsers = new Map();

if (!PASSWORD || !SESSION_SECRET) {
  console.error("Set LOCALSEARCH_PASSWORD and SESSION_SECRET before starting.");
  process.exit(1);
}

app.set("trust proxy", 1);
app.use(express.json({ limit: "1mb" }));
app.use(session({
  name: "localsearch.sid",
  secret: SESSION_SECRET,
  resave: false,
  saveUninitialized: false,
  cookie: { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "strict", maxAge: 8 * 60 * 60 * 1000 }
}));
app.use(express.static(path.join(__dirname, "public")));

function privateAddress(ip) {
  if (net.isIPv4(ip)) {
    const p = ip.split(".").map(Number);
    return p[0] === 0 || p[0] === 10 || p[0] === 127 ||
      (p[0] === 169 && p[1] === 254) || (p[0] === 172 && p[1] >= 16 && p[1] <= 31) ||
      (p[0] === 192 && p[1] === 168) || p[0] >= 224;
  }
  if (net.isIPv6(ip)) {
    const s = ip.toLowerCase();
    return s === "::" || s === "::1" || s.startsWith("fc") || s.startsWith("fd") ||
      s.startsWith("fe8") || s.startsWith("fe9") || s.startsWith("fea") || s.startsWith("feb") ||
      s.startsWith("::ffff:");
  }
  return true;
}

async function safeUrl(value) {
  let url;
  try { url = new URL(value); } catch { throw new Error("Adresse invalide."); }
  if (!["http:", "https:"].includes(url.protocol)) throw new Error("Seules les adresses HTTP et HTTPS sont autorisées.");
  if (!url.hostname || url.username || url.password) throw new Error("Adresse refusée.");
  const host = url.hostname.toLowerCase();
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    throw new Error("Cette adresse locale est bloquée.");
  }
  if (net.isIP(host)) {
    if (privateAddress(host)) throw new Error("Les adresses IP privées sont bloquées.");
  } else {
    let records;
    try { records = await dns.lookup(host, { all: true }); } catch { throw new Error("Nom de domaine introuvable."); }
    if (!records.length || records.some(x => privateAddress(x.address))) throw new Error("Cette destination n'est pas autorisée.");
  }
  return url.href;
}

function requireLogin(req, res, next) {
  if (!req.session.authenticated) return res.status(401).json({ error: "Connecte-toi pour continuer." });
  next();
}
async function getPage(req) {
  const entry = browsers.get(req.sessionID);
  if (!entry) throw new Error("Aucun navigateur actif.");
  return entry.page;
}
async function screenshot(page) {
  return "data:image/jpeg;base64," + (await page.screenshot({ type: "jpeg", quality: 65 })).toString("base64");
}

app.post("/api/login", async (req, res) => {
  if (!req.body || req.body.password !== PASSWORD) return res.status(401).json({ error: "Mot de passe incorrect." });
  req.session.authenticated = true;
  res.json({ ok: true });
});
app.get("/api/status", (req, res) => res.json({ authenticated: !!req.session.authenticated }));
app.post("/api/logout", requireLogin, async (req, res) => {
  const entry = browsers.get(req.sessionID);
  if (entry) { await entry.browser.close().catch(() => {}); browsers.delete(req.sessionID); }
  req.session.destroy(() => res.json({ ok: true }));
});

app.post("/api/navigate", requireLogin, async (req, res) => {
  try {
    let entry = browsers.get(req.sessionID);
    if (!entry) {
      if (browsers.size >= MAX_BROWSERS) return res.status(429).json({ error: "Le navigateur est occupé. Réessaie plus tard." });
      const browser = await chromium.launch({ headless: true, args: ["--no-sandbox", "--disable-dev-shm-usage"] });
      const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, ignoreHTTPSErrors: false });
      await context.route("**/*", async route => {
        try {
          const u = new URL(route.request().url());
          if (!["http:", "https:"].includes(u.protocol)) return route.abort();
          await safeUrl(u.href);
          return route.continue();
        } catch { return route.abort(); }
      });
      const page = await context.newPage();
      entry = { browser, page };
      browsers.set(req.sessionID, entry);
      browser.on("disconnected", () => browsers.delete(req.sessionID));
    }
    const target = await safeUrl(String(req.body.url || ""));
    await entry.page.goto(target, { waitUntil: "domcontentloaded", timeout: 30000 });
    res.json({ url: entry.page.url(), title: await entry.page.title(), image: await screenshot(entry.page) });
  } catch (e) { res.status(400).json({ error: e.message || "Navigation impossible." }); }
});
app.get("/api/screen", requireLogin, async (req, res) => {
  try { const page = await getPage(req); res.json({ url: page.url(), title: await page.title(), image: await screenshot(page) }); }
  catch (e) { res.status(404).json({ error: e.message }); }
});
app.post("/api/action", requireLogin, async (req, res) => {
  try {
    const page = await getPage(req);
    const { action, x, y, text, key, deltaY } = req.body || {};
    if (action === "click") await page.mouse.click(Number(x), Number(y));
    else if (action === "scroll") await page.mouse.wheel(0, Math.max(-1200, Math.min(1200, Number(deltaY) || 0)));
    else if (action === "type") await page.keyboard.type(String(text || "").slice(0, 2000));
    else if (action === "key" && ["Enter","Tab","Escape","Backspace","ArrowUp","ArrowDown","ArrowLeft","ArrowRight","PageUp","PageDown","Home","End"].includes(key)) await page.keyboard.press(key);
    else if (action === "back") await page.goBack({ waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
    else if (action === "forward") await page.goForward({ waitUntil: "domcontentloaded", timeout: 15000 }).catch(() => {});
    else if (action === "reload") await page.reload({ waitUntil: "domcontentloaded", timeout: 20000 });
    else return res.status(400).json({ error: "Action non reconnue." });
    res.json({ url: page.url(), title: await page.title(), image: await screenshot(page) });
  } catch (e) { res.status(400).json({ error: e.message || "Action impossible." }); }
});

async function shutdown() {
  for (const entry of browsers.values()) await entry.browser.close().catch(() => {});
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
app.listen(PORT, "0.0.0.0", () => console.log("LocalSearch listening on " + PORT));
