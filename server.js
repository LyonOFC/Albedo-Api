const express = require("express"), path = require("path");
const { cfg, run, one, init, hash, check, cookie, session, captcha, mail, crypto } = require("./lib/core");
const search = require("./lib/youtube");
const provider = require("./lib/apify");
const PACKS = { basico: { name: "Básico", price: 100, requests: 100 }, pro: { name: "Pro", price: 250, requests: 300 }, max: { name: "Máximo", price: 300, requests: 400 } }; // precio en centavos
const GIFT = 300;
const app = express();
app.set("trust proxy", 1);
app.disable("etag");
app.use((req, res, next) => { res.set("Cache-Control", "no-store"); next(); });
app.use(express.json({ limit: "20kb" }));
app.use(express.static(path.join(__dirname, "public"), { extensions: ["html"], etag: false, lastModified: false, cacheControl: false }));

const fail = (res, msg, code = 400) => res.status(code).json({ ok: false, error: msg });
const wrap = fn => (req, res) => fn(req, res).catch(e => { console.error(e.message); fail(res, "Error del servidor, intenta otra vez", 500); });
const hits = new Map();
setInterval(() => hits.clear(), 6e5).unref();
const limit = (req, res, next) => { const n = (hits.get(req.ip) || 0) + 1; hits.set(req.ip, n); n > 30 ? fail(res, "Demasiados intentos, espera 10 minutos", 429) : next(); };
const logged = (res, id) => res.cookie("albedo", cookie(id), { httpOnly: true, sameSite: "lax", secure: cfg.APP_URL.startsWith("https"), maxAge: 7 * 864e5 }).json({ ok: true });
const auth = fn => wrap(async (req, res) => {
  const u = session(req) && await one("SELECT * FROM albedo_users WHERE id=?", [session(req)]);
  return u ? fn(req, res, u) : fail(res, "Inicia sesión", 401);
});
async function sendCode(email) {
  const code = String(crypto.randomInt(100000, 1000000));
  await run("UPDATE albedo_users SET code=?, code_exp=?, tries=0 WHERE email=?", [code, Date.now() + 9e5, email]);
  await mail(email, code);
}

app.get("/auth/config", (req, res) => res.json({ sitekey: cfg.HCAPTCHA_SITEKEY }));
app.post("/auth/register", limit, wrap(async (req, res) => {
  const b = req.body, s = k => String(b[k] || "").trim().slice(0, 120), email = s("email").toLowerCase(), user = s("username").toLowerCase();
  if (!s("name") || !/^[a-z0-9_]{3,20}$/.test(user) || !/^\S+@\S+\.\S+$/.test(email)) return fail(res, "Revisa nombre, usuario (3 a 20, sin espacios) y correo");
  if (String(b.password || "").length < 8) return fail(res, "La contraseña necesita 8 caracteres o más");
  if (!await captcha(b.captcha)) return fail(res, "Completa el captcha");
  if (await one("SELECT id FROM albedo_users WHERE email=? OR username=?", [email, user])) return fail(res, "Ese correo o usuario ya existe. Si no verificaste, inicia sesión");
  await run("INSERT INTO albedo_users(name,username,email,pass,country,project,usage,api_key) VALUES(?,?,?,?,?,?,?,?)",
    [s("name"), user, email, hash(String(b.password)), s("country"), s("project"), s("usage"), "albedo-" + crypto.randomBytes(8).toString("hex")]);
  await sendCode(email).catch(e => console.error("correo:", e.message));
  res.json({ ok: true });
}));
app.post("/auth/verify", limit, wrap(async (req, res) => {
  const u = await one("SELECT * FROM albedo_users WHERE email=?", [String(req.body.email || "").toLowerCase()]);
  if (!u || u.tries >= 5 || Date.now() > u.code_exp) return fail(res, "Código vencido, pide otro iniciando sesión");
  if (u.code !== String(req.body.code)) { await run("UPDATE albedo_users SET tries=tries+1 WHERE id=?", [u.id]); return fail(res, "Código incorrecto"); }
  await run("UPDATE albedo_users SET verified=1, code=NULL, code_exp=0 WHERE id=?", [u.id]);
  logged(res, u.id);
}));
app.post("/auth/login", limit, wrap(async (req, res) => {
  const id = String(req.body.email || "").trim().toLowerCase();
  const u = await one("SELECT * FROM albedo_users WHERE email=? OR username=?", [id, id]);
  if (!u || !check(String(req.body.password || ""), u.pass)) return fail(res, "Datos incorrectos", 401);
  if (!u.verified) { await sendCode(u.email); return res.json({ ok: true, verify: u.email }); }
  logged(res, u.id);
}));
app.post("/auth/logout", (req, res) => res.clearCookie("albedo").json({ ok: true }));

app.get("/me", auth(async (req, res, u) => res.json({ ok: true, url: cfg.APP_URL, packs: PACKS,
  user: { name: u.name, username: u.username, email: u.email, api_key: u.api_key, balance: u.balance, used: u.used, money: u.money, claimed: u.claimed } })));
app.post("/me/key", auth(async (req, res, u) => {
  const key = String(req.body.key || "").trim();
  if (!/^[A-Za-z0-9_-]{6,32}$/.test(key)) return fail(res, "Usa 6 a 32 letras, números, guion o guion bajo");
  if (await one("SELECT id FROM albedo_users WHERE api_key=?", [key])) return fail(res, "Esa API key ya está en uso");
  await run("UPDATE albedo_users SET api_key=? WHERE id=?", [key, u.id]); res.json({ ok: true });
}));
app.post("/shop/claim", auth(async (req, res, u) => {
  const r = await run("UPDATE albedo_users SET money=money+?, claimed=1 WHERE id=? AND claimed=0", [GIFT, u.id]);
  r.rowsAffected ? res.json({ ok: true }) : fail(res, "Ya reclamaste tu saldo");
}));
app.post("/shop/buy", auth(async (req, res, u) => {
  const p = Object.hasOwn(PACKS, req.body.pack) && PACKS[req.body.pack];
  if (!p) return fail(res, "Paquete no válido");
  const r = await run("UPDATE albedo_users SET money=money-?, balance=balance+? WHERE id=? AND money>=?", [p.price, p.requests, u.id, p.price]);
  r.rowsAffected ? res.json({ ok: true }) : fail(res, "Saldo insuficiente");
}));

// Todo lo que cuelga de /api exige apikey y descuenta 1 solicitud (se devuelve si falla)
const api = express.Router();
api.use(wrap2);
function wrap2(req, res, next) {
  const key = String(req.query.apikey || req.get("x-api-key") || "");
  if (!key) return fail(res, "Falta el parámetro apikey", 401);
  run("UPDATE albedo_users SET balance=balance-1, used=used+1 WHERE api_key=? AND verified=1 AND balance>0", [key]).then(r => {
    if (!r.rowsAffected) return fail(res, "API key inválida o sin solicitudes", 403);
    res.on("finish", () => { if (res.statusCode >= 400) run("UPDATE albedo_users SET balance=balance+1, used=used-1 WHERE api_key=?", [key]).catch(() => {}); });
    next();
  }).catch(() => fail(res, "Error del servidor", 500));
}
const endpoint = (route, param, fn) => api.get(route, wrap(async (req, res) => {
  const v = String(req.query[param] || "").trim();
  if (!v) return fail(res, "Falta el parámetro " + param);
  const result = await fn(v, req.query);
  if (result.status === false) return fail(res, result.error || "No se pudo procesar", 502);
  res.json({ ok: true, creator: "Albedo", result });
}));
endpoint("/youtube/search", "query", search);
const media = type => async url => {
  const r = await provider.download(url, type);
  if (r.path) { r.download_url = cfg.APP_URL + r.path; delete r.path; }
  return r;
};
endpoint("/youtube/audio", "url", media("audio"));
endpoint("/youtube/video", "url", media("video"));
app.use("/api", api);
app.get("/files/:id", wrap(async (req, res) => { if (!await provider.send(req.params.id, res)) fail(res, "El enlace venció", 404); }));

init().then(() => app.listen(cfg.PORT, "0.0.0.0", () => console.log("Albedo API en " + cfg.APP_URL)))
  .catch(e => { console.error("No se pudo conectar a Turso:", e.message); process.exit(1); });
