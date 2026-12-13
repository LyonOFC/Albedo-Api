const $ = s => document.querySelector(s);
const say = t => { $("#msg").textContent = t; setTimeout(() => $("#msg").textContent = "", 4000); };
async function call(url, body) {
  const r = await fetch(url, body && { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const d = await r.json();
  if (!d.ok && !d.sitekey) { say(d.error); throw new Error(d.error); }
  return d;
}
const me = () => call("/me").catch(() => { location = "/login"; return new Promise(() => {}); });
const out = async () => { await call("/auth/logout", {}); location = "/"; };
