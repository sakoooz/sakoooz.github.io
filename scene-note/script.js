'use strict';
/* 脚本メモ — NOVEL by SCENE のスマホ用（短編・脚本のみ）
   脚本の書式はデスクトップ版に合わせる：
   柱 ＝ 行頭が ■○◆●□◎、または「数字（-数字）＋空白」／区切り ＝ 行全体が【…】（20字以内）
   セリフ ＝ 名前「…」／音 ＝ 行全体が（SE：…）（BGM：…）（字幕：…）／ナレーション ＝ N：… */

const KEY = 'sceneNote.v1';
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const esc = s => s.replace(/[&<>]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

const SIZES = [16, 17, 18.5, 20.5];
const ACCENTS = {
  ai: ['藍', '#2f4f86'], wakakusa: ['若草', '#5f8a2e'], sakura: ['桜', '#c25c7c'],
  kohaku: ['琥珀', '#b9771a'], sumi: ['墨', '#3d3d3d'],
};
const TEMPLATES = {
  free: [],
  sanmaku: [['第一幕', 1], ['第二幕', 2], ['第三幕', 1]],
  kishoten: [['起', 1], ['承', 1], ['転', 1], ['結', 1]],
  jhk: [['序', 1], ['破', 2], ['急', 1]],
};

/* ---------- 保存 ---------- */
const defaults = () => ({ works: [], trash: [], seq: 1, settings: { mode: 'system', accent: 'ai', size: 1 } });
function load() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.works)) {
      const base = defaults();
      return { ...base, ...d, settings: { ...base.settings, ...(d.settings || {}) }, trash: d.trash || [] };
    }
  } catch (e) { /* 読めなければ空から */ }
  return defaults();
}
let db = load();
let saveFailed = false;
function saveNow() {
  try { localStorage.setItem(KEY, JSON.stringify(db)); saveFailed = false; return true; }
  catch (e) { saveFailed = true; toast('保存できませんでした。書き出しで控えを取ってください'); return false; }
}

/* ---------- 画面の状態 ---------- */
let cur = null;          // 編集中の作品
let saveTimer = null;
let renderQ = false;

function toast(msg, ms = 2200) {
  const t = $('#toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast._t); toast._t = setTimeout(() => (t.hidden = true), ms);
}
const countChars = s => s.replace(/\s/g, '').length;
function fmtDate(ts) {
  const d = new Date(ts); const p = n => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}月${d.getDate()}日 ${p(d.getHours())}:${p(d.getMinutes())}`;
}
function nextUntitled() {
  const used = new Set(db.works.map(w => w.title));
  let n = db.seq, t;
  do { t = '無題の作品' + String(n).padStart(3, '0'); n++; } while (used.has(t));
  db.seq = n; return t;
}

/* ---------- 外観 ---------- */
function applySettings() {
  const s = db.settings;
  document.documentElement.dataset.mode = s.mode;
  document.documentElement.style.setProperty('--accent', ACCENTS[s.accent][1]);
  document.documentElement.style.setProperty('--size', SIZES[s.size] + 'px');
  const dark = s.mode === 'dark' || (s.mode === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  $('meta[name=theme-color]').content = dark ? '#282930' : '#f6f2ea';
  $$('#seg-mode button').forEach(b => b.classList.toggle('on', b.dataset.mode === s.mode));
  $$('#seg-size button').forEach(b => b.classList.toggle('on', +b.dataset.size === s.size));
  $('#swatches').innerHTML = Object.entries(ACCENTS).map(([k, [n, c]]) =>
    `<button data-accent="${k}" class="${k === s.accent ? 'on' : ''}"><i style="background:${c}"></i>${n}</button>`).join('');
  if (cur) queueRender();
}
matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', applySettings);

/* ---------- 作品一覧 ---------- */
function renderList() {
  const ws = [...db.works].sort((a, b) => b.updated - a.updated);
  $('#works').innerHTML = ws.length ? ws.map(w => `
    <div class="work">
      <button class="work-main" data-open="${w.id}">
        <b>${esc(w.title || '無題')}</b>
        <small><span class="badge">短編</span>${countChars(w.script).toLocaleString()}字 ・ ${fmtDate(w.updated)}</small>
      </button>
      <button class="work-more" data-more="${w.id}" aria-label="メニュー">⋯</button>
    </div>`).join('')
    : '<div class="empty">まだ作品がありません。<br>右下の「＋ 新規作成」から始めましょう。</div>';
  $('#list-note').textContent = ws.length
    ? 'データはこの iPhone の中にだけ保存されています。こまめに「書き出し」か「バックアップ」で控えを取ってください。' : '';
}
function showList() {
  flush(); cur = null;
  $('#v-edit').hidden = true; $('#v-list').hidden = false; renderList();
}

/* ---------- 新規作成 ---------- */
function buildTemplate(key) {
  const blocks = TEMPLATES[key] || [];
  // 区切りとシーンの間は空行を入れない。ブロック同士のあいだに空行を1つ
  return blocks.map(([name, n]) => `【${name}】\n` + Array(n).fill('■ 新しいシーン').join('\n\n')).join('\n\n') + (blocks.length ? '\n' : '');
}
function createWork() {
  const key = $('input[name=tpl]:checked').value;
  const w = { id: uid(), title: nextUntitled(), script: buildTemplate(key), people: [], created: Date.now(), updated: Date.now() };
  db.works.push(w); saveNow(); closeSheets(); openWork(w.id);
}

/* ---------- 編集画面 ---------- */
const ta = $('#ta'), ov = $('#ov'), scroller = $('#scroller');

function openWork(id) {
  const w = db.works.find(x => x.id === id); if (!w) return;
  cur = w;
  $('#title').value = w.title;
  ta.value = w.script;
  $('#v-list').hidden = true; $('#v-edit').hidden = false;
  scroller.scrollTop = 0;
  renderEditor(); updateSuggest();
}

const RE = {
  sound: /^(?:[（(](?:SE|BGM|字幕|ＳＥ|ＢＧＭ)[：:].*[）)]|【(?:SE|BGM|字幕|ＳＥ|ＢＧＭ)[：:].*】)\s*$/i,
  div: /^【[^】]{1,20}】\s*$/,
  hashira: /^(?:[■○◆●□◎]|\d+(?:-\d+)?[ 　\t])/,
  narr1: /^(?:N|NA|ナレ|ナレーション)[：:]/,
  narr2: /^N(?=[「『])/,
  narr3: /^[^「『（(\s：:]{1,16}[（(]N[）)](?=[「『])/,
  say: /^([^「『（(\s：:]{1,16})([（(][^）)]*[）)])?(?=[「『])/,
};
const names = () => new Set((cur?.people || []).map(p => p.name).filter(Boolean));

function hlLine(l, nm) {
  if (l === '') return '​';
  const e = esc(l);
  if (RE.sound.test(l)) return `<span class="snd">${e}</span>`;
  if (RE.div.test(l)) return `<span class="dv">${e}</span>`;
  if (RE.hashira.test(l)) return `<span class="hs">${e}</span>`;
  let m;
  if ((m = l.match(RE.narr1)) || (m = l.match(RE.narr2)) || (m = l.match(RE.narr3)))
    return `<span class="nl">${esc(m[0])}</span><span class="nb">${esc(l.slice(m[0].length))}</span>`;
  if ((m = l.match(RE.say)))
    return `<span class="${nm.has(m[1]) ? 'nm' : 'un'}">${esc(m[1])}</span>` +
      (m[2] ? `<span class="un">${esc(m[2])}</span>` : '') + esc(l.slice(m[0].length));
  return e;
}
function renderEditor() {
  const nm = names();
  ov.innerHTML = ta.value.split('\n').map(l => `<div>${hlLine(l, nm)}</div>`).join('');
  $('#count').textContent = countChars(ta.value).toLocaleString() + '字';
}
function queueRender() {
  if (renderQ) return; renderQ = true;
  requestAnimationFrame(() => { renderQ = false; renderEditor(); });
}

ta.addEventListener('input', () => {
  if (!cur) return;
  cur.script = ta.value; cur.updated = Date.now();
  queueRender(); touch(); updateSuggest();
});
$('#title').addEventListener('input', e => { if (cur) { cur.title = e.target.value; cur.updated = Date.now(); touch(); } });
$('#title').addEventListener('blur', e => {
  if (cur && !cur.title.trim()) { cur.title = nextUntitled(); e.target.value = cur.title; touch(); }
});
function touch() {
  $('#state').textContent = '保存中…';
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => { if (saveNow()) $('#state').textContent = '保存済み'; }, 500);
}
function flush() {
  if (saveTimer) { clearTimeout(saveTimer); saveTimer = null; saveNow(); if ($('#state')) $('#state').textContent = '保存済み'; }
}
addEventListener('pagehide', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });

/* ---------- 行の情報・補完 ---------- */
function lineInfo() {
  const v = ta.value, pos = ta.selectionStart;
  const ls = pos === 0 ? 0 : v.lastIndexOf('\n', pos - 1) + 1;
  let le = v.indexOf('\n', pos); if (le < 0) le = v.length;
  return { ls, le, pos, before: v.slice(ls, pos), after: v.slice(pos, le) };
}
const kata2hira = s => s.replace(/[ァ-ヶ]/g, c => String.fromCharCode(c.charCodeAt(0) - 0x60));

function updateSuggest() {
  const box = $('#suggest');
  if (!cur) return;
  const ppl = cur.people.filter(p => p.name);
  if (!ppl.length) {
    box.innerHTML = '<button class="chip" data-act="open-people">人物を登録</button><span class="hint">登録すると名前の補完と色分けが効きます</span>';
    return;
  }
  const { before, after } = lineInfo();
  let list = [];
  if (before === '' && after === '') list = ppl;
  else if (!/[「『（(：:■○◆●□◎【\s]/.test(before) && !after.startsWith('「') && before.length <= 12) {
    const q = kata2hira(before.toLowerCase());
    list = ppl.filter(p => kata2hira(p.name.toLowerCase()).startsWith(q) || (p.yomi && kata2hira(p.yomi.toLowerCase()).startsWith(q)));
  }
  box.innerHTML = list.length
    ? list.map(p => `<button class="chip" data-person="${esc(p.name)}">${esc(p.name)}</button>`).join('')
    : '<span class="hint">　</span>';
}
['keyup', 'click', 'focus'].forEach(ev => ta.addEventListener(ev, updateSuggest));
document.addEventListener('selectionchange', () => { if (document.activeElement === ta) updateSuggest(); });

function ins(text, back = 0) {
  ta.focus();
  if (!document.execCommand('insertText', false, text)) {
    ta.setRangeText(text, ta.selectionStart, ta.selectionEnd, 'end'); ta.dispatchEvent(new Event('input'));
  }
  if (back) { const p = ta.selectionStart - back; ta.setSelectionRange(p, p); }
  updateSuggest();
}
function insertPerson(name) {
  const { ls, pos, after } = lineInfo();
  ta.focus(); ta.setSelectionRange(ls, pos);
  if (after.startsWith('「') || after.startsWith('『')) ins(name);
  else ins(name + '「」', 1);
}
$('#kbbar').addEventListener('pointerdown', e => e.preventDefault());
$('#kbbar').addEventListener('mousedown', e => e.preventDefault());
$('#kbbar').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  if (b.dataset.act === 'open-people') return openSheet('s-people');
  if (b.dataset.person) return insertPerson(b.dataset.person);
  if (b.dataset.pair) {
    const [o, c] = b.dataset.pair; ta.focus();
    const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
    return sel ? ins(o + sel + c) : ins(o + c, 1);
  }
  if (b.dataset.ins) {
    if (b.dataset.line) { const { ls } = lineInfo(); ta.focus(); ta.setSelectionRange(ls, ls); }
    ins(b.dataset.ins, +(b.dataset.back || 0));
  }
});

/* キーボードの高さに合わせて、画面全体の高さを詰める（補助バーをキーボードの上に出す） */
function syncVV() {
  const v = window.visualViewport; if (!v) return;
  const app = $('#app');
  app.style.height = v.height + 'px'; app.style.top = v.offsetTop + 'px';
  $('#kbbar').classList.toggle('kb', v.height < innerHeight - 100);
  if (document.activeElement === ta) ensureCaret();
}
if (window.visualViewport) {
  visualViewport.addEventListener('resize', syncVV);
  visualViewport.addEventListener('scroll', syncVV);
}
addEventListener('scroll', () => window.scrollTo(0, 0));
/* キャレットが見える位置にスクロール（おおよその位置を行の高さから求める） */
function ensureCaret() {
  const idx = ta.value.slice(0, ta.selectionStart).split('\n').length - 1;
  const el = ov.children[idx]; if (!el) return;
  const top = $('#paper').offsetTop + el.offsetTop, bottom = top + el.offsetHeight;
  const vh = scroller.clientHeight;
  if (bottom > scroller.scrollTop + vh - 16) scroller.scrollTop = bottom - vh + 40;
  else if (top < scroller.scrollTop) scroller.scrollTop = Math.max(0, top - 20);
}

/* ---------- 目次 ---------- */
function scenes() {
  const lines = ta.value.split('\n'); const out = []; let acc = null;
  lines.forEach((l, i) => {
    const kind = RE.sound.test(l) ? null : RE.div.test(l) ? 'div' : RE.hashira.test(l) ? 'scene' : null;
    if (kind) { acc = { line: i, kind, text: l.trim(), n: 0 }; out.push(acc); }
    else if (acc) acc.n += countChars(l);
  });
  return out;
}
function renderScenes() {
  const s = scenes();
  $('#scene-list').innerHTML = s.length ? s.map(x =>
    `<button class="scene-item ${x.kind === 'div' ? 'dv-i' : ''}" data-line="${x.line}"><span>${esc(x.text.replace(/^[■○◆●□◎]\s*/, ''))}</span>${x.kind === 'scene' ? `<small>${x.n.toLocaleString()}字</small>` : ''}</button>`).join('')
    : '<p class="note">柱がまだありません。行頭に「■ 」や「1-1　」を付けた行を書くと、ここに並びます。</p>';
}
function jumpTo(line) {
  const lines = ta.value.split('\n');
  const off = lines.slice(0, line).reduce((a, l) => a + l.length + 1, 0);
  closeSheets();
  ta.setSelectionRange(off, off);
  const el = ov.children[line];
  if (el) scroller.scrollTop = Math.max(0, $('#paper').offsetTop + el.offsetTop - 24);
  updateSuggest();
}

/* ---------- 人物 ---------- */
function renderPeople() {
  $('#people-list').innerHTML = cur.people.map((p, i) => `
    <div class="person" data-i="${i}">
      <div class="row"><input class="nm-in" data-f="name" placeholder="名前" value="${esc(p.name)}"></div>
      <div class="row"><input data-f="yomi" placeholder="読み（補完用・ひらがな）" value="${esc(p.yomi || '')}"></div>
      <div class="row"><input data-f="memo" placeholder="別名メモ（呼び方など）" value="${esc(p.memo || '')}"></div>
      <button class="del" data-del="${i}">削除</button>
    </div>`).join('') || '<p class="note">まだ人物がいません。</p>';
}
function personEdited(e) {
  const row = e.target.closest('.person'); if (!row || !e.target.dataset.f) return;
  cur.people[+row.dataset.i][e.target.dataset.f] = e.target.value;
  cur.updated = Date.now(); touch(); queueRender();
}
$('#people-list').addEventListener('input', personEdited);
$('#people-list').addEventListener('click', e => {
  const d = e.target.closest('[data-del]'); if (!d) return;
  cur.people.splice(+d.dataset.del, 1); touch(); renderPeople(); queueRender();
});
function scanUnregistered() {
  const reg = names(); const found = new Map();
  ta.value.split('\n').forEach(l => {
    if (RE.narr1.test(l) || RE.narr2.test(l) || RE.narr3.test(l) || RE.sound.test(l)) return;
    const m = l.match(RE.say);
    if (m && !reg.has(m[1])) found.set(m[1], (found.get(m[1]) || 0) + 1);
  });
  const box = $('#pick-box');
  if (!found.size) { box.innerHTML = ''; return toast('未登録の名前はありません'); }
  box.innerHTML = `<div class="pick"><p class="label">脚本にあって、まだ登録していない名前（登録する人にチェック）</p>` +
    [...found].map(([n, c]) => `<label><input type="checkbox" value="${esc(n)}"><span>${esc(n)}　<small style="color:var(--sub)">${c}回</small></span></label>`).join('') +
    `<button class="primary" data-act="pick-add">選んだ人物を登録</button><button class="secondary" data-act="pick-cancel">やめる</button></div>`;
}

/* ---------- 書き出し・読み込み ---------- */
const safeName = s => (s || '無題').replace(/[\\/:*?"<>|]/g, '').trim() || '無題';
function bundle(ws) {
  return { format: 'scene-note', version: 1, exportedAt: new Date().toISOString(),
    works: ws.map(w => ({ title: w.title, script: w.script, people: w.people.map(({ name, yomi, memo }) => ({ name, yomi: yomi || '', memo: memo || '' })) })) };
}
function makeFile(w, fmt) {
  if (fmt === 'json') return new File([JSON.stringify(bundle([w]), null, 2)], safeName(w.title) + '.json', { type: 'application/json' });
  return new File([w.script], safeName(w.title) + '.md', { type: 'text/markdown' });
}
async function share(file) {
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) await navigator.share({ files: [file], title: file.name });
    else { download(file); toast('共有に未対応のため、ダウンロードしました'); }
  } catch (e) { if (e.name !== 'AbortError') toast('共有できませんでした：' + e.message); }
}
function download(file) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = file.name;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
let exportTarget = null;
function openExport(w) {
  exportTarget = w; $('#export-name').textContent = `「${w.title}」（${countChars(w.script).toLocaleString()}字）`;
  openSheet('s-export');
}
const fmt = () => $('input[name=fmt]:checked').value;

async function importFiles(files) {
  let added = 0;
  for (const f of files) {
    try {
      const text = await f.text();
      if (/\.json$/i.test(f.name)) {
        const o = JSON.parse(text);
        (o.works || []).forEach(w => {
          db.works.push({ id: uid(), title: w.title || nextUntitled(), script: w.script || '', created: Date.now(), updated: Date.now(),
            people: (w.people || []).map(p => ({ name: p.name || '', yomi: p.yomi || '', memo: p.memo || '' })) }); added++;
        });
      } else {
        db.works.push({ id: uid(), title: f.name.replace(/\.[^.]+$/, '') || nextUntitled(), script: text, people: [], created: Date.now(), updated: Date.now() }); added++;
      }
    } catch (e) { toast(`${f.name} を読み込めませんでした`); }
  }
  if (added) { saveNow(); toast(`${added}件を読み込みました`); if (!$('#v-list').hidden) renderList(); closeSheets(); }
}

/* ---------- シート ---------- */
function openSheet(id) {
  $$('.sheet').forEach(s => (s.hidden = true));
  $('#backdrop').hidden = false; $('#' + id).hidden = false;
  if (id === 's-scenes') renderScenes();
  if (id === 's-people') { $('#pick-box').innerHTML = ''; renderPeople(); }
  if (id === 's-settings') { renderSettingsExtra(); }
}
function closeSheets() {
  $$('.sheet').forEach(s => (s.hidden = true)); $('#backdrop').hidden = true;
  if (cur) { renderEditor(); updateSuggest(); }
}
$('#backdrop').addEventListener('click', closeSheets);

function renderSettingsExtra() {
  applySettings();
  $('#backup-note').textContent = db.lastBackup ? `前回のバックアップ：${fmtDate(db.lastBackup)}` : 'まだバックアップしていません。';
  $('#trash-box').innerHTML = db.trash.length
    ? `<p class="label">最近削除した作品</p>` + db.trash.map((w, i) =>
      `<div class="work"><div class="work-main"><b>${esc(w.title)}</b><small>${countChars(w.script).toLocaleString()}字</small></div><button class="work-more" style="width:auto;padding:0 14px;color:var(--accent-eff);font-size:.9rem" data-restore="${i}">戻す</button></div>`).join('')
    : '';
  const ps = $('#storage-note');
  ps.textContent = 'データはこの端末のブラウザ内に保存されます。ホーム画面に追加して使うと消えにくくなります。';
  navigator.storage?.persisted?.().then(p => { if (p) ps.textContent = 'この端末への保存は、ブラウザに「消さない」よう依頼済みです。それでも、こまめなバックアップを。'; });
}

/* ---------- イベント ---------- */
document.addEventListener('click', async e => {
  const t = e.target.closest('[data-act],[data-open],[data-more],[data-line],[data-mode],[data-size],[data-accent],[data-restore]');
  if (!t) return;
  const d = t.dataset;
  if (d.open) return openWork(d.open);
  if (d.more) { const w = db.works.find(x => x.id === d.more); exportTarget = w; $('#workmenu-name').textContent = w.title; return openSheet('s-workmenu'); }
  if (d.line !== undefined && t.classList.contains('scene-item')) return jumpTo(+d.line);
  if (d.mode) { db.settings.mode = d.mode; saveNow(); return applySettings(); }
  if (d.size) { db.settings.size = +d.size; saveNow(); return applySettings(); }
  if (d.accent) { db.settings.accent = d.accent; saveNow(); return applySettings(); }
  if (d.restore !== undefined) { const [w] = db.trash.splice(+d.restore, 1); w.updated = Date.now(); db.works.push(w); saveNow(); renderSettingsExtra(); renderList(); return toast('戻しました'); }
  switch (d.act) {
    case 'new-work': return openSheet('s-new');
    case 'create-work': return createWork();
    case 'close': return closeSheets();
    case 'back': return showList();
    case 'open-scenes': return openSheet('s-scenes');
    case 'open-people': return openSheet('s-people');
    case 'open-editmenu': return openSheet('s-editmenu');
    case 'open-settings': return openSheet('s-settings');
    case 'open-export': return openExport(cur);
    case 'wm-export': return openExport(exportTarget);
    case 'wm-delete':
      if (confirm(`「${exportTarget.title}」を削除しますか？\n（設定の「最近削除した作品」から戻せます）`)) {
        db.works = db.works.filter(w => w !== exportTarget); db.trash.unshift(exportTarget); db.trash = db.trash.slice(0, 10);
        saveNow(); closeSheets(); renderList();
      } return;
    case 'do-share': return share(makeFile(exportTarget, fmt()));
    case 'do-download': return download(makeFile(exportTarget, fmt()));
    case 'do-copy':
      try { await navigator.clipboard.writeText(exportTarget.script); toast('脚本をコピーしました'); } catch (err) { toast('コピーできませんでした'); }
      return;
    case 'open-import': return $('#file-in').click();
    case 'backup-all': {
      const f = new File([JSON.stringify(bundle(db.works), null, 2)], `脚本メモ_バックアップ_${new Date().toISOString().slice(0, 10)}.json`, { type: 'application/json' });
      db.lastBackup = Date.now(); saveNow(); renderSettingsExtra(); return share(f);
    }
    case 'reset-seq': db.seq = 1; saveNow(); return toast('番号を001に戻しました（同じ名前の作品は飛ばします）');
    case 'add-person': cur.people.push({ name: '', yomi: '', memo: '' }); renderPeople(); { const ins = $$('#people-list .nm-in'); ins[ins.length - 1]?.focus(); } return;
    case 'scan-people': return scanUnregistered();
    case 'pick-cancel': return ($('#pick-box').innerHTML = '');
    case 'pick-add': {
      $$('#pick-box input:checked').forEach(c => cur.people.push({ name: c.value, yomi: '', memo: '' }));
      $('#pick-box').innerHTML = ''; touch(); renderPeople(); queueRender(); return;
    }
  }
});
$('#file-in').addEventListener('change', e => { importFiles([...e.target.files]); e.target.value = ''; });

/* ---------- 起動 ---------- */
applySettings();
renderList();
syncVV();
navigator.storage?.persist?.();
if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
