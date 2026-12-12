const crypto = require("crypto"), axios = require("axios");
const { createClient } = require("@libsql/client");
const cfg = require("../config");
const db = createClient({ url: cfg.TURSO_DATABASE_URL, authToken: cfg.TURSO_AUTH_TOKEN });
const run = (sql, args = []) => db.execute({ sql, args });
const one = async (sql, args) => (await run(sql, args)).rows[0];
const init = () => run(`CREATE TABLE IF NOT EXISTS albedo_users(
  id INTEGER PRIMARY KEY, name TEXT, username TEXT UNIQUE, email TEXT UNIQUE, pass TEXT,
  country TEXT, project TEXT, usage TEXT, api_key TEXT UNIQUE,
  balance INTEGER DEFAULT 0, money INTEGER DEFAULT 0, claimed INTEGER DEFAULT 0, used INTEGER DEFAULT 0,
  verified INTEGER DEFAULT 0, code TEXT, code_exp INTEGER, tries INTEGER DEFAULT 0)`);

const hash = (p, salt = crypto.randomBytes(16).toString("hex")) => salt + ":" + crypto.scryptSync(p, salt, 64).toString("hex");
const check = (p, h) => crypto.timingSafeEqual(Buffer.from(hash(p, h.split(":")[0])), Buffer.from(h));
const sign = v => crypto.createHmac("sha256", cfg.TURSO_AUTH_TOKEN).update(v).digest("hex");
const cookie = id => { const v = `${id}.${Date.now() + 7 * 864e5}`; return `${v}.${sign(v)}`; };
function session(req) {
  const [id, exp, s] = (req.headers.cookie?.match(/(?:^|; )albedo=([^;]+)/)?.[1] || "").split(".");
  return s && s === sign(`${id}.${exp}`) && Number(exp) > Date.now() ? Number(id) : null;
}
async function captcha(token) {
  if (!token) return false;
  const { data } = await axios.post("https://hcaptcha.com/siteverify", new URLSearchParams({ secret: cfg.HCAPTCHA_SECRET, response: token }));
  return data.success === true;
}
const mail = (to, code) => axios.post(cfg.SENDLIB_URL, { from: cfg.SENDLIB_FROM, to, subject: "Tu código de Albedo API",
  html: `<div style="font-family:Arial,sans-serif;padding:32px"><h2>Verifica tu cuenta</h2><p>Tu código de Albedo API es:</p><p style="font-size:32px;letter-spacing:8px;color:#e8590c"><b>${code}</b></p><p>Vence en 15 minutos.</p></div>` },
  { headers: { Authorization: "Bearer " + cfg.SENDLIB_API_KEY }, timeout: 10000 });
module.exports = { cfg, run, one, init, hash, check, cookie, session, captcha, mail, crypto };
                  
