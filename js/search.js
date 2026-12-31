// 이미지 검색: 브라우저에서 바로 부를 수 있는(CORS 허용) 공식 API만 씁니다.
// 구글·네이버는 직접 긁지 않고, worker/ 폴더의 프록시(키는 서버에만 보관)를 거칩니다.

const PAGE_SIZE = 20; // Openverse 익명 요청은 한 번에 최대 20개

/** 공통 결과 형식 */
function item(o) {
  return {
    id: o.id, title: o.title || '', thumb: o.thumb, full: o.full,
    width: Number(o.width) || 0, height: Number(o.height) || 0,
    license: o.license || '', creator: o.creator || '', landing: o.landing || '', source: o.source || '',
  };
}

async function getJSON(url) {
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  if (res.status === 429) throw new Error('검색 서버가 잠시 요청을 막았습니다(요청이 많음). 1분 뒤 다시 하거나 출처를 바꿔 보세요.');
  if (!res.ok) throw new Error(`검색 서버 응답 오류 (${res.status})`);
  return res.json();
}

// 1) Openverse — 공개 라이선스(CC·퍼블릭도메인) 이미지, 키 없이 사용
async function openverse(q, page, large) {
  const p = new URLSearchParams({ q, page, page_size: PAGE_SIZE });
  if (large) p.set('size', 'large');
  const d = await getJSON(`https://api.openverse.org/v1/images/?${p}`);
  return {
    items: (d.results || []).map(r => item({
      id: 'ov:' + r.id, title: r.title, thumb: r.thumbnail || r.url, full: r.url,
      width: r.width, height: r.height,
      license: [r.license && r.license.toUpperCase(), r.license_version].filter(Boolean).join(' '),
      creator: r.creator, landing: r.foreign_landing_url, source: r.source || 'openverse',
    })),
    hasMore: page < (d.page_count || 0),
  };
}

// 2) 위키미디어 공용 — origin=* 로 CORS 허용
function stripHtml(s) { const d = document.createElement('div'); d.innerHTML = s || ''; return d.textContent.trim(); }
async function wikimedia(q, page, large) {
  const offset = (page - 1) * PAGE_SIZE;
  const p = new URLSearchParams({
    action: 'query', format: 'json', origin: '*', generator: 'search',
    gsrsearch: `${q} filetype:bitmap` + (large ? ' filew:>1500' : ''), gsrnamespace: '6', gsrlimit: PAGE_SIZE, gsroffset: offset,
    prop: 'imageinfo', iiprop: 'url|size|extmetadata|mime', iiurlwidth: '400',
  });
  const d = await getJSON(`https://commons.wikimedia.org/w/api.php?${p}`);
  const pages = Object.values((d.query && d.query.pages) || {}).sort((a, b) => (a.index || 0) - (b.index || 0));
  return {
    items: pages.filter(pg => pg.imageinfo && /image\/(jpeg|png|webp|gif)/.test(pg.imageinfo[0].mime)).map(pg => {
      const ii = pg.imageinfo[0], md = ii.extmetadata || {};
      return item({
        id: 'wm:' + pg.pageid, title: pg.title.replace(/^File:/, ''), thumb: ii.thumburl || ii.url, full: ii.url,
        width: ii.width, height: ii.height,
        license: md.LicenseShortName ? md.LicenseShortName.value : '', creator: stripHtml(md.Artist && md.Artist.value),
        landing: ii.descriptionurl, source: 'wikimedia',
      });
    }),
    hasMore: !!d.continue,
  };
}

// 3) 내 프록시 (Cloudflare Worker 등) — 구글 Custom Search / 네이버 이미지 검색 API를 서버에서 호출
async function proxy(q, page, large) {
  const base = getProxyBase();
  if (!base) throw new Error('프록시 주소가 없습니다. "프록시 주소 설정"에서 Worker 주소를 넣어 주세요. (README의 worker 안내 참고)');
  const p = new URLSearchParams({ q, page, size: PAGE_SIZE });
  if (large) p.set('large', '1');
  const d = await getJSON(`${base.replace(/\/$/, '')}/search?${p}`);
  return { items: (d.items || []).map(item), hasMore: !!d.hasMore };
}

// 자동: 위키미디어 + Openverse 를 함께 부르고, 한쪽이 막혀도(예: Openverse 429 요청 제한) 다른 쪽 결과를 보여 줍니다.
async function auto(q, page, large) {
  const [a, b] = await Promise.allSettled([wikimedia(q, page, large), openverse(q, page, large)]);
  if (a.status === 'rejected' && b.status === 'rejected') throw a.reason;
  const A = a.status === 'fulfilled' ? a.value : { items: [], hasMore: false };
  const B = b.status === 'fulfilled' ? b.value : { items: [], hasMore: false };
  const items = [];
  for (let i = 0; i < Math.max(A.items.length, B.items.length); i++) {
    if (A.items[i]) items.push(A.items[i]);
    if (B.items[i]) items.push(B.items[i]);
  }
  return { items, hasMore: A.hasMore || B.hasMore, note: b.status === 'rejected' ? 'Openverse는 잠시 요청이 많아 위키미디어 결과만 보여 드려요.' : '' };
}

export async function searchImages(source, q, page, large) {
  if (source === 'wikimedia') return wikimedia(q, page, large);
  if (source === 'openverse') return openverse(q, page, large);
  if (source === 'proxy') return proxy(q, page, large);
  return auto(q, page, large);
}

export function getProxyBase() { return localStorage.getItem('a4print.proxy') || ''; }
export function setProxyBase(v) { v ? localStorage.setItem('a4print.proxy', v.trim()) : localStorage.removeItem('a4print.proxy'); }
