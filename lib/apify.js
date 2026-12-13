// Descargas con el actor johnvc/youtube-download-api de Apify (sin cookies)
const crypto = require("crypto"), axios = require("axios");
const cfg = require("../config");
const API = "https://api.apify.com/v2/acts/johnvc~youtube-download-api/run-sync-get-dataset-items";
const files = new Map();
const auth = () => ({ Authorization: "Bearer " + cfg.APIFY_TOKEN });

async function download(url, type) {
  if (!cfg.APIFY_TOKEN) return { status: false, error: "Falta APIFY_TOKEN en config.js" };
  const video = String(url).match(/(?:youtu\.be\/|[?&]v=|\/shorts\/)([A-Za-z0-9_-]{11})/)?.[1];
  if (!video) return { status: false, error: "Enlace de YouTube no válido" };
  try {
    const { data } = await axios.post(API, {
      videoUrls: [video], format: type, quality: "360p", videoCodec: "h264", audioFormat: "mp3", maxMinutes: 15
    }, { headers: auth(), timeout: 290000 });
    const row = data[0];
    if (row?.resultType !== "file") return { status: false, error: row?.errorMessage || (row?.resultType === "skipped" ? "El video dura más de 15 minutos" : "El proveedor no entregó el archivo") };
    const id = crypto.randomBytes(12).toString("hex"), ext = type === "audio" ? "mp3" : "mp4";
    files.set(id, { url: row.fileUrl, name: String(row.title || video).replace(/[^\p{L}\p{N} _-]/gu, "").slice(0, 80) + "." + ext });
    setTimeout(() => files.delete(id), 36e5).unref();
    return { status: true, title: row.title, duration: row.durationSeconds, format: ext, expires_in: "1 hora", path: "/files/" + id };
  } catch (e) {
    const msg = e.response?.data?.error?.message || e.message;
    console.error("apify:", msg);
    return { status: false, error: "Proveedor: " + msg };
  }
}

async function send(id, res) {
  const f = files.get(id);
  if (!f) return false;
  const r = await axios.get(f.url, { headers: auth(), responseType: "stream" });
  res.attachment(f.name);
  r.data.on("error", () => res.destroy()).pipe(res);
  return true;
}
module.exports = { download, send };
