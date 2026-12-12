const axios = require("axios");
module.exports = async function search(q) {
  const { data } = await axios.get("https://www.youtube.com/results", {
    params: { search_query: q }, timeout: 10000,
    headers: { "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120", "Accept-Language": "es-ES,es;q=0.9" }
  });
  const m = data.match(/var ytInitialData = ({.+?});/);
  if (!m) throw new Error("No se pudieron extraer los videos");
  const secs = JSON.parse(m[1])?.contents?.twoColumnSearchResultsRenderer?.primaryContents?.sectionListRenderer?.contents || [];
  return secs.flatMap(s => s?.itemSectionRenderer?.contents || []).map(i => i.videoRenderer).filter(v => v?.videoId).slice(0, 20)
    .map(v => ({ title: v.title?.runs?.[0]?.text, url: "https://www.youtube.com/watch?v=" + v.videoId,
      duration: v.lengthText?.simpleText, views: v.viewCountText?.simpleText, author: v.ownerText?.runs?.[0]?.text,
      thumbnail: `https://i.ytimg.com/vi/${v.videoId}/hqdefault.jpg` }));
};
