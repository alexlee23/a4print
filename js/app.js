// 화면 동작: 검색 결과 → 선택(순서) → 배치 옵션 → 미리보기 → PDF/ZIP/인쇄
import { buildPages, placeImage, qualityOf, badgeCenter, A4 } from './layout.js?v=12';
import { searchImages, getProxyBase, setProxyBase } from './search.js?v=12';
import { collectFromUrl } from './crawl.js?v=12';
import { exportPDF, exportZIP, printPages, badgeSizeFor, downloadOriginals, renderPage, download, loadForCanvas } from './render.js?v=12';
import { STYLES, screenSize, wallpaperCanvas, simulate, psScript, buildBat, arrangeCanvas } from './wallpaper.js?v=12';

const $ = s => document.querySelector(s);
const PREV = 2.4; // 미리보기 1mm = 2.4px (css --mm 과 같게)

const state = { results: [], selected: [], q: '', source: 'openverse', page: 1, busy: false };

// ---------- 옵션 ----------
const OPT_IDS = ['min-short', 'shape', 'per-page', 'margin', 'gap', 'fit', 'badge-pos', 'badge-size', 'badge-start', 'print-badges', 'no-upscale', 'cut-lines', 'pdf-quality', 'source', 'only-large', 'sort-hires'];
function loadOpts() {
  try {
    const saved = JSON.parse(localStorage.getItem('a4print.opts2') || '{}');
    for (const id of OPT_IDS) { const el = document.getElementById(id); if (!(id in saved)) continue; el.type === 'checkbox' ? (el.checked = saved[id]) : (el.value = saved[id]); }
  } catch (e) { /* 무시 */ }
}
function saveOpts() {
  const o = {}; for (const id of OPT_IDS) { const el = document.getElementById(id); o[id] = el.type === 'checkbox' ? el.checked : el.value; }
  localStorage.setItem('a4print.opts2', JSON.stringify(o));
}
function opts() {
  return {
    perPage: $('#per-page').value, margin: +$('#margin').value, gap: +$('#gap').value, fit: $('#fit').value,
    badgePos: $('#badge-pos').value, badgeSize: +$('#badge-size').value, badgeStart: parseInt($('#badge-start').value, 10) || 0,
    printBadges: $('#print-badges').checked, noUpscale: $('#no-upscale').checked, cutLines: $('#cut-lines').checked, pdfQuality: $('#pdf-quality').value,
  };
}

// ---------- 검색 ----------
function sortResults(list) {
  if (!$('#sort-hires').checked) return list;
  return [...list].sort((a, b) => (b.width * b.height) - (a.width * a.height));
}

async function runSearch(more) {
  if (state.busy) return;
  const q = $('#query').value.trim(); if (!q) return;
  if (!more) { state.q = q; state.source = $('#source').value; state.page = 1; state.results = []; }
  else state.page += 1;
  state.busy = true; setStatus('#search-status', '검색 중…');
  try {
    const r = await searchImages(state.source, state.q, state.page, $('#only-large').checked);
    const seen = new Set(state.results.map(x => x.id));
    state.results = sortResults(state.results.concat(r.items.filter(x => !seen.has(x.id))));
    $('#more').hidden = !r.hasMore;
    setStatus('#search-status', (state.results.length ? `${state.results.length}개 결과 · 클릭하면 순서대로 선택됩니다` : '결과가 없습니다. 다른 키워드(영어 포함)로 찾거나 아래 "사이트 주소에서 이미지 모으기"를 써 보세요.') + (r.note ? '\n' + r.note : ''));
  } catch (e) {
    setStatus('#search-status', e.message || '검색 중 오류가 났습니다.', true);
  } finally { state.busy = false; renderResults(); }
}

// ---------- 사이트 주소에서 모으기 ----------
async function runCollect() {
  if (state.busy) return;
  state.busy = true;
  const btn = document.querySelector('#url-form button'); btn.disabled = true;
  setStatus('#search-status', '페이지를 읽는 중…');
  try {
    const f = { minShort: +$('#min-short').value, shape: $('#shape').value, maxRatio: 2 };
    const r = await collectFromUrl($('#page-url').value, f, p => {
      if (p.stage === 'probe') setStatus('#search-status', `이미지 크기 재는 중… ${p.done} / ${p.total}`);
    });
    state.results = sortResults(r.items); state.q = ''; $('#more').hidden = true;
    setStatus('#search-status', r.items.length
      ? `이미지 후보 ${r.candidates}개 중 조건에 맞는 이미지 ${r.items.length}개 · 클릭하면 순서대로 선택됩니다\n⚠ 이 사이트 이미지의 저작권을 꼭 확인하세요.`
      : `이미지 후보 ${r.candidates}개를 찾았지만 조건(짧은 변 ${f.minShort}px 이상, 가로세로 2:1 이내)에 맞는 게 없어요. 최소 크기를 '제한 없음'으로 낮추거나 모양을 바꿔 보세요.`);
  } catch (e) {
    setStatus('#search-status', e.message || '이미지를 모으지 못했습니다.', true);
  } finally { state.busy = false; btn.disabled = false; renderResults(); }
}

function cellForQuality() {
  return buildPages(Math.max(state.selected.length, 1), opts())[0].cells[0];
}

function renderResults() {
  const box = $('#results'); box.innerHTML = '';
  $('#bulk-bar').hidden = !state.results.length && !state.selected.length;
  const inSel = state.results.filter(r => state.selected.some(s => s.id === r.id)).length;
  $('#bulk-info').textContent = `결과 ${state.results.length}개 중 ${inSel}개 선택 · 전체 고른 사진 ${state.selected.length}장`;
  const cell = cellForQuality(), o = opts();
  for (const it of state.results) {
    const idx = state.selected.findIndex(s => s.id === it.id);
    const card = document.createElement('div');
    card.className = 'card' + (idx >= 0 ? ' picked' : '');
    card.title = [it.title, it.creator && `만든 이: ${it.creator}`, it.license && `라이선스: ${it.license}`].filter(Boolean).join('\n');
    const q = qualityOf(placeImage(cell, it.width, it.height, o.fit, false).dpi);
    card.innerHTML = `${idx >= 0 ? `<span class="num">${idx + o.badgeStart}</span>` : ''}
      <img loading="lazy" referrerpolicy="no-referrer" alt="">
      <div class="meta"><span class="res ${q}">${it.width ? `${it.width}×${it.height}` : '크기 미상'}</span><span class="lic">${esc(it.license)}</span></div>`;
    card.querySelector('img').src = it.thumb;
    card.onclick = () => toggleSelect(it);
    box.appendChild(card);
  }
}

function toggleSelect(it) {
  const i = state.selected.findIndex(s => s.id === it.id);
  i >= 0 ? state.selected.splice(i, 1) : state.selected.push(it);
  refresh();
}

function selectAllResults() {
  const ids = new Set(state.selected.map(s => s.id));
  state.results.forEach(r => { if (!ids.has(r.id)) state.selected.push(r); });
  refresh();
}
function deselectResults() {
  const ids = new Set(state.results.map(r => r.id));
  state.selected = state.selected.filter(s => !ids.has(s.id));
  refresh();
}
async function runOriginals() {
  if (!state.selected.length) { setStatus('#search-status', '먼저 사진을 골라 주세요.', true); return; }
  const btn = $('#dl-originals'); btn.disabled = true;
  setStatus('#search-status', `고른 사진 ${state.selected.length}장의 원본을 받는 중…`);
  try {
    const start = opts().badgeStart;
    const failed = await downloadOriginals(state.selected, start, f => setStatus('#search-status', `고른 사진 원본 받는 중… ${Math.round(f * 100)}%`));
    setStatus('#search-status', '원본 ZIP 다운로드를 시작했습니다. 파일 이름 앞 숫자가 고른 순서예요.' + (failed.length ? `\n⚠ ${failed.join(', ')}번은 사이트가 막아 받지 못했습니다.` : ''), failed.length > 0);
  } catch (e) { setStatus('#search-status', e.message || '원본을 받지 못했습니다.', true); }
  finally { btn.disabled = false; }
}

// ---------- 바탕화면으로 쓰기 ----------
let wpCache = null; // { key, canvas }
async function wallpaperImage() {
  if (!state.selected.length) throw new Error('먼저 이미지를 골라 주세요.');
  const o = { ...opts(), printBadges: $('#wp-badges').checked };
  const pages = buildPages(state.selected.length, o);
  const pi = Math.min(+$('#wp-page').value || 0, pages.length - 1);
  const scr = screenSize(), style = $('#wp-style').value;
  const key = JSON.stringify([o, pi, state.selected.map(x => x.id), scr, style]);
  if (wpCache && wpCache.key === key) return wpCache;
  if (style === 'arrange') {
    const imgs = [], failed = [];
    for (let i = 0; i < state.selected.length; i++) {
      try { imgs.push(await loadForCanvas(state.selected[i])); } catch (e) { imgs.push(null); failed.push(i + o.badgeStart); }
    }
    wpCache = { key, canvas: arrangeCanvas(imgs, scr, { badges: o.printBadges, start: o.badgeStart }), scr, style, failed, pi: -1 };
    return wpCache;
  }
  const page = document.createElement('canvas');
  const failed = await renderPage(page, pages[pi], state.selected, o);
  wpCache = { key, canvas: wallpaperCanvas(page, style, scr), scr, style, failed, pi };
  return wpCache;
}
async function runWallpaper(kind) {
  const btns = [$('#wp-preview'), $('#wp-download')]; btns.forEach(b => (b.disabled = true));
  setStatus('#wp-status', '바탕화면용 그림을 만드는 중…');
  try {
    const w = await wallpaperImage();
    const sim = $('#wp-sim'); sim.hidden = false; simulate(sim, w.canvas, w.scr, w.style);
    const name = `wallpaper-${Date.now()}.jpg`;
    const ps = psScript(name, w.style);
    $('#wp-script').textContent = buildBat(ps, '(그림 데이터 생략)', w.style).replace(/\r\n/g, '\n');
    let msg = `내 화면 ${w.scr.w}×${w.scr.h} 기준, ${STYLES[w.style].label}로 보이는 모습입니다.` + (w.pi < 0 ? ` (고른 작품 ${state.selected.length}장)` : '');
    if (kind === 'download') {
      const data = w.canvas.toDataURL('image/jpeg', 0.92).split(',')[1];
      download(new Blob([buildBat(ps, data, w.style)], { type: 'application/octet-stream' }), (w.pi < 0 ? 'a4print-wallpaper-arranged.bat' : `a4print-wallpaper-p${w.pi + 1}.bat`));
      msg = `적용 파일을 받았습니다(${Math.round(data.length / 1024 / 1024 * 0.75 * 10) / 10}MB 그림 포함). 다운로드 폴더에서 더블클릭하면 바탕화면이 바뀝니다.`;
    }
    if (w.failed.length) msg += `\n⚠ ${w.failed.join(', ')}번 이미지는 불러오지 못해 빈칸입니다.`;
    setStatus('#wp-status', msg, w.failed.length > 0);
  } catch (e) { setStatus('#wp-status', e.message || '바탕화면 그림을 만들지 못했습니다.', true); }
  finally { btns.forEach(b => (b.disabled = false)); }
}

// ---------- 내 PC 파일 ----------
function addFiles(files) {
  const list = [...files].filter(f => f.type.startsWith('image/'));
  list.forEach(f => {
    const url = URL.createObjectURL(f);
    const it = { id: 'local:' + Math.random().toString(36).slice(2), local: true, full: url, thumb: url, title: f.name, width: 0, height: 0, license: '내 파일' };
    state.selected.push(it);
    const im = new Image(); im.onload = () => { it.width = im.naturalWidth; it.height = im.naturalHeight; refresh(); }; im.src = url;
  });
  if (list.length) refresh();
}

// ---------- 선택 목록 ----------
let dragFrom = -1;
function renderSelected() {
  const ol = $('#selected'); ol.innerHTML = '';
  const o = opts(); const pages = buildPages(state.selected.length, o);
  const dpiByIndex = {};
  pages.forEach(p => p.cells.forEach(c => { const it = state.selected[c.index]; dpiByIndex[c.index] = placeImage(c, it.width, it.height, o.fit, o.noUpscale).dpi; }));
  state.selected.forEach((it, i) => {
    const li = document.createElement('li'); li.draggable = true;
    const q = qualityOf(dpiByIndex[i]);
    li.innerHTML = `<span class="n">${i + o.badgeStart}</span>${q === 'low' ? '<span class="warn" title="300DPI에 많이 못 미칩니다. 인쇄하면 흐릴 수 있어요.">저화질</span>' : ''}
      <img alt=""><div class="ctl"><button type="button" data-a="l" title="앞으로">◀</button><button type="button" data-a="x" title="빼기">✕</button><button type="button" data-a="r" title="뒤로">▶</button></div>`;
    li.querySelector('img').src = it.thumb; li.querySelector('img').referrerPolicy = 'no-referrer';
    li.querySelector('.ctl').onclick = e => {
      const a = e.target.dataset.a; if (!a) return;
      if (a === 'x') state.selected.splice(i, 1);
      if (a === 'l' && i > 0) [state.selected[i - 1], state.selected[i]] = [state.selected[i], state.selected[i - 1]];
      if (a === 'r' && i < state.selected.length - 1) [state.selected[i + 1], state.selected[i]] = [state.selected[i], state.selected[i + 1]];
      refresh();
    };
    li.ondragstart = () => { dragFrom = i; li.classList.add('dragging'); };
    li.ondragend = () => li.classList.remove('dragging');
    li.ondragover = e => { e.preventDefault(); li.classList.add('drop-target'); };
    li.ondragleave = () => li.classList.remove('drop-target');
    li.ondrop = e => {
      e.preventDefault(); li.classList.remove('drop-target');
      if (dragFrom < 0 || dragFrom === i) return;
      const [m] = state.selected.splice(dragFrom, 1); state.selected.splice(i, 0, m); dragFrom = -1; refresh();
    };
    ol.appendChild(li);
  });
  $('#sel-count').textContent = `${state.selected.length}장`;
}

// ---------- 미리보기 (mm 좌표 그대로) ----------
function renderPreview() {
  const box = $('#pages'); box.innerHTML = '';
  const o = opts(); const pages = buildPages(state.selected.length, o);
  $('#page-count').textContent = `${pages.length}쪽`;
  const wp = $('#wp-page'), cur = wp.value;
  wp.innerHTML = (pages.length ? pages : [0]).map((_, i) => `<option value="${i}">${i + 1}쪽</option>`).join('');
  wp.value = cur < Math.max(pages.length, 1) ? cur : '0';
  if (!pages.length) { box.innerHTML = '<div class="empty">이미지를 고르면 A4 배치가 여기에 보입니다.</div>'; return; }
  const px = v => `${(v * PREV).toFixed(2)}px`;
  pages.forEach((p, pi) => {
    const page = document.createElement('div'); page.className = 'page';
    page.innerHTML = `<span class="label">${pi + 1} / ${pages.length}</span>`;
    p.cells.forEach(c => {
      const it = state.selected[c.index];
      const cell = document.createElement('div'); cell.className = 'cell' + (o.cutLines ? ' cut' : '');
      Object.assign(cell.style, { left: px(c.x), top: px(c.y), width: px(c.w), height: px(c.h) });
      const im = document.createElement('img'); im.src = it.thumb; im.referrerPolicy = 'no-referrer'; im.alt = '';
      const pl = placeImage(c, it.width, it.height, o.fit, o.noUpscale);
      if (it.width) Object.assign(im.style, { left: px(pl.x - c.x), top: px(pl.y - c.y), width: px(pl.w), height: px(pl.h) });
      else Object.assign(im.style, { inset: 0, width: '100%', height: '100%', objectFit: o.fit });
      cell.appendChild(im);
      if (o.badgePos !== 'none') {
        const s = badgeSizeFor(c, o.badgeSize), bc = badgeCenter(c, o.badgePos, s);
        const b = document.createElement('div'); b.className = 'badge'; b.textContent = c.index + o.badgeStart;
        const t = String(c.index + o.badgeStart).length;
        Object.assign(b.style, { left: px(bc.x - c.x - s / 2), top: px(bc.y - c.y - s / 2), width: px(s), height: px(s), fontSize: px(s * (t > 2 ? 0.4 : 0.52)) });
        cell.appendChild(b);
      }
      const q = qualityOf(pl.dpi);
      if (q !== 'unk') {
        const tag = document.createElement('span'); tag.className = 'q';
        tag.style.background = `var(--${q})`; tag.textContent = `${pl.dpi}dpi`;
        tag.title = q === 'ok' ? '300DPI 이상: 선명하게 인쇄됩니다' : q === 'mid' ? '300DPI보다 조금 낮아요' : '해상도 부족: 인쇄하면 흐릴 수 있어요';
        cell.appendChild(tag);
      }
      page.appendChild(cell);
    });
    box.appendChild(page);
  });
  const margin = o.margin;
  $('#margin-note').hidden = margin >= 5;
}

function refresh() { saveOpts(); renderSelected(); renderPreview(); renderResults(); }

// ---------- 출력 ----------
async function runOutput(kind) {
  if (!state.selected.length) { setStatus('#out-status', '먼저 이미지를 골라 주세요.', true); return; }
  const btns = ['#btn-pdf', '#btn-zip', '#btn-print'].map(s => $(s));
  btns.forEach(b => (b.disabled = true));
  const bar = $('#progress'); bar.hidden = false; bar.value = 0;
  const o = opts(); const pages = buildPages(state.selected.length, o);
  setStatus('#out-status', `300DPI(2480×3508px)로 ${pages.length}쪽을 만드는 중… 원본 이미지를 받느라 조금 걸릴 수 있어요.`);
  try {
    const fn = kind === 'pdf' ? exportPDF : kind === 'zip' ? exportZIP : printPages;
    const failed = await fn(pages, state.selected, o, f => (bar.value = Math.round(f * 100)));
    const lowCount = pages.flatMap(p => p.cells).filter(c => { const it = state.selected[c.index]; return qualityOf(placeImage(c, it.width, it.height, o.fit, o.noUpscale).dpi) === 'low'; }).length;
    let msg = o.printBadges ? '' : '번호 없이 만들었습니다(번호는 화면에서만 보임). ';
    msg += kind === 'print' ? '인쇄 창을 열었습니다. 배율 100%(실제 크기), "용지에 맞춤" 끄기를 확인하세요.' : '다운로드를 시작했습니다.';
    if (lowCount) msg += `\n⚠ 해상도가 낮은 이미지 ${lowCount}장은 흐리게 나올 수 있어요.`;
    if (failed.length) msg += `\n⚠ ${[...new Set(failed)].map(n => n - 1 + o.badgeStart).join(', ')}번 이미지는 원본을 불러오지 못해 빈칸으로 넣었습니다(사이트 차단). 다른 이미지로 바꾸거나 내 PC에 저장 후 올려 주세요.`;
    setStatus('#out-status', msg, failed.length > 0);
  } catch (e) {
    console.error(e);
    setStatus('#out-status', '만드는 중 오류가 났습니다: ' + (e.message || e), true);
  } finally { btns.forEach(b => (b.disabled = false)); bar.hidden = true; }
}

// ---------- 공통 ----------
function setStatus(sel, msg, err) { const el = $(sel); el.textContent = msg; el.classList.toggle('err', !!err); }
function esc(s) { return String(s || '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]); }

function init() {
  loadOpts();
  $('#search-form').onsubmit = e => { e.preventDefault(); runSearch(false); };
  $('#more').onclick = () => runSearch(true);
  $('#wp-preview').onclick = () => runWallpaper('preview');
  $('#wp-download').onclick = () => runWallpaper('download');
  $('#sel-all').onclick = selectAllResults;
  $('#sel-none').onclick = deselectResults;
  $('#dl-originals').onclick = runOriginals;
  $('#url-form').onsubmit = e => { e.preventDefault(); runCollect(); };
  $('#min-short').onchange = saveOpts; $('#shape').onchange = saveOpts;
  $('#sort-hires').onchange = () => { state.results = sortResults(state.results); refresh(); };
  $('#proxy-setup').onclick = () => {
    const v = prompt('내 프록시(Cloudflare Worker 등) 주소를 넣어 주세요.\n예: https://a4print-proxy.내계정.workers.dev\n비우면 삭제됩니다.', getProxyBase());
    if (v !== null) { setProxyBase(v); setStatus('#search-status', v ? '프록시 주소를 저장했습니다.' : '프록시 주소를 지웠습니다.'); }
  };
  for (const id of ['per-page', 'margin', 'gap', 'fit', 'badge-pos', 'badge-size', 'badge-start', 'print-badges', 'no-upscale', 'cut-lines', 'pdf-quality', 'source', 'only-large'])
    document.getElementById(id).addEventListener('change', refresh);
  $('#clear-sel').onclick = () => { state.selected = []; refresh(); };
  $('#btn-pdf').onclick = () => runOutput('pdf');
  $('#btn-zip').onclick = () => runOutput('zip');
  $('#btn-print').onclick = () => runOutput('print');
  const dz = $('#dropzone'), fi = $('#file-input');
  $('#pick-files').onclick = () => fi.click();
  fi.onchange = () => { addFiles(fi.files); fi.value = ''; };
  dz.ondragover = e => { e.preventDefault(); dz.classList.add('over'); };
  dz.ondragleave = () => dz.classList.remove('over');
  dz.ondrop = e => { e.preventDefault(); dz.classList.remove('over'); addFiles(e.dataTransfer.files); };
  window.addEventListener('afterprint', () => { /* 인쇄 영역은 다음 인쇄 때 교체 */ });
  window.a4print = { state, A4 }; // 디버그용
  refresh();
}
init();
