// a4print 프록시 — Cloudflare Worker (무료 요금제로 충분)
// 역할 1) /search : 구글 Custom Search JSON API 또는 네이버 이미지 검색 API를 "서버에서" 호출 (키는 Worker 비밀값에만 보관)
// 역할 2) /img    : 다른 사이트 이미지에 CORS 헤더를 붙여 돌려줌 → 브라우저 캔버스(300DPI PDF)에 그릴 수 있게 됨
// 주의: 구글·네이버 검색 "페이지"를 직접 긁지(스크래핑) 않습니다. 반드시 공식 API만 씁니다.
//
// 비밀값(wrangler secret put …):
//   NAVER_CLIENT_ID, NAVER_CLIENT_SECRET   (developers.naver.com 애플리케이션 등록 → 검색 API)
//   GOOGLE_API_KEY, GOOGLE_CX              (Google Programmable Search Engine, 이미지 검색 켜기)
// 일반 변수(wrangler.toml [vars]):
//   ALLOWED_ORIGIN = "https://alexlee23.github.io"   (내 사이트에서만 쓰도록 제한)
//   PROVIDER = "naver" | "google"

const PAGE = 24;
const MAX_BYTES = 25 * 1024 * 1024; // 이미지 1장 최대 25MB

function cors(env, extra = {}) {
  return { 'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS', Vary: 'Origin', ...extra };
}
const json = (env, data, status = 200) => new Response(JSON.stringify(data), { status, headers: cors(env, { 'Content-Type': 'application/json; charset=utf-8' }) });

async function naver(env, q, page) {
  const p = new URLSearchParams({ query: q, display: PAGE, start: (page - 1) * PAGE + 1, sort: 'sim', filter: 'large' });
  const r = await fetch(`https://openapi.naver.com/v1/search/image?${p}`, {
    headers: { 'X-Naver-Client-Id': env.NAVER_CLIENT_ID, 'X-Naver-Client-Secret': env.NAVER_CLIENT_SECRET },
  });
  if (!r.ok) throw new Error('naver ' + r.status);
  const d = await r.json();
  return {
    items: (d.items || []).map((x, i) => ({
      id: 'nv:' + (x.link || i), title: (x.title || '').replace(/<[^>]+>/g, ''), thumb: x.thumbnail, full: x.link,
      width: +x.sizewidth || 0, height: +x.sizeheight || 0, license: '저작권 확인 필요', creator: '', landing: x.link, source: 'naver',
    })),
    hasMore: (d.start || 1) + PAGE <= Math.min(d.total || 0, 1000),
  };
}

async function google(env, q, page, large) {
  const p = new URLSearchParams({ key: env.GOOGLE_API_KEY, cx: env.GOOGLE_CX, q, searchType: 'image', num: 10, start: (page - 1) * 10 + 1 });
  if (large) p.set('imgSize', 'xlarge');
  const r = await fetch(`https://www.googleapis.com/customsearch/v1?${p}`);
  if (!r.ok) throw new Error('google ' + r.status);
  const d = await r.json();
  return {
    items: (d.items || []).map(x => ({
      id: 'gg:' + x.link, title: x.title, thumb: x.image && x.image.thumbnailLink, full: x.link,
      width: x.image ? x.image.width : 0, height: x.image ? x.image.height : 0,
      license: '저작권 확인 필요', creator: x.displayLink, landing: x.image && x.image.contextLink, source: 'google',
    })),
    hasMore: !!(d.queries && d.queries.nextPage),
  };
}

async function proxyImage(env, raw) {
  let u;
  try { u = new URL(raw); } catch { return new Response('bad url', { status: 400, headers: cors(env) }); }
  if (!/^https?:$/.test(u.protocol)) return new Response('bad scheme', { status: 400, headers: cors(env) });
  const r = await fetch(u.toString(), { headers: { 'User-Agent': 'a4print-proxy', Accept: 'image/*' }, cf: { cacheTtl: 86400, cacheEverything: true } });
  const type = r.headers.get('Content-Type') || '';
  if (!r.ok || !type.startsWith('image/')) return new Response('not an image', { status: 415, headers: cors(env) });
  const len = +(r.headers.get('Content-Length') || 0);
  if (len > MAX_BYTES) return new Response('too large', { status: 413, headers: cors(env) });
  return new Response(r.body, { headers: cors(env, { 'Content-Type': type, 'Cache-Control': 'public, max-age=86400' }) });
}

export default {
  async fetch(req, env) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const url = new URL(req.url);
    const origin = req.headers.get('Origin');
    if (env.ALLOWED_ORIGIN && origin && origin !== env.ALLOWED_ORIGIN) return new Response('forbidden', { status: 403 });
    try {
      if (url.pathname === '/search') {
        const q = (url.searchParams.get('q') || '').slice(0, 100);
        const page = Math.max(1, Math.min(40, +url.searchParams.get('page') || 1));
        if (!q) return json(env, { items: [], hasMore: false });
        const large = url.searchParams.get('large') === '1';
        return json(env, (env.PROVIDER || 'naver') === 'google' ? await google(env, q, page, large) : await naver(env, q, page));
      }
      if (url.pathname === '/img') return proxyImage(env, url.searchParams.get('url') || '');
      return json(env, { ok: true, routes: ['/search?q=', '/img?url='] });
    } catch (e) {
      return json(env, { error: String(e.message || e) }, 502);
    }
  },
};
