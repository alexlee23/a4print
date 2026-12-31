// 300DPI(2480×3508px) 캔버스에 A4 페이지를 그리고 PDF·ZIP·인쇄로 내보냅니다.
import { A4, PX_PER_MM, PAGE_PX, placeImage, badgeCenter } from './layout.js?v=11';
import { getProxyBase } from './search.js?v=11';

const cache = new Map(); // id -> Promise<HTMLImageElement>

function loadImg(src, cors) {
  return new Promise((resolve, reject) => {
    const im = new Image();
    if (cors) im.crossOrigin = 'anonymous';
    im.decoding = 'async';
    im.onload = () => resolve(im);
    im.onerror = () => reject(new Error('load failed'));
    im.src = src;
  });
}

/**
 * 캔버스에 그릴 수 있는(CORS 허용) 원본 이미지를 불러옵니다.
 * 순서: 원본 직접 → 내 프록시(/img) → 공개 이미지 프록시(wsrv.nl)
 */
export function loadForCanvas(it) {
  if (cache.has(it.id)) return cache.get(it.id);
  const tries = [];
  if (it.local) tries.push([it.full, false]);
  else {
    tries.push([it.full, true]);
    const base = getProxyBase();
    if (base) tries.push([`${base.replace(/\/$/, '')}/img?url=${encodeURIComponent(it.full)}`, true]);
    tries.push([`https://wsrv.nl/?url=${encodeURIComponent(it.full)}`, true]);
  }
  const p = (async () => {
    for (const [src, cors] of tries) {
      try { const im = await loadImg(src, cors); it.width = im.naturalWidth; it.height = im.naturalHeight; return im; } catch (e) { /* 다음 방법 */ }
    }
    throw new Error('이미지를 불러오지 못했습니다');
  })();
  cache.set(it.id, p);
  p.catch(() => cache.delete(it.id));
  return p;
}

const mm = v => v * PX_PER_MM;

/** 한 페이지를 300DPI 캔버스에 그립니다. */
export async function renderPage(canvas, page, items, opts) {
  canvas.width = PAGE_PX.w; canvas.height = PAGE_PX.h;
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = 'high';
  const failed = [];
  for (const cell of page.cells) {
    const it = items[cell.index];
    ctx.save();
    ctx.beginPath(); ctx.rect(mm(cell.x), mm(cell.y), mm(cell.w), mm(cell.h)); ctx.clip();
    try {
      const im = await loadForCanvas(it);
      const pl = placeImage(cell, im.naturalWidth, im.naturalHeight, opts.fit, opts.noUpscale);
      ctx.drawImage(im, mm(pl.x), mm(pl.y), mm(pl.w), mm(pl.h));
    } catch (e) {
      failed.push(cell.index + 1);
      ctx.fillStyle = '#f3f4f6'; ctx.fillRect(mm(cell.x), mm(cell.y), mm(cell.w), mm(cell.h));
      ctx.fillStyle = '#9ca3af'; ctx.font = `${mm(4)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('이미지를 불러오지 못함', mm(cell.x + cell.w / 2), mm(cell.y + cell.h / 2));
    }
    ctx.restore();
    if (opts.cutLines) {
      ctx.save(); ctx.strokeStyle = '#9ca3af'; ctx.lineWidth = mm(0.2); ctx.setLineDash([mm(1.5), mm(1)]);
      ctx.strokeRect(mm(cell.x), mm(cell.y), mm(cell.w), mm(cell.h)); ctx.restore();
    }
    if (opts.printBadges && opts.badgePos !== 'none') drawBadge(ctx, cell, cell.index + opts.badgeStart, opts);
  }
  return failed;
}

export function badgeSizeFor(cell, size) { return Math.min(size, cell.w * 0.3, cell.h * 0.3); }

function drawBadge(ctx, cell, n, opts) {
  const size = badgeSizeFor(cell, opts.badgeSize);
  const c = badgeCenter(cell, opts.badgePos, size);
  const r = mm(size / 2);
  ctx.save();
  ctx.beginPath(); ctx.arc(mm(c.x), mm(c.y), r, 0, Math.PI * 2);
  ctx.fillStyle = '#111'; ctx.fill();
  ctx.lineWidth = Math.max(2, r * 0.12); ctx.strokeStyle = '#fff'; ctx.stroke();
  const txt = String(n);
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${r * (txt.length > 2 ? 0.8 : 1.05)}px "Malgun Gothic", "Apple SD Gothic Neo", Arial, sans-serif`;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(txt, mm(c.x), mm(c.y) + r * 0.06);
  ctx.restore();
}

function toBlob(canvas, type, q) { return new Promise(res => canvas.toBlob(res, type, q)); }

export function download(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 30000);
}

function stamp() {
  const d = new Date(), z = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}${z(d.getMonth() + 1)}${z(d.getDate())}-${z(d.getHours())}${z(d.getMinutes())}`;
}

/** PDF: 페이지마다 300DPI 이미지를 A4(210×297mm)에 꽉 맞춰 넣습니다. */
export async function exportPDF(pages, items, opts, onProgress) {
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: 'mm', format: 'a4', orientation: 'portrait', compress: true });
  const canvas = document.createElement('canvas');
  const failed = [];
  for (let i = 0; i < pages.length; i++) {
    failed.push(...await renderPage(canvas, pages[i], items, opts));
    if (i > 0) pdf.addPage('a4', 'portrait');
    if (opts.pdfQuality === 'png') pdf.addImage(canvas, 'PNG', 0, 0, A4.w, A4.h, undefined, 'FAST');
    else pdf.addImage(canvas.toDataURL('image/jpeg', 0.95), 'JPEG', 0, 0, A4.w, A4.h, undefined, 'NONE');
    onProgress && onProgress((i + 1) / pages.length);
  }
  pdf.setProperties({ title: 'a4print', creator: 'a4print (300DPI)' });
  download(pdf.output('blob'), `a4print-${stamp()}.pdf`);
  return failed;
}

/** ZIP: 페이지별 PNG(300DPI 정보 포함) + 출처 목록 */
export async function exportZIP(pages, items, opts, onProgress) {
  const zip = new window.JSZip();
  const canvas = document.createElement('canvas');
  const failed = [];
  for (let i = 0; i < pages.length; i++) {
    failed.push(...await renderPage(canvas, pages[i], items, opts));
    const buf = new Uint8Array(await (await toBlob(canvas, 'image/png')).arrayBuffer());
    zip.file(`page-${String(i + 1).padStart(2, '0')}.png`, withDpi(buf, 300));
    onProgress && onProgress((i + 1) / pages.length);
  }
  zip.file('출처_라이선스.txt', credits(items, opts.badgeStart));
  download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `a4print-${stamp()}.zip`);
  return failed;
}

/** 인쇄: 300DPI로 그린 페이지를 A4 한 장에 하나씩 넣고 window.print() */
export async function printPages(pages, items, opts, onProgress) {
  const root = document.getElementById('print-root');
  root.querySelectorAll('img').forEach(im => URL.revokeObjectURL(im.src));
  root.innerHTML = '';
  const canvas = document.createElement('canvas');
  const failed = [], loads = [];
  for (let i = 0; i < pages.length; i++) {
    failed.push(...await renderPage(canvas, pages[i], items, opts));
    const blob = await toBlob(canvas, 'image/png');
    const sheet = document.createElement('div'); sheet.className = 'sheet';
    const im = new Image(); im.src = URL.createObjectURL(blob); im.alt = `page ${i + 1}`;
    loads.push(im.decode().catch(() => {}));
    sheet.appendChild(im); root.appendChild(sheet);
    onProgress && onProgress((i + 1) / pages.length);
  }
  await Promise.all(loads);
  setTimeout(() => window.print(), 50);
  return failed;
}

export function credits(items, start = 1) {
  const lines = ['a4print 출처·라이선스 목록', '이미지를 배포·게시할 때는 각 라이선스의 출처 표시 조건을 지켜 주세요.', ''];
  items.forEach((it, i) => {
    lines.push(`${i + start}. ${it.title || '(제목 없음)'}`);
    if (it.local) lines.push('   내 PC에서 올린 파일');
    else {
      if (it.creator) lines.push(`   만든 이: ${it.creator}`);
      if (it.license) lines.push(`   라이선스: ${it.license}`);
      lines.push(`   출처: ${it.landing || it.full}`);
    }
  });
  return lines.join('\r\n');
}

// --- PNG에 pHYs(300DPI) 청크 넣기: 이미지 프로그램·복합기가 A4 크기로 인식하게 함 ---
const CRC_T = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(bytes) { let c = 0xffffffff; for (const b of bytes) c = CRC_T[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }
export function withDpi(png, dpi) {
  const ppm = Math.round(dpi / 0.0254);
  const chunk = new Uint8Array(21); const dv = new DataView(chunk.buffer);
  dv.setUint32(0, 9); chunk.set([0x70, 0x48, 0x59, 0x73], 4); // 'pHYs'
  dv.setUint32(8, ppm); dv.setUint32(12, ppm); chunk[16] = 1;
  dv.setUint32(17, crc32(chunk.subarray(4, 17)));
  const at = 33; // 8(시그니처) + 25(IHDR)
  const out = new Uint8Array(png.length + 21);
  out.set(png.subarray(0, at)); out.set(chunk, at); out.set(png.subarray(at), at + 21);
  return out;
}

// --- 고른 사진 원본을 그대로 ZIP으로 (A4 배치 없이) ---
async function fetchBlob(it) {
  if (it.local) return (await fetch(it.full)).blob();
  const tries = [it.full];
  const base = getProxyBase();
  if (base) tries.push(`${base.replace(/\/$/, '')}/img?url=${encodeURIComponent(it.full)}`);
  tries.push(`https://wsrv.nl/?url=${encodeURIComponent(it.full)}`);
  for (const u of tries) {
    try {
      const r = await fetch(u, { mode: 'cors', referrerPolicy: 'no-referrer' });
      if (!r.ok) continue;
      const b = await r.blob();
      if (b.type.startsWith('image/') && b.size > 0) return b;
    } catch (e) { /* 다음 방법 */ }
  }
  throw new Error('받기 실패');
}

const EXT = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif', 'image/avif': 'avif' };
function safeName(s) { return String(s || '').replace(/\.[a-z0-9]{2,5}$/i, '').replace(/[\\/:*?"<>|\s]+/g, '_').slice(0, 60) || 'image'; }

export async function downloadOriginals(items, start, onProgress) {
  const zip = new window.JSZip(); const failed = [];
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    try {
      const b = await fetchBlob(it);
      zip.file(`${String(i + start).padStart(3, '0')}_${safeName(it.title)}.${EXT[b.type] || 'jpg'}`, b);
    } catch (e) { failed.push(i + start); }
    onProgress && onProgress((i + 1) / items.length);
  }
  zip.file('출처_라이선스.txt', credits(items, start));
  if (failed.length === items.length) throw new Error('사진을 하나도 받지 못했습니다(사이트가 막음).');
  download(await zip.generateAsync({ type: 'blob', compression: 'STORE' }), `a4print-원본-${stamp()}.zip`);
  return failed;
}
