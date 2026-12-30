// A4 규격과 칸 배치 계산 (단위: mm). 화면 미리보기·PDF·인쇄가 모두 이 결과를 함께 씁니다.
export const A4 = { w: 210, h: 297 };
export const DPI = 300;
export const PX_PER_MM = DPI / 25.4;                       // 11.811...
export const PAGE_PX = { w: Math.round(A4.w * PX_PER_MM), h: Math.round(A4.h * PX_PER_MM) }; // 2480 × 3508

// 칸 수 프리셋 → 열 × 행
const GRIDS = { 1: [1, 1], 2: [1, 2], 3: [1, 3], 4: [2, 2], 6: [2, 3], 8: [2, 4], 9: [3, 3], 12: [3, 4], 16: [4, 4], 20: [4, 5] };

export function gridFor(perPage, total) {
  let n = perPage;
  if (perPage === 'auto') {
    n = total <= 1 ? 1 : total <= 2 ? 2 : total <= 4 ? 4 : total <= 6 ? 6 : 9;
  }
  n = Number(n);
  const [cols, rows] = GRIDS[n] || GRIDS[4];
  return { cols, rows, per: cols * rows };
}

/**
 * 페이지별 칸 위치를 계산합니다.
 * @returns {Array<{cells: Array<{x,y,w,h,index}>}>}  index = 선택 목록에서의 순서(0부터)
 */
export function buildPages(count, opts) {
  const { cols, rows, per } = gridFor(opts.perPage, count);
  const m = Number(opts.margin), g = Number(opts.gap);
  const cw = (A4.w - 2 * m - (cols - 1) * g) / cols;
  const ch = (A4.h - 2 * m - (rows - 1) * g) / rows;
  const pages = [];
  for (let i = 0; i < count; i++) {
    const p = Math.floor(i / per), k = i % per;
    if (!pages[p]) pages[p] = { cells: [] };
    const c = k % cols, r = Math.floor(k / cols);
    pages[p].cells.push({ x: m + c * (cw + g), y: m + r * (ch + g), w: cw, h: ch, index: i });
  }
  return pages;
}

/**
 * 칸 안에서 이미지가 놓일 위치(mm)와 실제 인쇄 해상도(DPI)를 계산합니다.
 * fit: 'contain'(전체 보이기) | 'cover'(꽉 채우기). noUpscale: 300DPI 원본 크기보다 키우지 않음.
 */
export function placeImage(cell, imgW, imgH, fit, noUpscale) {
  if (!imgW || !imgH) return { x: cell.x, y: cell.y, w: cell.w, h: cell.h, dpi: 0 };
  const sc = fit === 'cover' ? Math.max(cell.w / imgW, cell.h / imgH) : Math.min(cell.w / imgW, cell.h / imgH); // mm per px
  let s = sc;
  const native = 25.4 / DPI; // 300DPI에서 1px이 차지하는 mm
  if (noUpscale && s > native) s = native;
  const w = imgW * s, h = imgH * s;
  return { x: cell.x + (cell.w - w) / 2, y: cell.y + (cell.h - h) / 2, w, h, dpi: Math.round(25.4 / s) };
}

export function qualityOf(dpi) {
  if (!dpi) return 'unk';
  return dpi >= 300 ? 'ok' : dpi >= 200 ? 'mid' : 'low';
}

/** 번호 배지 위치(mm, 원의 중심) */
export function badgeCenter(cell, pos, size) {
  const pad = Math.min(2.5, cell.w * 0.04) + size / 2;
  const x = pos === 'tr' || pos === 'br' ? cell.x + cell.w - pad : cell.x + pad;
  const y = pos === 'bl' || pos === 'br' ? cell.y + cell.h - pad : cell.y + pad;
  return { x, y };
}
