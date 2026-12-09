// ClubElo (ücretsiz, anahtarsız): tüm Avrupa kulüplerinin güncel Elo puanı
const fs = require('fs');
const norm = (s) => String(s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase()
  .replace(/ø/g, 'o').replace(/æ/g, 'ae').replace(/ß/g, 'ss').replace(/ı/g, 'i').replace(/[^a-z0-9 ]/g, ' ')
  .replace(/\b(fc|cf|ac|sc|ssc|as|afc|sk|fk|osc|cp|sv|bk|if|ca|cd|rc|club|calcio|1907|1909|1899|1900|de|ud|vfb|vfl|tsg|rcd|nk|hnk|gnk|bsc|kv|krc|psv)\b/g, ' ')
  .replace(/\s+/g, ' ').trim();
// API-Football adı -> ClubElo adı (bilinen farklılıklar)
const ALIAS = {
  'paris saint germain': 'paris sg', 'manchester united': 'man united', 'manchester city': 'man city', 'bayern munchen': 'bayern', 'bayern munich': 'bayern',
  'borussia dortmund': 'dortmund', 'atletico madrid': 'atletico', 'inter': 'inter', 'internazionale': 'inter', 'ac milan': 'milan', 'sporting': 'sporting',
  'sporting lisbon': 'sporting', 'bodo glimt': 'bodoe glimt', 'red bull salzburg': 'salzburg', 'rb leipzig': 'rb leipzig', 'leipzig': 'rb leipzig',
  'olympiakos piraeus': 'olympiakos', 'olympiacos': 'olympiakos', 'fenerbahce': 'fenerbahce', 'galatasaray': 'galatasaray', 'besiktas': 'besiktas',
  'tottenham': 'tottenham', 'tottenham hotspur': 'tottenham', 'nottingham forest': 'forest', 'newcastle': 'newcastle', 'eintracht frankfurt': 'frankfurt',
  'bayer leverkusen': 'leverkusen', 'borussia monchengladbach': 'gladbach', 'real betis': 'betis', 'celta vigo': 'celta', 'athletic club': 'bilbao',
  'olympique lyonnais': 'lyon', 'lyon': 'lyon', 'olympique marseille': 'marseille', 'marseille': 'marseille', 'stade rennais': 'rennes', 'lille': 'lille',
  'pafos': 'pafos', 'fc copenhagen': 'kobenhavn', 'copenhagen': 'kobenhavn', 'slavia praha': 'slavia praha', 'slavia prague': 'slavia praha', 'sparta praha': 'sparta praha',
  'dinamo zagreb': 'dinamo zagreb', 'crvena zvezda': 'crvena zvezda', 'ferencvarosi tc': 'ferencvaros', 'young boys': 'young boys', 'maccabi tel aviv': 'maccabi tel aviv',
  'shakhtar donetsk': 'shakhtar', 'dynamo kyiv': 'dynamo kyiv', 'qarabag': 'karabakh agdam', 'qarabag fk': 'karabakh agdam', 'union st gilloise': 'union sg',
  'club brugge kv': 'brugge', 'club brugge': 'brugge', 'aek athens': 'aek', 'aek athens fc': 'aek', 'paok': 'paok', 'lask linz': 'lask', 'lask': 'lask',
  'sabah fk': 'sabah', 'viking': 'viking', 'slovan bratislava': 'slovan bratislava', 'como': 'como', 'napoli': 'napoli', 'as roma': 'roma', 'roma': 'roma',
};
function parseCSV(txt) {
  const rows = txt.trim().split(/\r?\n/), head = rows.shift().split(',');
  return rows.map((r) => Object.fromEntries(r.split(',').map((v, i) => [head[i], v])));
}
async function load(date, cacheFile, logArr) {
  const L = (m) => { if (logArr) logArr.push('ClubElo: ' + m); };
  for (const url of [`http://api.clubelo.com/${date}`, `https://api.clubelo.com/${date}`, `http://clubelo.com/API/${date}`]) {
  try {
    const res = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 MatchLab' } });
    if (!res.ok) { L(url + ' ' + res.status); continue; }
    const txt = await res.text();
    const rows = parseCSV(txt).map((r) => ({ club: r.Club, country: r.Country, elo: +r.Elo })).filter((r) => r.elo > 0);
    L(url + ' satır ' + rows.length + (rows.length ? '' : ' başı: ' + txt.slice(0, 80)));
    if (rows.length > 100) { if (cacheFile) { fs.mkdirSync(require('path').dirname(cacheFile), { recursive: true }); fs.writeFileSync(cacheFile, JSON.stringify(rows)); } return rows; }
  } catch (e) { L(url + ' hata ' + e.message); }
  }
  if (cacheFile && fs.existsSync(cacheFile)) return JSON.parse(fs.readFileSync(cacheFile, 'utf8'));
  return [];
}
function tokens(s) { return new Set(norm(s).split(' ').filter((t) => t.length > 1)); }
function match(rows, name) {
  if (!rows.length) return null;
  const n = norm(name), target = ALIAS[n] || ALIAS[norm(name.replace(/\bFC\b|\bCF\b/g, ''))] || n;
  let r = rows.find((x) => norm(x.club) === target); if (r) return r;
  const T = tokens(target); let best = null, bs = 0;
  for (const x of rows) {
    const X = tokens(x.club); let inter = 0; T.forEach((t) => { if (X.has(t)) inter++; });
    let s = inter / Math.max(1, Math.min(T.size, X.size));
    if (norm(x.club).startsWith(target) || target.startsWith(norm(x.club))) s += 0.5;
    if (s > bs || (s === bs && best && x.elo > best.elo)) { bs = s; best = x; }
  }
  return bs >= 0.99 ? best : null;
}
module.exports = { load, match, norm };
