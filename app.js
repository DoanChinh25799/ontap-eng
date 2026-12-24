{
const D = window.DATA;
const ITEMS = D.plan.items;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const pad = n => String(n).padStart(2, '0');
const iso = d => d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
const today = () => iso(new Date());
const addDays = (s, k) => { const [y, m, d] = s.split('-').map(Number); return iso(new Date(y, m - 1, d + k)); };
const WD = ['Chủ nhật', 'Thứ 2', 'Thứ 3', 'Thứ 4', 'Thứ 5', 'Thứ 6', 'Thứ 7'];
const dateObj = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dlabel = s => { const d = dateObj(s); return WD[d.getDay()] + ' ' + pad(d.getDate()) + '/' + pad(d.getMonth() + 1); };
const norm = s => String(s).normalize('NFC').toLowerCase().replace(/\.(pdf|mp3|m4a|docx)$/, '').replace(/[^\p{L}\p{N}]+/gu, '');
const TYPE = {rule: 'Quy tắc', pattern: 'Mẫu câu', example: 'Nói câu này', cloze: 'Điền từ', pair: 'Phân biệt', ipa: 'Phát âm', vocab: 'Từ vựng', conj: 'Chia động từ', kanji: 'Hán tự', count: 'Cách đếm', kaiwa: 'Câu hỏi kaiwa', kana: 'Chữ cái'};
const EXTRAS = D.extras || [];
const XN = new Set(EXTRAS.flatMap(x => x.decks));
const itemOf = n => ITEMS.find(i => i.n === n) || {n};
const VOC = new Set(['vocab', 'kanji', 'count', 'kaiwa']);
const isVoc = c => VOC.has(c.type);
const WEEKS = D.plan.weeks || 8, NTRACK = D.plan.tracks ?? 27, LANG = D.plan.lang || 'tiếng Anh';
const PFX = D.plan.id ? D.plan.id + '.' : '';

/* ---------- lưu trữ nhỏ (localStorage) ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('hoc.' + PFX + k); return v ? JSON.parse(v) : d; } catch { return d; } },
  set(k, v) { try { localStorage.setItem('hoc.' + PFX + k, JSON.stringify(v)); } catch {} }
};

/* ---------- IndexedDB cho PDF / mp3 ---------- */
const idb = (() => {
  let p;
  const open = () => p || (p = new Promise((res, rej) => {
    const r = indexedDB.open('hoc', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', {keyPath: 'k'});
    r.onsuccess = () => res(r.result); r.onerror = () => rej(r.error);
  }));
  const run = (mode, fn) => open().then(db => new Promise((res, rej) => {
    const t = db.transaction('files', mode); const req = fn(t.objectStore('files'));
    t.oncomplete = () => res(req ? req.result : undefined); t.onerror = () => rej(t.error); t.onabort = () => rej(t.error);
  }));
  return {put: o => run('readwrite', s => s.put(o)), get: k => run('readonly', s => s.get(k)),
          keys: () => run('readonly', s => s.getAllKeys()), clear: () => run('readwrite', s => s.clear())};
})();
let FILES = new Set();
const refreshFiles = () => idb.keys().then(k => { FILES = new Set(k); }).catch(() => { FILES = new Set(); });

/* ---------- tham chiếu file / track trong lịch ---------- */
const fileRef = r => {
  if (r.startsWith('doc:')) { const n = +r.slice(4); return {doc: n, label: D.docs[n].title, part: ''}; }
  const base = r.split(' – ')[0], name = base.split('/').pop();
  const m = name.match(/^Phiếu (\d+)/);
  return m ? {sheet: +m[1], label: 'Phiếu ' + m[1]} : {key: norm(name), label: name.replace(/\.pdf$/i, ''), part: r.split(' – ')[1] || ''};
};
const trackNums = s => { const out = []; for (const m of String(s).matchAll(/(\d+)(?:\s*[–-]\s*(\d+))?/g)) { const a = +m[1], b = +(m[2] || m[1]); for (let i = a; i <= b && i <= NTRACK; i++) out.push(i); } return out; };
const trackKey = n => 'track' + n;

/* ---------- flashcard: lặp lại ngắt quãng (hộp Leitner) ---------- */
const GAP = [0, 1, 3, 7, 14, 30];
let SRS = store.get('srs', {});
let UNLOCK = store.get('unlock', []);
const lessonsF = () => [...ITEMS.filter(i => D.cards[i.n]), ...[...XN].filter(n => D.cards[n]).map(n => ({n}))];
const openLessons = () => lessonsF().filter(i => (i.date && i.date <= today()) || UNLOCK.includes(i.n));
const allCards = list => list.flatMap(i => D.cards[i.n].cards.map((c, j) => ({...c, id: c.id || i.n + '-' + j, n: i.n})));
/* từ vựng của lớp: có sẵn trong data.js (D.vocab); bản cũ nạp từ file .json */
let VPACK = null;
const loadVocab = async () => {
  if (VPACK !== null) return; VPACK = false;
  for (const n of Object.keys(D.cards)) { const d = D.cards[n]; d.cards = d.cards.filter(c => !d.pack || !String(c.id).startsWith('v')); if (d.packOnly && !d.cards.length) delete D.cards[n]; }
  try { if (D.vocab) VPACK = D.vocab; else { const f = await idb.get('__vocab'); if (!f) return; VPACK = JSON.parse(f.data); } } catch { return; }
  for (const [n, cs] of Object.entries(VPACK.decks || {})) {
    const it = ITEMS.find(i => i.n === +n); if (!it) continue;
    D.cards[n] = D.cards[n] || {title: it.kind === 'kaiwa' ? 'Câu hỏi kaiwa ' + ((it.morning.match(/[①-④][^+(]*/) || [''])[0]).trim() : it.morning.replace(/^(Ôn\/bù|Ôn): /, ''), cards: [], packOnly: 1};
    const have = new Set(D.cards[n].cards.filter(c => c.type === 'vocab').flatMap(c => String(c.say).split('、')));
    D.cards[n].pack = 1; D.cards[n].cards.push(...cs.filter(c => c.type !== 'vocab' || !have.has(c.say)));
  }
  const pend = store.get('pend', ''); if (pend) { store.set('pend', ''); mergeProg(decProg(pend)); }
};
const vocCount = () => VPACK ? Object.values(VPACK.decks).reduce((a, d) => a + d.length, 0) : 0;
const isDue = c => { const s = SRS[c.id]; return !s || s.due <= today(); };
let STAR = store.get('star', []);
const everyCard = () => allCards(lessonsF());
const starCards = () => everyCard().filter(c => STAR.includes(c.id));
const hardCards = () => everyCard().filter(c => (SRS[c.id]?.l || 0) >= 2).sort((a, b) => SRS[b.id].l - SRS[a.id].l);
const practiceBlock = () => { const ns = STAR.length ? starCards().length : 0;
  return `<h2>Học lại</h2><div class="row"><a class="btn${ns ? ' pri' : ''}" href="#starred">★ Thẻ đánh dấu (${ns})</a></div>
  <p class="meta">Bấm ☆ trên thẻ để đánh dấu học lại. Thẻ không đánh dấu: sang thẻ sau là tính "nhớ lần này"; nhớ ${KNOWN} lần liên tiếp (qua các lần ôn) mới là đã thuộc.</p>`; };
const KNOWN = 3;
const status = c => STAR.includes(c.id) ? 'star' : !SRS[c.id] ? 'new' : SRS[c.id].b >= KNOWN ? 'known' : 'seen';
const STLBL = {star: '★ cần học lại', new: '🆕 mới', seen: 'đã học, đang ôn', known: '✓ đã thuộc'};
const starsOf = it => !D.cards[it.n] ? 0 : allCards([it]).filter(c => STAR.includes(c.id)).length;
const BATCH = 20;
const newToday = () => { const o = store.get('newc', {}); return o.d === today() ? o.n : 0; };
/* thẻ mới: theo thứ tự buổi (buổi lỡ học đứng trước), trong mỗi buổi xen kẽ ngữ pháp / từ vựng */
const interleave = cs => { const g = cs.filter(c => !isVoc(c)), v = cs.filter(isVoc), o = [];
  for (let i = 0; i < Math.max(g.length, v.length); i++) { if (g[i]) o.push(g[i]); if (v[i]) o.push(v[i]); } return o; };
const unseen = it => allCards([it]).filter(c => !SRS[c.id]);
const newCards = () => openLessons().flatMap(it => interleave(unseen(it)));
/* ôn lại: thẻ đã học tới hạn; thẻ ★ / hộp thấp trước */
const reviewCards = () => allCards(openLessons()).filter(c => SRS[c.id] && isDue(c))
  .sort((a, b) => STAR.includes(b.id) - STAR.includes(a.id) || SRS[a.id].b - SRS[b.id].b || (SRS[a.id].due < SRS[b.id].due ? -1 : 1));
/* buổi đã qua ngày mà còn thẻ chưa học */
const owed = () => ITEMS.filter(i => i.date <= today() && D.cards[i.n]).map(i => ({it: i, left: unseen(i).length})).filter(x => x.left);
/* mục Thẻ chưa học: mọi buổi + bài riêng còn thẻ chưa học, bấm vào học thẳng các thẻ đó */
const unseenBlock = () => {
  const rows = lessonsF().map(i => ({i, left: unseen(i).length})).filter(x => x.left), tot = rows.reduce((a, x) => a + x.left, 0);
  if (!rows.length) return '<h2 id="chuahoc">Thẻ chưa học</h2><p class="meta">Bạn đã học hết mọi thẻ. 🎉</p>';
  return `<h2 id="chuahoc">Thẻ chưa học · ${tot} thẻ</h2><p class="meta">Bấm một dòng để học ngay các thẻ chưa học của buổi / bài đó (không lẫn thẻ đã học).</p><ul class="list">` +
    rows.map(({i, left}) => { const t = i.date, d = t && dateObj(t), past = t && t <= today();
      return `<li><a href="#owe-${i.n}"><span class="d">${t ? `${WD[d.getDay()]}<b>${pad(d.getDate())}/${pad(d.getMonth() + 1)}</b>` : '<b>Bài riêng</b>'}</span><span>${esc(t ? i.morning.replace(/^(Ôn\/bù|Ôn): /, '') : D.cards[i.n].title)} <span class="tag${past ? ' r' : ''}">${t && !past ? 'chưa tới ngày · ' : 'còn '}${left} thẻ</span>${starsOf(i) ? ` <span class="tag">★ ${starsOf(i)}</span>` : ''}</span></a></li>`; }).join('') + '</ul>';
};
const owedBlock = () => { const o = owed(); if (!o.length) return '';
  return `<h2>Buổi còn nợ thẻ (${o.length})</h2><p class="meta">Buổi đã qua ngày nhưng còn thẻ chưa học. "Thẻ mới" tự lấy từ buổi cũ nhất trước; bấm một buổi để học ngay các thẻ chưa học của buổi đó (không phải lướt lại thẻ cũ).</p><ul class="list">` +
    o.map(({it, left}) => { const d = dateObj(it.date);
      return `<li><a href="#owe-${it.n}"><span class="d">${WD[d.getDay()]}<b>${pad(d.getDate())}/${pad(d.getMonth() + 1)}</b></span><span>${esc(it.morning.replace(/^(Ôn\/bù|Ôn): /, ''))} <span class="tag">còn ${left} thẻ</span></span></a></li>`; }).join('') + '</ul>'; };
const grade = (c, good) => {
  if (!SRS[c.id]) store.set('newc', {d: today(), n: newToday() + 1});
  const s = SRS[c.id] || {b: 0};
  s.b = good ? Math.min(s.b + 1, 5) : 0;
  if (!good) s.l = (s.l || 0) + 1;
  s.due = addDays(today(), good ? GAP[s.b] : 0);
  SRS[c.id] = s; store.set('srs', SRS);
};

/* ---------- trình phát audio ---------- */
const au = $('#audio');
let PL = [], PI = 0, LOOP = false;
const RATES = [0.75, 0.9, 1, 1.25];
const playList = async (nums, start = 0) => {
  PL = nums.filter(n => FILES.has(trackKey(n)));
  if (!PL.length) { alert2('Chưa nạp file nghe. Vào tab Tài liệu để nạp.'); return; }
  PI = Math.max(0, PL.indexOf(start)); await loadTrack(); au.play().catch(() => {});
};
const loadTrack = async () => {
  const f = await idb.get(trackKey(PL[PI]));
  if (au.src) URL.revokeObjectURL(au.src);
  au.src = URL.createObjectURL(new Blob([f.data], {type: f.type || 'audio/mpeg'})); au.playbackRate = store.get('rate', 1);
  $('#pTitle').textContent = f.name.replace(/\.mp3$/i, '') + (PL.length > 1 ? `  (${PI + 1}/${PL.length})` : '');
  $('#player').classList.add('on'); document.body.classList.add('playing'); $('#pRate').textContent = au.playbackRate + '×';
};
$('#pPlay').onclick = () => au.paused ? au.play() : au.pause();
au.onplay = () => { $('#pPlay').textContent = '❚❚'; };
au.onpause = () => { $('#pPlay').textContent = '▶︎'; };
$('#pBack').onclick = () => { au.currentTime = Math.max(0, au.currentTime - 5); };
$('#pFwd').onclick = () => { au.currentTime += 5; };
$('#pRate').onclick = () => { const r = RATES[(RATES.indexOf(au.playbackRate) + 1) % RATES.length]; au.playbackRate = r; store.set('rate', r); $('#pRate').textContent = r + '×'; };
$('#pLoop').onclick = () => { LOOP = !LOOP; $('#pLoop').textContent = LOOP ? 'Lặp ✓' : 'Lặp'; };
$('#pNext').onclick = async () => { if (PL.length > 1) { PI = (PI + 1) % PL.length; await loadTrack(); au.play().catch(() => {}); } };
$('#pClose').onclick = () => { au.pause(); $('#player').classList.remove('on'); document.body.classList.remove('playing'); };
au.onended = async () => { if (LOOP) { au.currentTime = 0; au.play(); } else if (PI < PL.length - 1) { PI++; await loadTrack(); au.play().catch(() => {}); } };
au.ontimeupdate = () => { if (au.duration) $('#pSeek').value = 100 * au.currentTime / au.duration; };
$('#pSeek').oninput = e => { if (au.duration) au.currentTime = e.target.value / 100 * au.duration; };

/* ---------- xem PDF (pdf.js) ---------- */
let pdfLib = null;
const loadPdfLib = () => pdfLib ? Promise.resolve(pdfLib) : new Promise((res, rej) => {
  const s = document.createElement('script'); s.src = 'pdfjs/pdf.min.js';
  s.onload = () => { pdfLib = window.pdfjsLib; pdfLib.GlobalWorkerOptions.workerSrc = 'pdfjs/pdf.worker.min.js'; res(pdfLib); };
  s.onerror = rej; document.head.appendChild(s);
});
let pdfObs = null;
const openPdf = async key => {
  const f = await idb.get(key);
  if (!f) { alert2('Chưa nạp file này. Vào tab Tài liệu để nạp.'); return; }
  $('#viewer').classList.add('on'); $('#vTitle').textContent = f.name; $('#vPage').textContent = 'Đang mở…';
  const box = $('#pages'); box.innerHTML = '';
  const lib = await loadPdfLib();
  const doc = await lib.getDocument({data: new Uint8Array(f.data.slice(0))}).promise;
  const first = await doc.getPage(1); const vp = first.getViewport({scale: 1});
  const ratio = vp.height / vp.width;
  for (let i = 1; i <= doc.numPages; i++) {
    const d = document.createElement('div'); d.className = 'pg'; d.dataset.p = i; d.style.aspectRatio = (1 / ratio).toFixed(4); box.appendChild(d);
  }
  const pos = store.get('pdfpos', {});
  if (pdfObs) pdfObs.disconnect();
  pdfObs = new IntersectionObserver(es => es.forEach(async e => {
    const d = e.target, p = +d.dataset.p;
    if (e.isIntersecting) {
      $('#vPage').textContent = p + '/' + doc.numPages; pos[key] = p; store.set('pdfpos', pos);
      if (d.dataset.r) return; d.dataset.r = 1;
      const page = await doc.getPage(p); const w = d.clientWidth * (window.devicePixelRatio || 1);
      const v = page.getViewport({scale: w / page.getViewport({scale: 1}).width});
      const c = document.createElement('canvas'); c.width = v.width; c.height = v.height; d.style.aspectRatio = ''; d.appendChild(c);
      await page.render({canvasContext: c.getContext('2d'), viewport: v}).promise;
    }
  }), {root: box, rootMargin: '600px 0px'});
  box.querySelectorAll('.pg').forEach(d => pdfObs.observe(d));
  const last = pos[key]; if (last > 1) box.querySelector(`.pg[data-p="${last}"]`)?.scrollIntoView();
};
$('#vClose').onclick = () => { $('#viewer').classList.remove('on'); $('#pages').innerHTML = ''; if (pdfObs) pdfObs.disconnect(); };

const alert2 = msg => { const n = document.createElement('div'); n.className = 'note'; n.style.cssText = 'position:fixed;left:12px;right:12px;top:calc(12px + env(safe-area-inset-top));z-index:20;background:var(--ink);color:var(--bg)'; n.textContent = msg; document.body.appendChild(n); setTimeout(() => n.remove(), 3200); };

/* ---------- các khối giao diện ---------- */
const view = $('#view');
const head = (meta, title) => `<header class="top"><div class="meta">${meta}</div><h1>${title}</h1></header>`;
const kindTag = it => it.kind === 'review' ? '<span class="tag r">Ôn tập</span>' : it.kind === 'kaiwa' ? '<span class="tag r">Kaiwa</span>' : it.optional ? '<span class="tag">Tuỳ chọn</span>' : '';
const cardTag = it => { if (!D.cards[it.n] || it.date > today()) return ''; const k = unseen(it).length;
  const ns = starsOf(it);
  return (k ? ` <span class="tag">còn ${k} thẻ</span>` : '') + (ns ? ` <span class="tag">★ ${ns}</span>` : '') + (!k && !ns ? ' <span class="tag ok">✓ đã học hết</span>' : ''); };
const itemBlock = it => {
  const files = it.files.map(fileRef);
  const tr = trackNums(it.track);
  const fbtn = files.map(f => f.doc !== undefined ? `<a class="btn pri" href="#doc-${f.doc}">📖 ${esc(f.label)}</a>` : f.sheet
    ? `<a class="btn pri" href="#sheet-${f.sheet}">Làm ${esc(f.label)}</a>`
    : `<button data-pdf="${esc(f.key)}" class="${FILES.has(f.key) ? '' : 'missing'}">📄 ${esc(f.label)}${f.part ? ' · ' + esc(f.part) : ''}</button>`).join('');
  const tbtn = tr.length ? `<button data-tracks="${tr.join(',')}" class="${tr.some(n => FILES.has(trackKey(n))) ? '' : 'missing'}">🎧 ${esc(it.track)}</button>` : '';
  const cs = D.cards[it.n] ? D.cards[it.n].cards : [], ng = cs.filter(c => !isVoc(c)).length, nv = cs.length - ng;
  const cards = (ng ? `<a class="btn" href="#learn-${it.n}">🃏 ${NTRACK ? 'Thẻ của buổi này' : 'Ngữ pháp'} (${ng})</a>` : '') +
    (nv ? `<a class="btn" href="#vocab-${it.n}">${cs.every(c => !isVoc(c) || c.type === 'kaiwa') ? '🗣 Câu hỏi kaiwa' : '🈶 Từ vựng'} (${nv})</a>` : '') +
    (cs.length && unseen(it).length && unseen(it).length < cs.length ? `<a class="btn pri" href="#owe-${it.n}">🆕 Thẻ chưa học (${unseen(it).length})</a>` : '') +
    (starsOf(it) ? `<a class="btn" href="#starred-${it.n}">★ Thẻ đánh dấu (${starsOf(it)})</a>` : '');
  const am = it.am || D.plan.am, pm = it.pm || D.plan.pm, home = it.kind === 'kaiwa';
  return `<div class="slot"><b>${home ? 'Ở nhà' : 'Sáng'} · ${am}</b>${esc(it.morning)}</div>
    <div class="slot"><b>${home ? 'Ở nhà' : 'Tối'} · ${pm}</b>${esc(it.evening)}</div>
    <div class="row">${fbtn}${tbtn}${cards}</div>`;
};
const extrasBlock = () => !EXTRAS.length ? '' : '<h2>Bài riêng</h2>' + EXTRAS.map(x =>
  `<div class="blk"><h3>${esc(x.title)}</h3><div class="row">${x.doc != null ? `<a class="btn pri" href="#doc-${x.doc}">📖 Đọc bài</a>` : ''}` +
  x.decks.filter(n => D.cards[n]).map(n => `<a class="btn" href="#learn-${n}">${UNLOCK.includes(n) ? '✓ ' : ''}🃏 ${esc(D.cards[n].title)} (${D.cards[n].cards.length})</a>`).join('') + '</div></div>').join('');
const progress = () => {
  const core = ITEMS.filter(i => !i.optional), past = core.filter(i => i.date <= today()).length;
  const all = allCards(lessonsF()), learned = all.filter(c => status(c) === 'known').length, total = all.length;
  return `<h2>Tiến độ</h2>
    <p class="meta">Lịch: ${past}/${core.length} buổi bắt buộc đã tới hạn · tick hoàn thành trong Reminders</p>
    <div class="bar"><i style="width:${Math.round(100 * past / core.length)}%"></i></div>
    <p class="meta">Thẻ đã nhớ chắc (ôn đúng ≥ 3 lần): ${learned}/${total}</p>
    <div class="bar"><i style="width:${Math.round(100 * learned / total)}%"></i></div>`;
};

const V = {
  today() {
    const t = today(), cur = ITEMS.find(i => i.date === t), nxt = ITEMS.find(i => i.date > t);
    let h = head(dlabel(t), cur ? 'Hôm nay học gì' : 'Hôm nay nghỉ');
    if (cur) h += `<p class="meta">Tuần ${cur.week}/${WEEKS} ${kindTag(cur)}</p>` + itemBlock(cur);
    else if (t < ITEMS[0].date) h += `<p>Lịch bắt đầu ${dlabel(ITEMS[0].date)}.</p>`;
    else if (!nxt) h += `<p>Bạn đã đi hết lịch ${WEEKS} tuần. Tiếp tục ôn thẻ mỗi ngày để giữ kiến thức.</p>`;
    else h += '<p>Hôm nay không có lịch. Ôn thẻ 5–10 phút là đủ.</p>';
    h += '<h2>Thẻ hôm nay</h2>' + cardsHub() + owedBlock();
    if (nxt) h += `<h2>Buổi tới · ${dlabel(nxt.date)} ${kindTag(nxt)}</h2>` + itemBlock(nxt);
    h += progress();
    if (EXTRAS.length) h += '<h2>Bài riêng</h2><div class="row">' + EXTRAS.map(x => `<a class="btn" href="#doc-${x.doc}">📖 ${esc(x.title)}</a>`).join('') + '</div><p class="meta">Thẻ của bài riêng nằm cuối tab Thẻ.</p>';
    h += `<div class="row"><a class="btn" href="x-apple-reminderkit://">Mở Reminders để tick</a></div>`;
    return h;
  },
  plan() {
    let h = head(`${WEEKS} tuần · ${dlabel(ITEMS[0].date).replace(/^\S+ \S* ?/, '')} → ${dlabel(ITEMS[ITEMS.length - 1].date).replace(/^\S+ \S* ?/, '')}`, 'Lịch học'), w = 0;
    const t = today();
    for (const it of ITEMS) {
      if (it.week !== w) { if (w) h += '</ul>'; w = it.week; h += `<h2>Tuần ${w}</h2><ul class="list">`; }
      const d = dateObj(it.date);
      h += `<li><a href="#day-${it.n}" class="${it.date === t ? 'today' : ''}"><span class="d">${WD[d.getDay()]}<b>${pad(d.getDate())}/${pad(d.getMonth() + 1)}</b></span><span>${esc(it.morning)}${kindTag(it)}${cardTag(it)}</span></a></li>`;
    }
    return h + '</ul>';
  },
  day(n) {
    const it = ITEMS.find(i => i.n === n); if (!it) return V.plan();
    return head(dlabel(it.date) + ' · Tuần ' + it.week, esc(it.morning.replace(/^Ôn tập – |^Ôn\/bù: |^Ôn: /, ''))) + kindTag(it) + cardTag(it) + itemBlock(it) +
      `<div class="row"><a class="btn" href="#plan">‹ Lịch</a></div>`;
  },
  cards() { return head('Học thẻ mới và ôn thẻ cũ là hai việc riêng, chọn việc nào trước cũng được', 'Thẻ') + cardsHub() + unseenBlock() + extrasBlock(); },
  new() { const all = newCards(); return studyView(all.slice(0, BATCH), 'Thẻ mới', `Thẻ chưa học, ${BATCH} thẻ một lượt (còn ${all.length}). Buổi lỡ học được lấy trước. Hôm nay đã học ${newToday()} thẻ mới, gợi ý 20–40 thẻ/ngày.`, '#new'); },
  owe(n) { const it = lessonsF().find(i => i.n === n); if (!it) return V.cards();
    if (!UNLOCK.includes(n)) { UNLOCK.push(n); store.set('unlock', UNLOCK); }
    return studyView(interleave(unseen(it)), 'Thẻ chưa học · ' + esc(D.cards[n].title), 'Các thẻ bạn chưa học của buổi này (vd. từ vựng mới nạp thêm). Học tới đâu lưu tới đó, thoát ra lúc nào cũng được.', '#owe-' + n); },
  review() { return studyView(reviewCards(), 'Ôn lại', 'Chỉ thẻ đã học tới hạn ôn. Thẻ ★ và thẻ hay quên đứng trước. Thuộc thì sang thẻ sau, lịch giãn ra 1, 3, 7, 14, 30 ngày.', '#review'); },
  starred(n) { const list = starCards().filter(c => !n || c.n === n);
    return studyView(list, 'Thẻ đánh dấu ★' + (n && D.cards[n] ? ' · ' + esc(D.cards[n].title) : ''), 'Thẻ ★ ở lại đây cho tới khi bạn bấm ★ để bỏ đánh dấu. Bỏ ★ rồi sang thẻ sau thì thẻ về lịch ôn bình thường.', '#starred' + (n ? '-' + n : '')); },
  learn(n) {
    if (!D.cards[n]) return V.cards();
    if (!UNLOCK.includes(n)) { UNLOCK.push(n); store.set('unlock', UNLOCK); }
    const list = allCards([itemOf(n)]).filter(c => XN.has(n) || !isVoc(c));
    if (XN.has(n)) return studyView(list, esc(D.cards[n].title), 'Học hết bộ này. Sau đó các thẻ vào lịch ôn tự động (tab Thẻ).' + resumeNote(list), '#learn-' + n, firstNew(list)) + extrasBlock();
    return studyView(list, esc(D.cards[n].title), 'Toàn bộ thẻ ngữ pháp của buổi này.' + resumeNote(list), '#learn-' + n, firstNew(list));
  },
  vocab(n) {
    if (!D.cards[n]) return V.cards();
    if (!UNLOCK.includes(n)) { UNLOCK.push(n); store.set('unlock', UNLOCK); }
    const list = allCards([itemOf(n)]).filter(isVoc);
    return studyView(list, (list.every(c => c.type === 'kaiwa') ? '' : 'Từ vựng · ') + esc(D.cards[n].title), 'Nói to từ tiếng Nhật trước khi lật.' + resumeNote(list), '#vocab-' + n, firstNew(list));
  },
  sheet(n) {
    const s = D.sheets[n]; if (!s) return head('', 'Không có phiếu') ;
    let h = head(`Phiếu ${pad(n)} · ${dlabel(s.date)}`, esc(s.title)) + `<p class="meta">Ôn lại: ${esc(s.covers.join('; '))}</p>`;
    let part = '';
    s.sections.forEach((blk, i) => {
      if (blk.part !== part) { part = blk.part; h += `<h2 style="color:var(--red)">Phần ${part} – ${part === 'A' ? 'chuyến xe sáng' : 'chuyến xe tối'}</h2>`; }
      h += `<div class="blk"><h3>${i + 1}. ${esc(blk.title || D.sheetTitles[blk.type])}${blk.review ? ' <span class="tag">ôn bài cũ</span>' : ''}</h3>`;
      if (blk.intro || D.sheetIntros[blk.type]) h += `<p class="why">${esc(blk.intro || D.sheetIntros[blk.type])}</p>`;
      h += '<ol>' + blk.items.map(it => {
        let q = esc(it.q) + (it.hint ? `<br><span class="hint">→ ${esc(it.hint)}</span>` : '');
        const why = `<span class="why">${esc(it.a)}${it.why ? ' – ' + esc(it.why) : ''}</span>`;
        if (it.options) q += `<div class="opts" data-a="${esc(it.a[0])}">` + it.options.map((o, k) => `<button data-o="${'ABCDEFGH'[k]}">${'ABCDEFGH'[k]}. ${esc(o)}</button>`).join('') + `</div><div class="why" hidden>${why}</div>`;
        else q += `<details><summary>Xem đáp án</summary>${why}</details>`;
        return `<li>${q}</li>`;
      }).join('') + '</ol></div>';
    });
    return h + `<p class="meta" id="score"></p><div class="row"><a class="btn" href="#today">‹ Hôm nay</a></div>`;
  },
  doc(n) {
    const d = D.docs[n]; if (!d) return V.today();
    const x = EXTRAS.find(e => e.doc === n);
    return head('Chạm vào ô hoặc dòng có tiếng Nhật để nghe đọc', esc(d.title)) + `<div class="doc">${d.html}</div><div class="row">` +
      (x ? x.decks.filter(k => D.cards[k]).map(k => `<a class="btn pri" href="#learn-${k}">🃏 ${esc(D.cards[k].title)}</a>`).join('') : '') + `<a class="btn" href="#today">‹ Hôm nay</a></div>`;
  },
  files() {
    const need = new Map();
    ITEMS.forEach(it => it.files.map(fileRef).forEach(f => f.key && need.set(f.key, f.label)));
    const tracks = Array.from({length: NTRACK}, (_, i) => i + 1);
    const have = [...need.keys()].filter(k => FILES.has(k)).length + tracks.filter(n => FILES.has(trackKey(n))).length;
    const docList = D.docs.length ? '<h2>Bài đọc có sẵn</h2><ul class="list">' + D.docs.map((d, i) => `<li><a href="#doc-${i}"><span class="d ok">📖</span><span>${esc(d.title)}</span></a></li>`).join('') + '</ul>' : '';
    let h = head('Lưu ngay trong máy, dùng được khi không có mạng', 'Tài liệu') + docList +
      (need.size + NTRACK ? `<p><b>${have}</b> / ${need.size + NTRACK} file cần cho lịch học đã có trong app.</p>` : '') +
      (need.size + NTRACK ? `<div class="note">${D.plan.filesHelp || 'Chép thư mục tài liệu sang điện thoại (AirDrop vào app Tệp, hoặc tải từ Google Drive). Sau đó bấm nút bên dưới, chọn nhiều file cùng lúc. Nên nạp: các PDF trong <b>TÀI LIỆU PDF TỪNG BUỔI</b>, <b>Sách ngữ pháp chính</b>, <b>Tổng quan tiếng Anh</b>, <b>Sách bài tập quyển 1</b> và 27 file <b>Track</b>.'} Nạp lại file đã có thì app ghi đè.</div>
       <div class="row"><label class="btn pri" for="pick">＋ Nạp tài liệu (PDF, mp3)</label><input id="pick" type="file" multiple accept=".pdf,.mp3,.json,application/pdf,audio/mpeg,application/json" hidden></div>
       <p class="meta" id="pickMsg"></p>` : `<div class="note">${D.plan.filesHelp}</div>`) + `
       ${need.size ? '<h2>Tài liệu theo lịch</h2>' : ''}<ul class="list">` +
      [...need].map(([k, l]) => `<li><a href="#" data-pdf="${esc(k)}"><span class="d ${FILES.has(k) ? 'ok' : 'missing'}">${FILES.has(k) ? '✓ có' : '— chưa'}</span><span>${esc(l)}</span></a></li>`).join('') +
      (NTRACK ? `</ul><h2>${NTRACK} file nghe phát âm</h2><ul class="list">` : '') +
      tracks.map(n => `<li><a href="#" data-tracks="${n}"><span class="d ${FILES.has(trackKey(n)) ? 'ok' : 'missing'}">${FILES.has(trackKey(n)) ? '✓ có' : '— chưa'}</span><span>Track ${n}</span></a></li>`).join('') +
      `</ul>` + (NTRACK ? '' : `<h2>Từ vựng của lớp</h2><p class="${VPACK ? 'ok' : 'missing'}">${VPACK ? '✓ Đã nạp ' + vocCount() + ' thẻ từ vựng, Hán tự, cách đếm và câu hỏi kaiwa.' : '— Chưa nạp. Chọn file <b>tu-vung-lop.json</b> cùng lúc với các PDF.'}</p>`) +
      `<h2>Chuyển tiến độ thẻ giữa iPhone và Mac</h2>
       <p class="meta">Tiến độ ôn thẻ lưu riêng trên từng máy. Muốn mang sang máy kia: bấm Sao chép, gửi mã cho chính mình, rồi dán vào ô bên dưới ở máy kia.</p>
       <div class="row"><button id="exp">Sao chép mã tiến độ</button></div>
       <textarea id="impTxt" placeholder="Dán mã tiến độ vào đây"></textarea>
       <div class="row"><button id="imp">Nhập mã</button><button id="wipe">Xoá toàn bộ tài liệu đã nạp</button></div>
       <p class="meta" id="store"></p>`;
    return h;
  }
};

/* ---------- mã tiến độ ngắn: mỗi bộ thẻ 1 đoạn, mỗi thẻ 1 ký tự, ký tự lặp được nén (vd a12 = 12 thẻ hộp 1) ----------
   - chưa học · a–f hộp 0–5 · A–F hộp 0–5 + ★ · S ★ chưa học */
const encProg = () => 'P' + Object.keys(D.cards).sort((a, b) => a - b).map(n => {
  const s = allCards([{n: +n}]).map(c => { const r = SRS[c.id], st = STAR.includes(c.id); return r ? (st ? 'ABCDEF' : 'abcdef')[r.b || 0] : st ? 'S' : '-'; })
    .join('').replace(/-+$/, '').replace(/(.)\1{2,}/g, m => m[0] + m.length);
  return s && n + s; }).filter(Boolean).join('.');
const mergeProg = o => {
  for (const [k, v] of Object.entries(o.srs || {})) if (!SRS[k] || (v.b || 0) > (SRS[k].b || 0)) SRS[k] = v;
  UNLOCK = [...new Set([...UNLOCK, ...(o.unlock || [])])]; STAR = [...new Set([...STAR, ...(o.star || [])])];
  store.set('star', STAR); store.set('srs', SRS); store.set('unlock', UNLOCK);
};
const decProg = code => {
  const srs = {}, star = [], unlock = []; let miss = 0;
  for (const seg of code.slice(1).split('.')) {
    const m = seg.match(/^(\d+)(.*)$/); if (!m) continue;
    if (!D.cards[m[1]]) { miss += (m[2].match(/[a-fA-FS]\d*/g) || []).reduce((a, x) => a + +(x.slice(1) || 1), 0); continue; }
    const cs = allCards([{n: +m[1]}]); let i = 0; unlock.push(+m[1]);
    for (const [, ch, k] of m[2].matchAll(/([a-fA-FS-])(\d*)/g)) for (let r = +(k || 1); r > 0; r--, i++) {
      const c = cs[i]; if (ch === '-') continue; if (!c) { miss++; continue; }
      if (ch === 'S' || ch < 'a') star.push(c.id); if (ch === 'S') continue;
      const b = 'abcdef'.indexOf(ch.toLowerCase()); srs[c.id] = {b, due: addDays(today(), GAP[b])};
    }
  }
  return {srs, star, unlock, miss};
};

/* ---------- màn ôn thẻ ---------- */
let Q = [], QI = 0, FLIP = false, QBACK = '#cards';
const firstNew = list => Math.max(0, list.findIndex(c => !SRS[c.id] || STAR.includes(c.id)));
const resumeNote = list => { const k = list.filter(c => !SRS[c.id]).length, ns = list.filter(c => STAR.includes(c.id)).length, i = firstNew(list);
  return (!k && !ns ? ' Đã học hết bộ này – đang xem lại từ đầu.' : i ? ` Mở tới thẻ ${i + 1} (thẻ chưa học hoặc ★ đầu tiên); bấm ‹ để xem lại thẻ trước.` : '') +
    ` Bộ này: ${k} thẻ chưa học, ${ns} thẻ ★.`; };
const cardsHub = () => { const nn = newCards().length, nr = reviewCards().length;
  return `<div class="blk"><h3>🆕 Thẻ mới · còn ${nn}</h3><p class="meta">Thẻ chưa học, không lẫn thẻ cũ. ${BATCH} thẻ một lượt; hôm nay đã học ${newToday()}.</p>
    <div class="row">${nn ? `<a class="btn pri" href="#new">Học ${Math.min(BATCH, nn)} thẻ mới</a>` : '<span class="meta">Đã học hết thẻ của các buổi đã mở. Muốn học trước: vào Lịch, chọn buổi tới.</span>'}</div></div>
    <div class="blk"><h3>🔁 Ôn lại · ${nr} thẻ tới hạn</h3><p class="meta">Thẻ đã học tới ngày ôn. Bỏ vài hôm cũng không mất gì – thẻ chờ ở đây, ôn dần.</p>
    <div class="row">${nr ? `<a class="btn${nn ? '' : ' pri'}" href="#review">Ôn ${nr} thẻ</a>` : '<span class="meta">Hôm nay không có thẻ cần ôn.</span>'}</div></div>
    <div class="blk"><h3>★ Thẻ đánh dấu · ${starCards().length}</h3><p class="meta">Thẻ bạn đánh ★ để học lại. Học bao nhiêu lần cũng được; thuộc rồi thì bấm ★ để bỏ.</p>
    <div class="row">${starCards().length ? `<a class="btn" href="#starred">Học lại ${starCards().length} thẻ ★</a>` : '<span class="meta">Chưa có thẻ nào. Bấm ☆ trên thẻ để đánh dấu.</span>'}</div></div>`; };
const studyView = (list, title, sub, back, start = 0) => {
  Q = list.slice(); QI = Math.min(start, Q.length); FLIP = false; QBACK = back; GRADED.clear();
  return head(sub, title) + '<div id="study"></div>';
};
const GRADED = new Map();  // id → đã chấm trong lượt này với trạng thái ★ nào
const hint = c => c.type === 'example' ? `Nói to câu ${LANG} rồi chạm để lật` : c.type === 'kaiwa' ? 'Nghe câu hỏi, tự trả lời 2 câu rồi chạm để lật' :
  c.type === 'kana' ? 'Đọc to chữ này rồi chạm để lật' : isVoc(c) ? 'Nói to từ tiếng Nhật rồi chạm để lật' : 'Tự trả lời rồi chạm để lật';
const drawCard = () => {
  const box = $('#study'); if (!box) return;
  if (!Q.length) {
    box.innerHTML = `<div class="card"><div class="f">${QBACK === '#new' ? 'Hết thẻ mới.' : 'Không có thẻ nào tới hạn.'}</div><div class="x">Thẻ của mỗi buổi mở ra vào đúng ngày học. Muốn học trước: vào Lịch, chọn buổi, bấm nút Ngữ pháp / Từ vựng.</div></div><div class="row center"><a class="btn" href="#cards">‹ Thẻ</a></div>`;
    return;
  }
  if (QI >= Q.length) {
    const ns = Q.filter(c => STAR.includes(c.id)).length;
    box.innerHTML = `<div class="deck"><button class="nav" id="prev" aria-label="Thẻ trước">‹</button><div class="card"><div class="f">Xong ${Q.length} thẻ 🎉</div>
      <div class="x">${Q.length - ns} thẻ nhớ${ns ? `, ${ns} thẻ ★ để học lại` : ''}. Thẻ ★ nằm trong mục ★ Thẻ đánh dấu ở tab Thẻ và trong Ôn lại mỗi ngày.</div></div><span></span></div>
      <div class="row center">${QBACK === '#new' && newCards().length ? `<a class="btn pri" href="#new" data-again="1">Học tiếp ${Math.min(BATCH, newCards().length)} thẻ mới</a>` : QBACK.startsWith('#owe') && unseen(itemOf(+QBACK.slice(5))).length ? `<a class="btn pri" href="${QBACK}" data-again="1">Học tiếp ${unseen(itemOf(+QBACK.slice(5))).length} thẻ chưa học</a>` : /^#(new|review|owe)/.test(QBACK) ? '' : `<a class="btn pri" href="${QBACK}" data-again="1">↻ Xem lại từ đầu</a>`}${QBACK !== '#review' && reviewCards().length ? `<a class="btn" href="#review">🔁 Ôn lại (${reviewCards().length})</a>` : ''}${ns ? '<a class="btn" href="#starred">★ Học lại thẻ đánh dấu</a>' : ''}<a class="btn" href="#cards">‹ Thẻ</a></div>`;
    return;
  }
  const c = Q[QI], st = STAR.includes(c.id);
  const sayBtn = (t, l) => t ? `<button class="say" data-say="${esc(t)}">🔊 ${l}</button>` : '';
  const face = !FLIP
    ? `<div class="f">${esc(c.front)}</div>${c.sf ? sayBtn(c.say, 'Nghe câu hỏi') : ''}`
    : `<div class="x">${esc(c.front)}</div><div class="b">${esc(c.back)}</div>${sayBtn(c.say, 'Nghe')}${c.ex ? `<div class="x">Ví dụ: ${esc(c.ex)}</div>` : ''}${c.note ? `<div class="x">${esc(c.note)}</div>` : ''}`;
  box.innerHTML = `<p class="meta center">${QI + 1} / ${Q.length} · ${esc(D.cards[c.n].title)}</p>
    <div class="deck"><button class="nav" id="prev" aria-label="Thẻ trước" ${QI ? '' : 'disabled'}>‹</button>
    <div class="card${FLIP ? ' back' : ''}" id="flipArea" role="button" tabindex="0" aria-label="Chạm để lật thẻ">
      <div class="k"><span>${TYPE[c.type] || 'Thẻ'} · ${STLBL[status(c)]}${FLIP ? ' · mặt sau' : ''}</span><button class="star" data-star="${esc(c.id)}" aria-label="Đánh dấu để học lại">${st ? '★' : '☆'}</button></div>
      ${face}</div>
    <button class="nav" id="next" aria-label="Thẻ sau">›</button></div>
    <p class="meta center">${FLIP ? 'Chạm thẻ để lật lại' : hint(c)} · ${st ? '★ thẻ này sẽ được học lại' : 'nhớ thì sang thẻ sau, chưa nhớ thì bấm ☆'}</p>`;
};
const cardMove = d => {
  if (!$('#study') || !Q.length) return;
  if (d > 0 && QI < Q.length) {
    const c = Q[QI], st = STAR.includes(c.id);
    if (GRADED.get(c.id) !== st) { grade(c, !st); GRADED.set(c.id, st); }
  }
  QI = Math.max(0, Math.min(Q.length, QI + d)); FLIP = false; drawCard();
};
const cardFlip = () => { if (QI < Q.length) { FLIP = !FLIP; drawCard(); } };
let TX = null;
document.addEventListener('touchstart', e => { TX = e.target.closest('#study') ? [e.touches[0].clientX, e.touches[0].clientY] : null; }, {passive: true});
document.addEventListener('touchend', e => {
  if (!TX) return; const dx = e.changedTouches[0].clientX - TX[0], dy = e.changedTouches[0].clientY - TX[1]; TX = null;
  if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(dy)) { e.preventDefault(); cardMove(dx < 0 ? 1 : -1); }
});
document.addEventListener('keydown', e => {
  if (!$('#study') || /INPUT|TEXTAREA/.test(document.activeElement?.tagName)) return;
  if (e.key === 'ArrowRight') cardMove(1); else if (e.key === 'ArrowLeft') cardMove(-1);
  else if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); cardFlip(); }
});

/* ---------- điều hướng ---------- */
/* ---------- đọc tiếng Nhật (giọng có sẵn trong máy) ---------- */
const JP = /[\u3040-\u30ff\u3400-\u9fff]/;
const speak = t => {
  if (!('speechSynthesis' in window)) { alert2('Máy này không hỗ trợ đọc.'); return; }
  speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(t.replace(/[—–]/g, '。')); u.lang = 'ja-JP'; u.rate = store.get('ttsRate', 0.9);
  const v = speechSynthesis.getVoices().find(v => /^ja/i.test(v.lang)); if (v) u.voice = v;
  speechSynthesis.speak(u);
};
const plainText = el => { const c = el.cloneNode(true); c.querySelectorAll('rt').forEach(r => r.remove()); c.querySelectorAll('br,li,tr').forEach(b => b.before('\n')); return c.textContent; };
const jpOf = el => String(plainText(el)).replace(/（[^）]*）|\([^)]*\)/g, '').split(/[—→:：\n]/).map(x => x.replace(/[^\u3000-\u30ff\u3400-\u9fff\uff01-\uff5e ]/g, ' ').replace(/\s+/g, ' ').trim()).filter(x => JP.test(x)).join('。');


// Icon mắt kiểu hoạt hình: mở = đang che (bấm để xem), nhắm = đang hiện (bấm để che lại)
const EYE = '<svg class="ico" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#ffe27a" stroke="#2b2340" stroke-width="1.6"/><g transform="translate(3.8,4.6) scale(.9)">' +
  '<g stroke="#2b2340" stroke-width="2.6" stroke-linecap="round"><path d="M9 8 6 4M15 5.5 14 1.5M21 5.5 22 1.5M27 8 30 4" fill="none"/>' +
  '<path d="M3 18C7 10.5 12.5 7 18 7S29 10.5 33 18C29 25.5 23.5 29 18 29S7 25.5 3 18Z" fill="#fff" stroke-linejoin="round"/></g>' +
  '<circle cx="18.5" cy="18" r="7.6" fill="#4f8ef7" stroke="#2b2340" stroke-width="2"/><circle cx="18.5" cy="18" r="3.8" fill="#2b2340"/>' +
  '<circle cx="21.3" cy="15" r="2.2" fill="#fff"/><circle cx="16" cy="21.2" r="1.1" fill="#fff"/></g></svg>';
const EYE_SHUT = '<svg class="ico" viewBox="0 0 40 40" aria-hidden="true"><circle cx="20" cy="20" r="19" fill="#ffc8d6" stroke="#2b2340" stroke-width="1.6"/><g transform="translate(2,3)">' +
  '<ellipse cx="8" cy="23" rx="3.6" ry="2.2" fill="#ff6f91" opacity=".7"/><ellipse cx="28" cy="23" rx="3.6" ry="2.2" fill="#ff6f91" opacity=".7"/>' +
  '<g fill="none" stroke="#2b2340" stroke-width="2.8" stroke-linecap="round"><path d="M6 14Q18 26 30 14"/><path d="M10.5 18.6 8.4 22.4M15.5 21.2 14.8 25.2M20.5 21.2 21.2 25.2M25.5 18.6 27.6 22.4"/></g></g></svg>';
// Phần luyện tập: mỗi lần mở bài, các ô .cov tự bị che. Nút con mắt mở từng dòng, nút trên bảng mở/che cả cột.
const setupCover = () => document.querySelectorAll('.doc table[data-che]').forEach(t => {
  const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent.trim());
  const rows = [...t.querySelectorAll('tbody tr')];
  const colsHid = [...new Set(rows.flatMap(r => [...r.children].map((td, k) => td.querySelector('.cov') || td.classList.contains('cov') ? k : -1)))].filter(k => k >= 0).sort((a, b) => a - b);
  const romaji = !!t.querySelector('span.cov');
  t.querySelector('thead tr').insertAdjacentHTML('afterbegin', '<th class="eye"></th>');
  rows.forEach(r => r.insertAdjacentHTML('afterbegin', r.querySelector('.cov') ? '<td class="eye"><button class="eyeb" data-row aria-label="Xem dòng này">' + EYE + '</button></td>' : '<td class="eye"></td>'));
  const bar = colsHid.filter(k => heads[k] && !(romaji && t.querySelector(`tbody td:nth-child(${k + 2}) span.cov`)))
    .map(k => `<button class="btn sm" data-col="${k + 2}" data-name="${esc(heads[k])}">${EYE} Hiện cột ${esc(heads[k])}</button>`);
  if (romaji) bar.unshift('<button class="btn sm" data-col="rj" data-name="chữ Latin">' + EYE + ' Hiện chữ Latin</button>');
  t.insertAdjacentHTML('beforebegin', `<div class="covbar">${bar.join('')}<button class="btn sm" data-all="1">${EYE} Hiện hết</button><button class="btn sm" data-all="0">${EYE_SHUT} Che lại hết</button></div>`);
});
const covIn = (t, col) => col === 'rj' ? [...t.querySelectorAll('span.cov')] : [...t.querySelectorAll(`tbody td:nth-child(${col})`)].flatMap(td => td.classList.contains('cov') ? [td] : [...td.querySelectorAll('.cov')]);
const covSync = t => {
  t.querySelectorAll('tbody tr').forEach(r => { const b = r.querySelector('.eyeb'); if (b) { const open = [...r.querySelectorAll('.cov')].every(c => c.classList.contains('open')); b.innerHTML = open ? EYE_SHUT : EYE; b.setAttribute('aria-label', open ? 'Che dòng này' : 'Xem dòng này'); b.classList.toggle('on', open); } });
  t.previousElementSibling.querySelectorAll('[data-col]').forEach(b => { const open = covIn(t, b.dataset.col).every(c => c.classList.contains('open')); b.innerHTML = (open ? EYE_SHUT : EYE) + (b.dataset.col === 'rj' ? (open ? ' Che ' : ' Hiện ') : (open ? ' Che cột ' : ' Hiện cột ')) + esc(b.dataset.name); });
};
document.addEventListener('click', e => {
  const b = e.target.closest('.covbar button, .eyeb'), c = !b && e.target.closest('.doc .cov:not(.open)');
  if (!b && !c) return;
  if (c) { c.classList.add('open'); covSync(c.closest('table')); return; }  // chạm vào ô bị che: mở riêng ô đó
  const t = b.classList.contains('eyeb') ? b.closest('table') : b.parentElement.nextElementSibling;
  const list = b.classList.contains('eyeb') ? [...b.closest('tr').querySelectorAll('.cov')] : b.dataset.all ? [...t.querySelectorAll('.cov')] : covIn(t, b.dataset.col);
  const open = b.dataset.all ? b.dataset.all === '1' : !list.every(x => x.classList.contains('open'));
  list.forEach(x => x.classList.toggle('open', open)); covSync(t);
});

const route = async () => {
  await refreshFiles(); await loadVocab();
  const h = (location.hash || '#today').slice(1), [name, arg] = [h.replace(/-\d+$/, ''), +(h.match(/-(\d+)$/) || [])[1]];
  const fn = V[name] || V.today;
  view.innerHTML = fn(arg);
  document.querySelectorAll('nav.tabs a').forEach(a => a.classList.toggle('on', a.dataset.t === ({day: 'plan', learn: 'cards', vocab: 'cards', starred: 'cards', owe: 'cards', new: 'cards', review: 'cards', sheet: 'today', doc: 'today'}[name] || name)));
  if (['new', 'review', 'owe', 'learn', 'vocab', 'starred'].includes(name)) drawCard();
  if (name === 'doc') setupCover();
  if (name === 'files') navigator.storage?.estimate?.().then(e => { const el = $('#store'); if (el) el.textContent = `Đang dùng ${(e.usage / 1048576).toFixed(0)} MB bộ nhớ của app.`; });
  window.scrollTo(0, 0);
};
window.addEventListener('hashchange', route);

document.addEventListener('click', async e => {
  const b = e.target.closest('button,a'); if (!b) return;
  if (b.dataset.pdf) { e.preventDefault(); openPdf(b.dataset.pdf).catch(err => alert2('Không mở được PDF: ' + err.message)); return; }
  if (b.dataset.tracks) { e.preventDefault(); const n = b.dataset.tracks.split(',').map(Number); playList(n, n[0]); return; }
  if (b.dataset.star) { const id = b.dataset.star; STAR = STAR.includes(id) ? STAR.filter(x => x !== id) : [...STAR, id]; store.set('star', STAR); if ($('#study')) drawCard(); else b.textContent = STAR.includes(id) ? '★' : '☆'; return; }
  if (b.dataset.say) { e.preventDefault(); speak(b.dataset.say); return; }
  if (b.dataset.again) { e.preventDefault(); const h = b.getAttribute('href'); if (location.hash === h) route(); else location.hash = h; return; }
  if (b.id === 'next') { cardMove(1); return; }
  if (b.id === 'prev') { cardMove(-1); return; }
  if (b.dataset.o) {
    const box = b.parentElement, a = box.dataset.a;
    if (box.dataset.done) return;
    box.dataset.done = 1; box.dataset.right = b.dataset.o === a ? 1 : 0;
    b.classList.add(b.dataset.o === a ? 'ok' : 'bad');
    box.querySelector(`[data-o="${a}"]`).classList.add('ok');
    box.nextElementSibling.hidden = false;
    const all = document.querySelectorAll('.opts'), done = document.querySelectorAll('.opts[data-done]');
    const right = document.querySelectorAll('.opts[data-right="1"]').length;
    $('#score').textContent = `Trắc nghiệm: đúng ${right}/${done.length} câu đã làm (tổng ${all.length}).`;
    return;
  }
  if (b.id === 'exp') {
    const code = encProg();
    try { await navigator.clipboard.writeText(code); alert2('Đã sao chép mã tiến độ.'); } catch { $('#impTxt').value = code; alert2('Không sao chép tự động được – mã đã hiện trong ô, hãy tự sao chép.'); }
    return;
  }
  if (b.id === 'imp') {
    try {
      const t = $('#impTxt').value.replace(/\s/g, ''), o = t[0] === 'P' ? decProg(t) : JSON.parse(decodeURIComponent(escape(atob(t))));
      mergeProg(o);
      if (o.miss) { store.set('pend', t); alert2(`Đã nhập ${Object.keys(o.srs).length} thẻ. Còn ${o.miss} thẻ từ vựng của lớp: app sẽ tự khớp ngay khi bạn nạp tu-vung-lop.json.`); }
      else { store.set('pend', ''); alert2(`Đã nhập tiến độ ${Object.keys(o.srs || {}).length} thẻ.`); }
      route();
    } catch { alert2('Mã không hợp lệ.'); }
    return;
  }
  if (b.id === 'wipe') {
    if (b.dataset.sure) { await idb.clear(); VPACK = null; alert2('Đã xoá tài liệu đã nạp.'); route(); }
    else { b.dataset.sure = 1; b.textContent = 'Bấm lần nữa để xoá'; }
  }
});

document.addEventListener('click', e => {
  if (e.target.closest('button,a')) return;
  if (e.target.closest('#flipArea')) { cardFlip(); return; }
  const el = e.target.closest('.doc li, .doc td, .doc p, .doc blockquote'); if (!el) return;
  const t = jpOf(el); if (!t) return;
  document.querySelectorAll('.doc .speaking').forEach(x => x.classList.remove('speaking')); el.classList.add('speaking'); speak(t);
});

document.addEventListener('change', async e => {
  if (e.target.id !== 'pick') return;
  const fs = [...e.target.files], msg = $('#pickMsg'); let ok = 0, skip = 0;
  try { await navigator.storage?.persist?.(); } catch {}
  for (const [i, f] of fs.entries()) {
    msg.textContent = `Đang nạp ${i + 1}/${fs.length}: ${f.name}`;
    const t = f.name.normalize('NFC').match(/^track\s*(\d+)/i);
    const isPdf = /\.pdf$/i.test(f.name), isMp3 = /\.mp3$/i.test(f.name);
    if (/\.json$/i.test(f.name)) {
      try { const txt = await f.text(), o = JSON.parse(txt); if (o.kind !== 'hoc-vocab') throw 0;
        await idb.put({k: '__vocab', name: f.name, size: f.size, type: 'application/json', data: txt}); VPACK = null; ok++; }
      catch { skip++; } continue;
    }
    if (!isPdf && !isMp3) { skip++; continue; }
    try { await idb.put({k: t ? trackKey(+t[1]) : norm(f.name), name: f.name.normalize('NFC'), size: f.size, type: f.type || (isPdf ? 'application/pdf' : 'audio/mpeg'), data: await f.arrayBuffer()}); ok++; }
    catch (err) { msg.textContent = 'Lỗi khi nạp ' + f.name + ': ' + err.message; return; }
  }
  msg.textContent = `Đã nạp ${ok} file${skip ? `, bỏ qua ${skip} file không dùng được` : ''}.`;
  await refreshFiles(); const keep = msg.textContent; await route(); const m2 = $('#pickMsg'); if (m2) m2.textContent = keep;
});

if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
route();
}
