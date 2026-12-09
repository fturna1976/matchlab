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

  function perf(P) {
    if (!P || !P.total || !P.total.model || !P.total.model.n) {
      $('perf').hidden = false; $('perf').querySelectorAll('h3,.sub+.cal,.cal,.calx,.scroll,h3+.sub').forEach((e) => { e.hidden = true; }); $('perfSub').hidden = false; $('perfSub').textContent = 'Henüz sonuçlanan maç yok. İlk maç gecesinden sonra model, bahis piyasasıyla karşılaştırılarak burada puanlanır.'; return;
    }
    $('perf').hidden = false;
    const M = P.total.model, K = P.total.market || {}, E = P.total.elo || {};
    $('perfSub').textContent = `${M.n} maç · son güncelleme ${new Date(P.updated).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul' })}. Karşılaştırma: bahis piyasasının marjı temizlenmiş olasılıkları (piyasa, yenmesi en zor ölçüt).`;
    const cmp = (a, b, low) => (a == null || b == null ? '' : `<span class="vs">piyasa ${typeof b === 'number' && b < 1.5 && !low ? pc(b) : b.toFixed ? b.toFixed(3).replace('.', ',') : b} · </span><span class="${(low ? a <= b : a >= b) ? 'better' : 'worse'}">${(low ? a <= b : a >= b) ? 'iyi' : 'geride'}</span>`);
    $('perfK').innerHTML = [
      ['Favori tuttu (1X2)', pc(M.hit), cmp(M.hit, K.hit)],
      ['RPS (düşük iyi)', M.rps != null ? M.rps.toFixed(3).replace('.', ',') : '–', cmp(M.rps, K.rps, true)],
      ['Kesin skor (1. tahmin)', pc(M.exact), ''],
      ['Kesin skor (ilk 3)', pc(M.top3), ''],
      ['2.5 Üst/Alt doğru', pc(M.o25hit), ''],
      ['İlk yarı sonucu doğru', pc(M.htHit), ''],
    ].map(([k, v, c]) => `<div><small>${k}</small><b class="num">${v}</b>${c ? `<small>${c}</small>` : ''}</div>`).join('');
    const cal = P.calib || [];
    $('cal').innerHTML = cal.map((b) => (b ? `<div style="height:${Math.max(2, 100 * b.y)}%" title="${b.n} olasılık · gerçekleşme ${pc(b.y)}"><i style="bottom:${100 * b.p}%;position:absolute"></i></div>` : '<div style="height:0"></div>')).join('');
    $('cal').querySelectorAll('i').forEach((i) => { const h = parseFloat(i.style.bottom); i.style.bottom = ''; i.style.top = `calc(${100 - h}% - ${100 - parseFloat(i.parentElement.style.height)}%)`; });
    $('calx').innerHTML = cal.map((_, i) => `<span>%${i * 10}–${i * 10 + 10}</span>`).join('');
    $('perfT').querySelector('tbody').innerHTML = (P.rows || []).slice(0, 40).map((r) => `<tr><td class="num">${esc(r.date.slice(5))}</td><td>${esc(r.match)}</td><td class="num"><b>${esc(r.ft)}</b>${r.ht ? ` (İY ${esc(r.ht)})` : ''}</td><td class="num">${r.model ? pc(r.model.p) + (r.model.hit ? ' ✓' : '') : '–'}</td><td class="num">${r.market ? pc(r.market.p) + (r.market.hit ? ' ✓' : '') : '–'}</td><td>${r.model && r.model.exact ? '✓' : r.model && r.model.top3 ? 'ilk 3' : '–'}</td></tr>`).join('');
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
      <li><b>Aşağı kaydır</b>: maçın önemi, puan durumu, bütün maçların tablosu ve en altta <b>Başarı karnesi</b>.</li></ol>`;
    const HOW = `<div class="kp"><div><b>50.000</b><small>simülasyon / maç</small></div><div><b>4</b><small>bağımsız veri kaynağı</small></div><div><b>Her gece</b><small>kendi kendine öğrenir</small></div></div>
      <h3><span>1</span>Veri, otomatik</h3><p>Her sabah fikstür, bahis oranları, kadrolar, oyuncu istatistikleri ve puan durumu çekilir. Resmî 11'ler maçtan ~1 saat önce, sonuçlar maç bitince işlenir. Elle hiçbir şey girilmez.</p>
      <h3><span>2</span>Dört görüşün harmanı</h3><p>Bahis piyasası (marjı temizlenmiş), sezon formu, kendi öğrenen <b>takım gücü</b> (2.000+ lig ve Avrupa maçından) ve Elo ayrı ayrı beklenen gol hesaplar; hepsi tek tahminde birleşir.</p>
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
    $('infoBtn').addEventListener('click', info);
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
