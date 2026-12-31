// 사이트 주소에서 이미지 모으기 (차선책)
// 정적 사이트는 CORS 때문에 다른 사이트 HTML을 직접 못 읽습니다.
// 그래서 키 없이 쓰는 공개 읽기 서비스(r.jina.ai → allorigins.win)를 거쳐 HTML을 받고,
// 그 안의 이미지 주소를 모은 뒤 실제 픽셀 크기를 재서 "출력용 고화질 + 정사각형·직사각형"만 남깁니다.

const READERS = [
  { name: 'r.jina.ai', url: u => `https://r.jina.ai/${u}`, headers: { 'X-Return-Format': 'html' } },
  { name: 'allorigins', url: u => `https://api.allorigins.win/raw?url=${encodeURIComponent(u)}`, headers: {} },
];
const MAX_CANDIDATES = 300;
const PROBE_TIMEOUT = 10000;
const CONCURRENCY = 8;

export function normalizeUrl(raw) {
  let s = String(raw || '').trim();
  if (!s) throw new Error('사이트 주소를 넣어 주세요.');
  if (!/^https?:\/\//i.test(s)) s = 'https://' + s;
  let u;
  try { u = new URL(s); } catch { throw new Error('주소 모양이 올바르지 않습니다.'); }
  // 네이버 블로그 PC 주소는 본문이 iframe 안에 있어 모바일 주소로 바꿔 읽습니다.
  if (u.hostname === 'blog.naver.com') u.hostname = 'm.blog.naver.com';
  return u.toString();
}

async function fetchHtml(pageUrl) {
  const errors = [];
  for (const r of READERS) {
    try {
      const ctl = new AbortController(); const t = setTimeout(() => ctl.abort(), 30000);
      const res = await fetch(r.url(pageUrl), { headers: r.headers, signal: ctl.signal });
      clearTimeout(t);
      if (!res.ok) { errors.push(`${r.name} ${res.status}`); continue; }
      const html = await res.text();
      if (html && /<img|https?:\/\/[^"'\s]+\.(jpe?g|png|webp)/i.test(html)) return { html, via: r.name };
      errors.push(`${r.name} 이미지 없음`);
    } catch (e) { errors.push(`${r.name} ${e.name === 'AbortError' ? '시간 초과' : '연결 실패'}`); }
  }
  throw new Error('이 주소의 페이지를 읽지 못했습니다 (' + errors.join(', ') + '). 로그인해야 보이는 페이지나 읽기를 막은 사이트일 수 있어요.');
}

function bestFromSrcset(ss) {
  if (!ss) return '';
  let best = '', score = -1;
  for (const part of ss.split(',')) {
    const [u, d] = part.trim().split(/\s+/);
    if (!u) continue;
    const n = d ? parseFloat(d) * (d.endsWith('x') ? 1000 : 1) : 0;
    if (n > score) { score = n; best = u; }
  }
  return best;
}

/** 원본에 가까운 큰 주소로 바꾸기 (알려진 사이트만) */
function upgrade(u) {
  try {
    const x = new URL(u);
    if (/pstatic\.net$/.test(x.hostname) && x.searchParams.has('type')) { x.searchParams.delete('type'); return x.toString(); }
    return u;
  } catch { return u; }
}

export function extractImageUrls(html, baseUrl) {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  const baseEl = doc.querySelector('base[href]');
  const base = baseEl ? new URL(baseEl.getAttribute('href'), baseUrl).toString() : baseUrl;
  const found = [];
  const add = v => { if (v && !/^data:|^blob:|\.svg(\?|$)/i.test(v)) found.push(v.trim()); };
  doc.querySelectorAll('img').forEach(im => {
    ['data-src', 'data-original', 'data-lazy-src', 'data-lazy', 'data-url', 'data-orig-file', 'data-large-file', 'src'].forEach(a => add(im.getAttribute(a)));
    add(bestFromSrcset(im.getAttribute('srcset') || im.getAttribute('data-srcset')));
  });
  doc.querySelectorAll('source[srcset], source[data-srcset]').forEach(s => add(bestFromSrcset(s.getAttribute('srcset') || s.getAttribute('data-srcset'))));
  doc.querySelectorAll('meta[property="og:image"], meta[name="twitter:image"], meta[property="twitter:image"]').forEach(m => add(m.getAttribute('content')));
  doc.querySelectorAll('a[href]').forEach(a => { const h = a.getAttribute('href'); if (/\.(jpe?g|png|webp)(\?|#|$)/i.test(h)) add(h); });
  doc.querySelectorAll('[style*="background"]').forEach(el => { const m = /url\((['"]?)(.*?)\1\)/.exec(el.getAttribute('style')); if (m) add(m[2]); });
  // 스크립트·JSON 안에 들어 있는 이미지 주소
  (html.match(/https?:\/\/[^"'\s<>()\\]+?\.(?:jpe?g|png|webp)(?:\?[^"'\s<>()\\]*)?/gi) || []).forEach(add);
  const out = []; const seen = new Set();
  for (const raw of found) {
    let abs;
    try { abs = new URL(raw.replace(/&amp;/g, '&'), base).toString(); } catch { continue; }
    if (!/^https?:/.test(abs)) continue;
    abs = upgrade(abs);
    if (seen.has(abs)) continue;
    seen.add(abs); out.push(abs);
    if (out.length >= MAX_CANDIDATES) break;
  }
  return out;
}

function probe(url) {
  return new Promise(resolve => {
    const im = new Image();
    im.referrerPolicy = 'no-referrer';
    const t = setTimeout(() => { im.src = ''; resolve(null); }, PROBE_TIMEOUT);
    im.onload = () => { clearTimeout(t); resolve({ w: im.naturalWidth, h: im.naturalHeight }); };
    im.onerror = () => { clearTimeout(t); resolve(null); };
    im.src = url;
  });
}

/**
 * @param {object} f  minShort: 짧은 변 최소 px, shape: 'any'|'square'|'landscape'|'portrait', maxRatio: 긴 변/짧은 변 최대
 */
export async function collectFromUrl(rawUrl, f, onProgress) {
  const pageUrl = normalizeUrl(rawUrl);
  onProgress && onProgress({ stage: 'fetch' });
  const { html, via } = await fetchHtml(pageUrl);
  const urls = extractImageUrls(html, pageUrl);
  if (!urls.length) throw new Error('페이지에서 이미지 주소를 찾지 못했습니다.');
  const sizes = new Array(urls.length); let done = 0, next = 0;
  async function worker() {
    while (next < urls.length) {
      const i = next++;
      sizes[i] = await probe(urls[i]);
      done++; onProgress && onProgress({ stage: 'probe', done, total: urls.length });
    }
  }
  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, urls.length) }, worker));
  const host = new URL(pageUrl).hostname;
  const items = [];
  let loaded = 0;
  urls.forEach((u, i) => {
    const s = sizes[i]; if (!s || !s.w) return;
    loaded++;
    const short = Math.min(s.w, s.h), long = Math.max(s.w, s.h), ratio = long / short;
    if (short < Math.max(f.minShort, 50)) return;  // 50px 미만(아이콘·추적 픽셀)은 늘 뺌
    if (ratio > f.maxRatio) return;               // 띠 배너·아주 길쭉한 이미지 제외
    if (f.shape === 'square' && ratio > 1.15) return;
    if (f.shape === 'landscape' && s.w <= s.h) return;
    if (f.shape === 'portrait' && s.h <= s.w) return;
    let name = ''; try { name = decodeURIComponent(new URL(u).pathname.split('/').pop()); } catch { /* 무시 */ }
    items.push({ id: 'url:' + u, title: name || host, thumb: u, full: u, width: s.w, height: s.h, license: '저작권 확인 필요', creator: host, landing: pageUrl, source: 'url' });
  });
  items.sort((a, b) => b.width * b.height - a.width * a.height);
  return { items, candidates: urls.length, loaded, via, pageUrl };
}
