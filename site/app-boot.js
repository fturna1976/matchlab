// MatchLab: veriyi GitHub "data" dalından okur (site yeniden yayınlanmadan güncellenir), uygulamayı başlatır
(function () {
  const REPO = 'fturna1976/matchlab';
  const SRC = location.search.includes('data=local') ? ['data/'] :
    [`https://raw.githubusercontent.com/${REPO}/data/`, `https://cdn.jsdelivr.net/gh/${REPO}@data/`];
  const bust = () => 't=' + Math.floor(Date.now() / 60000);
  async function getJSON(p) {
    if (window.ML_SNAPSHOT && window.ML_SNAPSHOT[p]) return window.ML_SNAPSHOT[p];
    let err;
    for (const b of SRC) {
      try { const r = await fetch(b + p + (b.includes('jsdelivr') ? '' : '?' + bust()), { cache: 'no-store' }); if (r.ok) return await r.json(); err = new Error(r.status + ' ' + p); }
      catch (e) { err = e; }
    }
    throw err;
  }
  const TR_D = new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', weekday: 'short', timeZone: 'Europe/Istanbul' });
  const todayStr = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Istanbul' }).format(new Date());
  const addD = (s, n) => { const d = new Date(s + 'T12:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  function label(date) {
    const t = todayStr();
    if (date === t) return 'Bugün'; if (date === addD(t, -1)) return 'Dün'; if (date === addD(t, 1)) return 'Yarın';
    return TR_D.format(new Date(date + 'T12:00:00Z'));
  }
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const pc = (x) => (x == null ? '–' : '%' + (100 * x).toFixed(1).replace('.', ','));

  function prepare(days) {
    const MS = [], PRE = { K: {}, results: [] }, BASES = {}, IMPS = {}, DAYS = [];
    for (const d of days.sort((a, b) => (a.date < b.date ? -1 : 1))) {
      if (!d.matches || !d.matches.length) continue;
      const lab = label(d.date); DAYS.push(lab);
      for (const L of d.leagues || []) {
        const ms = d.matches.filter((m) => m.league === L.code); if (!ms.length) continue;
        const key = lab + '|' + L.code, idToShort = {};
        ms.forEach((m) => { idToShort[m.home.code] = m.home.short; idToShort[m.away.code] = m.away.short; });
        let rows = (d.tables && d.tables[L.code]) || [];
        if (!rows.length) rows = ms.flatMap((m) => [m.home, m.away]).map((t) => ({ c: t.code, n: t.name, o: 0, w: 0, d: 0, l: 0, gd: 0, gf: 0, p: 0 }));
        BASES[key] = window.ML_TABLE.rank(rows.map((r) => ({ ...r, c: idToShort[r.c] || r.c })));
        const imp = (d.importance && d.importance[L.code]) || {};
        IMPS[key] = Object.fromEntries(Object.entries(imp).map(([c, v]) => [idToShort[c] || c, v]));
        for (const m of ms) {
          const R = d.results[m.id]; if (!R) continue;
          m.day = lab; m.tkey = key; m.lgName = L.name; m.lgShort = L.short;
          m.home.code = m.home.short; m.away.code = m.away.short;
          if (m.result && m.result.ft && m.result.ft[0] != null) { m.res = m.result.ft; m.result = `${m.res.join('-')}${m.result.ht ? ` (İY ${m.result.ht.join('-')})` : ''}`; } else m.result = null;
          const ch = d.changes && d.changes[m.id];
          if (ch) {
            m.change = ch;
            const p3 = (w) => w.map((x) => Math.round(100 * x)).join('/');
            const lu = (x, t) => (x && (x.out.length || x.in.length) ? `${t}: ${x.out.length ? 'yedekte/yok ' + x.out.join(', ') : ''}${x.in.length ? (x.out.length ? '; ' : '') + 'ilk 11\'de ' + x.in.join(', ') : ''}. ` : '');
            m.note = `${ch.big ? '⚠ Kayda değer değişiklik. ' : ''}Resmî 11 sonrası 1/X/2: %${p3(ch.from)} → %${p3(ch.to)}${ch.ftFrom !== ch.ftTo ? `, en olası skor ${ch.ftFrom} → ${ch.ftTo}` : ''}. ` + lu(ch.lineup.home, m.home.short) + lu(ch.lineup.away, m.away.short) + (m.note || '');
          }
          m.note = (m.lineup === 'resmi' ? 'Resmî 11 işlendi. ' : m.lineup === 'muhtemel' ? 'Kadro: son Avrupa maçının 11\'i (muhtemel). ' : '') + (m.note || '');
          PRE.K[m.id] = R.K; PRE.results.push({ id: m.id, ...R }); MS.push(m);
        }
      }
    }
    return { MS, PRE, BASES, IMPS, DAYS };
  }

  // ---------- Başarı karnesi + öğrenme günlüğü (üstteki 📊 düğmesi) ----------
  const NEED = 200; // güvenilir karar için gereken maç sayısı
  const pct = (x) => (x == null ? '–' : '%' + Math.round(100 * x));
  const dt = (iso) => new Date(iso.length <= 10 ? iso + 'T12:00:00Z' : iso).toLocaleDateString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short' });
  const f3 = (x) => (x == null ? '–' : x.toFixed(3).replace('.', ','));
  function perf(P) {
    $('perf').hidden = false;
    const M = P && P.total && P.total.model;
    $('perfSub').textContent = M && M.n ? `${M.n} maç puanlandı · model ile bahis piyasası karşılaştırması ve modelin neler öğrendiği` : 'İlk maç gecesinden sonra model, bahis piyasasıyla karşılaştırılarak puanlanır.';
  }
  // Başarı: dönem seçimi (sezon / son 30 maç / son gece), tahmin türü başına tutma + beklenti, zaman grafiği, gece gece tablo
  const KS = { per: 'season', met: 'hit' };
  const TYPES = [['hit', 'Maç sonucu (1-X-2)', 'Maç sonucu', 'pFav'], ['o25hit', '2,5 üst / alt', '2,5 Ü/A', 'pO25'], ['bttsHit', 'Karşılıklı gol', 'KG', 'pBtts'], ['htHit', 'İlk yarı sonucu', 'İY', 'pHt'], ['exact', 'Skor (ilk tahmin)', 'Skor', 'pExact'], ['top3', 'Skor (ilk 3 tahmin)', 'Skor ilk 3', 'pTop3']];
  function aggr(rows, f, pf) { let h = 0, t = 0, e = 0, ne = 0; for (const r of rows) { const m = r.model; if (!m || m[f] == null) continue; t++; h += m[f]; if (m[pf] != null) { e += m[pf]; ne++; } } return { h, t, e: ne ? e / ne : null }; }
  function chartSVG(R, f, pf) {
    const rows = R.slice().sort((a, b) => (a.date < b.date ? -1 : 1)).filter((r) => r.model && r.model[f] != null);
    if (!rows.length) return '';
    const dates = [...new Set(rows.map((r) => r.date))], pts = [];
    let ch = 0, ct = 0, ce = 0; const seen = [];
    for (const d of dates) {
      for (const r of rows.filter((x) => x.date === d)) { ch += r.model[f]; ct++; ce += r.model[pf] || 0; seen.push(r); }
      const w = seen.slice(-30), wh = w.reduce((a, r) => a + r.model[f], 0) / w.length;
      pts.push({ d, a: ch / ct, e: ce / ct, w: wh, n: ct });
    }
    const showW = rows.length > 30, vals = pts.flatMap((p) => [p.a, p.e].concat(showW ? [p.w] : []));
    const lo = Math.max(0, Math.floor((Math.min(...vals) - 0.08) * 10) / 10), hi = Math.min(1, Math.ceil((Math.max(...vals) + 0.08) * 10) / 10);
    const W = 340, H = 170, L = 30, Rr = 14, T = 10, B = 26, xs = (i) => L + (pts.length === 1 ? (W - L - Rr) / 2 : (i * (W - L - Rr)) / (pts.length - 1)), ys = (v) => T + (1 - (v - lo) / (hi - lo)) * (H - T - B);
    const line = (k, cls) => (pts.length > 1 ? `<polyline class="${cls}" points="${pts.map((p, i) => `${xs(i).toFixed(1)},${ys(p[k]).toFixed(1)}`).join(' ')}"/>` : '');
    const tk = []; for (let v = lo; v <= hi + 1e-9; v += (hi - lo) / 4) tk.push(v);
    const grid = tk.map((v) => `<line class="g" x1="${L}" x2="${W - Rr}" y1="${ys(v)}" y2="${ys(v)}"/><text class="yl" x="${L - 4}" y="${ys(v) + 3}">%${Math.round(v * 100)}</text>`).join('');
    const step = Math.max(1, Math.ceil(pts.length / 5));
    const xl = pts.map((p, i) => ((i % step === 0 && pts.length - 1 - i >= step * 0.8) || i === pts.length - 1 ? `<text class="xl" x="${xs(i)}" y="${H - 8}"${i === pts.length - 1 && pts.length > 1 ? ' style="text-anchor:end"' : i === 0 && pts.length > 1 ? ' style="text-anchor:start"' : ''}>${esc(dt(p.d))}</text>` : '')).join('');
    const dots = pts.map((p, i) => `<circle class="da" cx="${xs(i)}" cy="${ys(p.a)}" r="${pts.length > 12 ? 1.8 : 3}"><title>${dt(p.d)} · ${p.n} maç · gerçekleşen %${Math.round(100 * p.a)} · beklenen %${Math.round(100 * p.e)}</title></circle>`).join('');
    return `<svg class="kch" viewBox="0 0 ${W} ${H}" role="img" aria-label="Zaman içinde tutma oranı">${grid}${line('e', 'le')}${showW ? line('w', 'lw') : ''}${line('a', 'la')}${dots}${xl}</svg>`;
  }
  function karneScore(P) {
    const M = P && P.total && P.total.model, K = (P && P.total && P.total.market) || {};
    if (!M || !M.n) return '<div class="kv0"><span class="bdg">Henüz veri yok</span><h3>İlk maç gecesinden sonra burada puan çıkar.</h3><p>Her maç bitince her tahmin türü için tuttu/tutmadı sayılır.</p></div>';
    const ALL = P.rows || [], dates = [...new Set(ALL.map((r) => r.date))].sort().reverse();
    const R = KS.per === 'night' ? ALL.filter((r) => r.date === dates[0]) : KS.per === 'last30' ? ALL.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 30) : ALL;
    const n = R.length;
    let sa = 0, se = 0;
    const rowsH = TYPES.map(([f, lab, , pf]) => {
      const { h, t, e } = aggr(R, f, pf); if (!t) return '';
      const a = h / t; if (e != null) { sa += h; se += e * t; }
      const cls = e == null ? '' : a >= e - 0.05 ? 'w' : 'l';
      return `<div class="hr"><div class="hl"><b>${lab}</b></div><div class="hv"><b class="num ${cls}">${h}/${t}</b><small class="num">%${Math.round(100 * a)}</small></div>
        <div class="hb2"><span><i class="${cls}" style="width:${Math.round(100 * a)}%"></i>${e != null ? `<em style="left:${Math.round(100 * e)}%"></em>` : ''}</span>${e != null ? `<small>beklenen %${Math.round(100 * e)}</small>` : ''}</div></div>`;
    }).join('');
    const early = ALL.length < 30, ratio = se ? sa / se : 1;
    const badge = early ? ['', 'Henüz erken'] : ratio >= 1.03 ? ['up', 'Beklentinin üstünde'] : ratio <= 0.9 ? ['dn', 'Beklentinin altında'] : ['eq', 'Beklendiği gibi'];
    const fx = aggr(R, 'hit', 'pFav'), mh = R.filter((r) => r.market && r.market.hit).length;
    const verdict = `Maç sonucu <b>${fx.h}/${n}</b> maçta tuttu; modelin kendi olasılıklarına göre ~${(fx.e * n).toFixed(1).replace('.', ',')} beklenirdi. Aynı maçlarda piyasanın favorisi ${mh}/${n} tuttu.`;
    // trend: son 30 maç vs önceki 30 maç (seçili tür)
    const met = TYPES.find((t) => t[0] === KS.met), srt = ALL.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
    const r1 = aggr(srt.slice(0, 30), met[0], met[3]), r0 = aggr(srt.slice(30, 60), met[0], met[3]);
    let trend = `<span class="tr0">Eğilim için en az 60 maç gerekir (şu an ${ALL.length}).</span>`;
    if (r0.t >= 20 && r1.t >= 20) {
      const d = r1.h / r1.t - r0.h / r0.t, dl = (r1.h / r1.t - r1.e) - (r0.h / r0.t - r0.e), up = dl > 0.03, dn = dl < -0.03;
      trend = `<span class="tr ${up ? 'up' : dn ? 'dn' : ''}">${up ? '▲ İyileşiyor' : dn ? '▼ Kötüleşiyor' : '► Sabit'}</span> Son 30 maç %${Math.round(100 * r1.h / r1.t)}, önceki 30 maç %${Math.round(100 * r0.h / r0.t)} (${d >= 0 ? '+' : ''}${Math.round(100 * d)} puan; maç zorluğu hesaba katılarak).`;
    }
    const nights = dates.map((d) => { const rr = ALL.filter((r) => r.date === d), c = (f, pf) => { const x = aggr(rr, f, pf); return x.t ? `${x.h}/${x.t}` : '–'; }; return `<tr><td class="num">${esc(dt(d))}</td><td class="num">${rr.length}</td><td class="num">${c('hit', 'pFav')}</td><td class="num">${c('o25hit', 'pO25')}</td><td class="num">${c('bttsHit', 'pBtts')}</td><td class="num">${c('htHit', 'pHt')}</td><td class="num">${c('top3', 'pTop3')}</td></tr>`; }).join('');
    const ok = (v) => (v == null ? '<i class="c0">–</i>' : v ? '<i class="c1">✓</i>' : '<i class="c2">✗</i>');
    const list = R.slice(0, 40).map((r) => { const m = r.model || {}; return `<li><div><b>${esc(r.match)}</b> <b class="num">${esc(r.ft)}</b><small>${r.ht ? `İY ${esc(r.ht)} · ` : ''}${esc(dt(r.date))}</small></div><div class="chk"><span>1X2 ${ok(m.hit)}</span><span>Ü/A ${ok(m.o25hit)}</span><span>KG ${ok(m.bttsHit)}</span><span>İY ${ok(m.htHit)}</span><span>Skor ${m.exact ? ok(1) : m.top3 ? '<i class="c3">ilk 3</i>' : ok(0)}</span></div></li>`; }).join('');
    const sk = K.rps ? (K.rps - M.rps) / K.rps : 0, pos = Math.max(2, Math.min(98, 50 + sk * 250));
    const chip = (grp, k, lab, cur) => `<button class="kc" data-${grp}="${k}" aria-pressed="${k === cur}">${lab}</button>`;
    return `${P.demo ? '<div class="kdemo">Önizleme: grafik ve tablolar <b>örnek verilerle</b> dolduruldu (gerçekte henüz 1 maç gecesi var).</div>' : ''}
      <div class="kchips">${chip('per', 'season', 'Sezon (kümülatif)', KS.per)}${chip('per', 'last30', 'Son 30 maç', KS.per)}${chip('per', 'night', 'Son gece', KS.per)}</div>
      <div class="kv0"><div class="kl"><span class="bdg ${badge[0]}">${badge[1]}</span><span class="num" style="color:var(--mute);font-size:13px">${n} maç${KS.per === 'night' ? ' · ' + esc(dt(dates[0])) : ''}</span></div>
      <h3>Tahminlerimiz ne kadar tuttu?</h3><p>${verdict}</p>
      <div class="hits">${rowsH}</div>
      <p class="hn">Çubuk: gerçekleşen oran · siyah çizgi: modelin kendi olasılıklarına göre beklenen. Yeşil: beklenene ulaştı, kırmızı: altında.</p>
      ${early ? `<div class="kprog"><div class="bar"><i style="width:${Math.min(100, (100 * ALL.length) / NEED)}%"></i></div><small>Güvenilir karar için ${ALL.length} / ${NEED} maç.</small></div>` : ''}</div>
      <h3 class="kh3">Zaman içinde</h3>
      <div class="kchips sm">${TYPES.filter((t) => t[0] !== 'exact').map((t) => chip('met', t[0], t[2], KS.met)).join('')}</div>
      <div class="kv0 kcw">${chartSVG(ALL, met[0], met[3])}
        <div class="kleg"><span class="la">Gerçekleşen (sezon toplamı)</span><span class="le">Beklenen</span>${ALL.length > 30 ? '<span class="lw">Son 30 maç (kayan)</span>' : ''}</div>
        <p class="ktr">${trend}</p></div>
      <h3 class="kh3">Gece gece</h3>
      <div class="scroll"><table class="tbl knt"><thead><tr><th>Tarih</th><th>Maç</th><th>1X2</th><th>Ü/A</th><th>KG</th><th>İY</th><th>Skor ilk 3</th></tr></thead><tbody>${nights}</tbody></table></div>
      <details class="kexp"><summary>Maç maç: hangi tahmin tuttu? (${Math.min(40, R.length)})</summary><ul class="kml2">${list}</ul></details>
      <details class="kexp"><summary>Piyasaya karşı (şansı ayıklayan ölçü)</summary>
        <p><b>Neden ayrıca piyasayla kıyaslıyoruz?</b> Tutma oranı maçların ne kadar sürprizli geçtiğine bağlıdır: sürprizli bir gecede en iyi tahminci de çok kaçırır. Aynı maçlara bahis piyasasının verdiği olasılıklarla kıyaslamak şansı ayıklar. Dünyada tahmin modelleri bu yolla puanlanır (RPS ölçüsü).</p>
        <p style="margin-bottom:0"><b>${sk >= 0 ? `Model piyasadan %${Math.round(100 * sk)} daha isabetli` : `Model piyasadan %${Math.round(-100 * sk)} daha az isabetli`}</b> (sezon, ${M.n} maç).</p>
        <div class="gauge" aria-hidden="true"><i style="left:${pos}%"></i></div><div class="gl"><span>Geride</span><span>Piyasa</span><span>Önde</span></div></details>`;
  }
  function karneLearn(P) {
    const L = (P && P.learn) || {}, T = L.tuning, PI = L.pi, log = (L.log || []).slice().reverse(), M = P && P.total && P.total.model, need = L.need || 15;
    const W = (T && T.blend) || { market: 0.6, form: 0.15, pi: 0.15, elo: 0.1 }, nm = { market: 'Piyasa', form: 'Sezon formu', pi: 'Takım gücü', elo: 'Elo' };
    const bars = Object.entries(W).map(([k, v]) => `<div class="wbar"><span>${nm[k] || k}${k === 'elo' ? ' <small>(veri yok)</small>' : ''}</span><span><i style="width:${Math.round(100 * v)}%"></i></span><span class="num">${pct(v)}</span></div>`).join('');
    const n = (M && M.n) || 0;
    const item = (e) => {
      if (e.kind === 'sonuc') {
        const mb = e.model.rps <= e.market.rps;
        const tune = e.tune && e.tune.wait != null ? `Ağırlık ayarı için ${e.tune.wait}/${e.tune.need} maç birikti; henüz değişiklik yok.` : e.tune ? `<b>Ayar değişti:</b> ${Object.keys(e.tune.to.blend).map((k) => `${nm[k] || k} ${pct(e.tune.from.blend[k])}→${pct(e.tune.to.blend[k])}`).join(', ')}; gol çarpanı ${(e.tune.from.goalMult || 1).toFixed(2)}→${e.tune.to.goalMult.toFixed(2)}, ev sahibi çarpanı ${(e.tune.from.homeMult || 1).toFixed(2)}→${e.tune.to.homeMult.toFixed(2)}.` : '';
        return `<li><time>${esc(dt(e.date || e.t))}</time><b>${e.n} maç sonucu işlendi.</b> Model favoriyi ${e.model.hit}/${e.n}, piyasa ${e.market.hit}/${e.n} tutturdu. Hata payı (RPS) model ${f3(e.model.rps)} · piyasa ${f3(e.market.rps)} → ${mb ? 'model daha isabetliydi' : 'piyasa daha isabetliydi'}.<br>En büyük sürpriz: <b>${esc(e.surprise.match)} ${esc(e.surprise.ft)}</b> (model bu sonuca ${pct(e.surprise.p)} vermişti).<br>${tune}</li>`;
      }
      if (e.kind === 'puan') return `<li class="pu"><time>${esc(dt(e.t))}</time><b>Takım puanları güncellendi:</b> ${e.k} yeni maç öğrenildi (toplam ${e.total}).${e.up && e.up.length ? `<br>Yükselen: ${e.up.map((x) => `${esc(x.team)} +${x.d.toFixed(2)}`).join(', ')}` : ''}${e.down && e.down.length ? `<br>Düşen: ${e.down.map((x) => `${esc(x.team)} ${x.d.toFixed(2)}`).join(', ')}` : ''}</li>`;
      return '';
    };
    return `<div class="kv0"><span class="bdg">Öğrenme durumu</span>
      <h3>Takım gücü ${PI ? PI.n.toLocaleString('tr-TR') : '–'} maçtan öğrenildi${PI ? ` (${PI.teams} takım)` : ''}.</h3>
      <p>Avrupa kupaları ve 24 ulusal ligin bu sezonki her maçı, takım puanlarını her sabah günceller.</p>
      <div class="kprog"><div class="bar"><i style="width:${Math.min(100, (100 * n) / need)}%"></i></div><small>${n >= need ? 'Bileşen ağırlıkları her maç gecesinden sonra yeniden ayarlanıyor.' : `Bileşen ağırlıklarının ilk ayarı ${need} maçta başlar: ${n}/${need}.`}</small></div></div>
      <h3 class="kh3">Tahmin şu kaynakların karışımı</h3>${bars}
      <p style="font-size:12.5px;color:var(--mute);margin:4px 0 0">Model, geçmiş sonuçlara en iyi uyan karışımı kendisi bulur; az veride başlangıç değerlerine yakın kalır ki tek bir sürpriz gece onu savurmasın.</p>
      <h3 class="kh3">Öğrenme günlüğü</h3>${log.length ? `<ul class="ktl">${log.map(item).join('')}</ul>` : '<p style="color:var(--mute)">İlk maç gecesinden sonra burada kayıt başlar.</p>'}`;
  }
  function karne(tab) {
    const d = $('karneDlg'), P = PERF;
    d.querySelectorAll('.ktabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.k === tab)));
    $('karneT').textContent = tab === 'learn' ? 'Ne öğrendi?' : 'Başarı karnesi';
    $('karneS').textContent = P && P.updated ? `Son güncelleme ${new Date(P.updated).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}` : '';
    $('karneB').innerHTML = tab === 'learn' ? karneLearn(P) : karneScore(P);
    if (!d.open) d.showModal(); d.scrollTop = 0;
  }
  function wireKarne() {
    $('karneBtn').addEventListener('click', () => karne('score'));
    $('karneTeaser').addEventListener('click', () => karne('score'));
    $('karneDlg').querySelector('.ktabs').addEventListener('click', (e) => { const b = e.target.closest('button'); if (b) karne(b.dataset.k); });
    $('karneDlg').addEventListener('click', (e) => { if (e.target === $('karneDlg')) $('karneDlg').close(); });
    $('karneB').addEventListener('click', (e) => { const b = e.target.closest('.kc'); if (!b) return; if (b.dataset.per) KS.per = b.dataset.per; if (b.dataset.met) KS.met = b.dataset.met; const y = $('karneDlg').scrollTop; karne('score'); $('karneDlg').scrollTop = y; });
  }

  function upcoming(list) {
    if (!list || !list.length) return;
    $('upc').hidden = false;
    $('upl').innerHTML = list.slice(0, 24).map((f) => `<li><span class="num">${esc(label(f.date))} ${esc(f.time)}</span><span class="lg">${f.league === 'UCL' ? 'ŞL' : 'AL'}</span><span>${esc(f.home.name)} – ${esc(f.away.name)}</span></li>`).join('');
  }

  const T0 = Date.now();
  // Açılış: iPhone sesi dokunuş olmadan çalmaz. Ses açıksa logo "Dokun, başlasın" ile bekler; dokununca logo animasyonu ve ses birlikte başlar.
  let spStarted = false, spReady = false, TS = T0;
  function maybeHide() { if (!spStarted || !spReady) return; const sp = $('splash'); if (!sp) return; setTimeout(() => { sp.classList.add('off'); setTimeout(() => sp.remove(), 600); }, Math.max(0, 2100 - (Date.now() - TS))); }
  function startSplash() { if (spStarted) return; spStarted = true; TS = Date.now(); const sp = $('splash'); if (sp) sp.classList.remove('hold'); if (window.ML_SFX) ML_SFX.start(); maybeHide(); }
  function hideSplash() { spReady = true; maybeHide(); }
  function splashGate() {
    const sp = $('splash');
    if (!sp || !sp.classList.contains('hold') || !window.ML_SFX || !ML_SFX.needsTap()) { startSplash(); return; }
    const go = (e) => { if (e && e.cancelable) e.preventDefault(); sp.removeEventListener('touchend', go); sp.removeEventListener('click', go); startSplash(); };
    sp.addEventListener('touchend', go); sp.addEventListener('click', go);
  }
  let PERF = null;
  function info() {
    const L = (PERF && PERF.learn) || {}, T = L.tuning, PI = L.pi, M = PERF && PERF.total && PERF.total.model;
    const pct = (x) => (x == null ? '–' : '%' + Math.round(100 * x));
    const w = T && T.blend ? Object.entries(T.blend).map(([k, v]) => `${{ market: 'piyasa', form: 'form', pi: 'takım gücü', elo: 'Elo' }[k] || k} ${pct(v)}`).join(' · ') : 'piyasa %60 · form %15 · takım gücü %15 (başlangıç)';
    const how = `<div class="ih"><img src="${document.querySelector('.top h1 img').src}" alt=""><div><h2 id="infoT">MatchLab</h2><p class="tag">Kendini her maçtan sonra geliştiren maç simülatörü</p></div></div>
      <div class="tabs"><button data-t="use" aria-pressed="true">Nasıl kullanılır</button><button data-t="how" aria-pressed="false">Nasıl çalışır</button></div><div id="infoTab"></div>`;
    const USE = `<ol class="use">
      <li><b>Hiçbir ayar yok.</b> Ana ekrana bir kez eklemen yeter; uygulama ve veriler her gün kendiliğinden güncellenir.</li>
      <li><b>Üstteki kısaltmalar</b> günün maçları. Birine dokun, o maç açılır. <b>✓11</b>: resmî kadro işlendi. <b>⚠</b>: resmî 11 sonrası tahmin belirgin değişti (sarı şerit de çıkar).</li>
      <li><b>"Modelin tahmini" kartı</b> asıl sonuçtur: 1-X-2, en olası skor, ilk yarı, 2,5 üst ve karşılıklı gol olasılıkları.</li>
      <li><b>Maçı izle</b>: olası bir maçı dakika dakika canlı izlersin; skor, lig sırası ve puan tablosu anlık değişir. Her izleme farklı biter, tahmin değildir.</li>
      <li><b>Sahadaki oyuncuya dokunursan</b> onu kadrodan çıkarırsın (ör. son dakika sakatlık haberi); izleme buna göre oynar.</li>
      <li><b>▦ Tüm tahminler</b>: günün bütün maçlarının tahminini tek ekranda görürsün; satıra dokununca o maç açılır.</li>
      <li><b>📊 (sağ üst)</b>: Başarı karnesi — model bahis piyasasına karşı ne kadar isabetli — ve <b>Ne öğrendi?</b> günlüğü.</li>
      <li><b>Aşağı kaydır</b>: maçın önemi, puan durumu ve bütün maçların tablosu.</li></ol>`;
    const HOW = `<div class="kp"><div><b>50.000</b><small>simülasyon / maç</small></div><div><b>4</b><small>bağımsız veri kaynağı</small></div><div><b>Her gece</b><small>kendi kendine öğrenir</small></div></div>
      <h3><span>1</span>Veri, otomatik</h3><p>Her sabah fikstür, bahis oranları, kadrolar, oyuncu istatistikleri ve puan durumu çekilir. Resmî 11'ler maçtan ~1 saat önce, sonuçlar maç bitince işlenir. Elle hiçbir şey girilmez.</p>
      <h3><span>2</span>Dört görüşün harmanı</h3><p>Bahis piyasası (marjı temizlenmiş), sezon formu, kendi öğrenen <b>takım gücü</b> (2.000+ lig ve Avrupa maçından) ve Elo ayrı ayrı beklenen gol hesaplar; hepsi tek tahminde birleşir.</p>
      <h3><span>+</span>Maçın önemi (motivasyon)</h3><p>Gecenin bütün maçları birlikte simüle edilir; her takımın gruptan çıkma şansının bu maça ne kadar bağlı olduğu ölçülür. Kazanmak zorunda olan takımın gol beklentisi biraz artar (en fazla %6), geride kalınca son dakikalarda daha sert basar; oynayacak bir şeyi kalmayan takımınki biraz düşer. Bu etkinin gücünü de model sonuçlardan kendisi öğrenir.</p>
      <h3><span>3</span>Dakika dakika maç</h3><p>Her maç 50.000 kez oynatılır: oyuncu gücü, şut ve xG, kaleci, skor durumu, kart, penaltı, değişiklik, yorgunluk. Olasılıklar bu 50.000 maçın sayımıdır.</p>
      <h3><span>4</span>Kendi kendine öğrenme</h3><p>Her maçtan sonra <b>takım güçleri</b> düzeltilir, <b>kaynak ağırlıkları</b> geçmiş isabete göre ayarlanır, <b>gol düzeyi ve iç saha avantajı</b> kalibre edilir. Değişiklikler kademeli yapılır.</p>
      <h3><span>5</span>Dürüst karne</h3><p>Her tahmin maçtan önce kilitlenir ve sonuçla puanlanır; ölçüt bahis piyasasıdır.</p>
      <div class="learn">Öğrenme durumu: <b>${T ? T.n + ' maçtan ders çıkarıldı' : 'ilk sonuçlar bekleniyor'}</b>${PI && PI.n ? ` · takım gücü <b>${PI.n}</b> maçtan, ${PI.teams} takım` : ''}<br>Güncel ağırlıklar: ${w}${T ? `<br>Gol düzeyi ×${T.goalMult} · iç saha ×${T.homeMult}` : ''}${M && M.n ? `<br>Şimdiye kadar ${M.n} maç · favori isabeti ${pct(M.hit)}` : ''}</div>`;
    $('infoBody').innerHTML = how + '<p class="foot">Tahminler olasılıktır, kesinlik değildir. %60 favori, on maçın dördünde kazanamaz.</p>';
    const tab = (t) => { $('infoTab').innerHTML = (t === 'use' ? USE : HOW) + '<p class="isig"><span lang="en">designed by</span> <b>Fatih Turna</b></p>'; $('infoBody').querySelectorAll('.tabs button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.t === t))); };
    $('infoBody').querySelector('.tabs').onclick = (e) => { const b = e.target.closest('button'); if (b) tab(b.dataset.t); };
    tab('use');
    $('infoDlg').showModal();
  }
  function wireUi() {
    $('infoBtn').addEventListener('click', info); wireKarne();
    const sb = $('sndBtn'), paint = () => { sb.textContent = window.ML_SFX && ML_SFX.on ? '🔊' : '🔇'; };
    paint(); sb.addEventListener('click', () => { if (window.ML_SFX) ML_SFX.toggle(); paint(); });
    splashGate();
  }
  let IDXU = null;
  function alerts(idx, fresh) {
    const A = (idx.alerts || []), bar = $('alertBar');
    if (!A.length && !fresh) { bar.hidden = true; return; }
    const p3 = (w) => w.map((x) => Math.round(100 * x)).join('/');
    bar.innerHTML = (fresh ? '<b>Yeni veri geldi.</b> ' : '') + (A.length ? `<b>⚠ Tahmin güncellendi (resmî 11):</b>` + A.map((a) => `<button class="al" data-id="${esc(a.id)}">${esc(a.match)}: %${p3(a.from)} → %${p3(a.to)}${a.ftFrom !== a.ftTo ? ` · skor ${esc(a.ftFrom)} → ${esc(a.ftTo)}` : ''}</button>`).join('') : '')
      + (fresh ? '<button id="reloadBtn">Yenile</button>' : '') + '<button id="alClose">Kapat</button>';
    bar.hidden = false;
    bar.onclick = (e) => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.id === 'reloadBtn') location.reload();
      else if (b.id === 'alClose') bar.hidden = true;
      else if (b.dataset.id) { const c = document.querySelector(`.chip[data-i]`) && [...document.querySelectorAll('.chip')].find((x) => window.__MS && window.__MS[+x.dataset.i] && window.__MS[+x.dataset.i].id === b.dataset.id); if (c) c.click(); }
    };
  }
  async function poll() {
    try {
      const idx = await getJSON('index.json'); IDXU = idx.updated;
      if (IDXU && idx.updated !== IDXU) {
        alerts(idx, true);
        if ('Notification' in window && Notification.permission === 'granted' && (idx.alerts || []).length) new Notification('MatchLab: tahmin güncellendi', { body: idx.alerts.map((a) => a.match).join(', '), icon: 'icons/icon-192.png' });
        IDXU = idx.updated;
      }
    } catch (e) {}
  }
  async function boot() {
    wireUi();
    try {
      const idx = await getJSON('index.json');
      const dates = (idx.days || []).filter((d) => d.n > 0).slice(0, 3).map((d) => d.date);
      const days = (await Promise.all(dates.map((d) => getJSON(`days/${d}.json`).catch(() => null)))).filter(Boolean);
      const D = prepare(days);
      const t = todayStr(), todayN = (idx.days || []).find((d) => d.date === t);
      const upd = idx.updated ? new Date(idx.updated).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : '';
      $('sub').textContent = `Şampiyonlar Ligi ve Avrupa Ligi · veri güncellemesi ${upd}`;
      if (!todayN || !todayN.n) { $('empty').hidden = false; $('empty').textContent = 'Bugün Şampiyonlar Ligi / Avrupa Ligi maçı yok. Aşağıda son maç gecesi ve sıradaki maçlar var.'; upcoming(idx.upcoming); }
      window.__MS = D.MS; alerts(idx, false); setInterval(poll, 180000);
      if (D.MS.length) APP(D); else document.querySelectorAll('main.band,.band.res,.band.all').forEach((e) => { e.hidden = true; });
      hideSplash();
      PERF = await getJSON('perf.json').catch(() => null); perf(PERF);
    } catch (e) {
      hideSplash();
      $('empty').hidden = false; $('empty').innerHTML = `Veri yüklenemedi (${esc(e.message)}). İnternet bağlantısını kontrol edip sayfayı yenile.`;
      document.querySelectorAll('main.band,.band.res,.band.all').forEach((x) => { x.hidden = true; });
    }
  }
  window.addEventListener('DOMContentLoaded', boot);
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {});
})();
