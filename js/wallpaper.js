// 미리보기 페이지를 Windows 바탕화면으로 쓰기
// 웹페이지는 보안상 바탕화면을 직접 바꿀 수 없습니다. 그래서 이미지가 들어 있는 작은 .bat 파일을 만들어 주고,
// 사용자가 한 번 실행하면 "현재 사용자"의 바탕화면 설정(HKCU\Control Panel\Desktop)만 바꿉니다.

// Windows 설정 > 개인 설정 > 배경 의 "맞춤 선택"과 같은 값
export const STYLES = {
  arrange: { label: '화면에 맞춰 다시 배치 (작품 전부, 자르기·늘이기 없음)', style: '10', tile: '0' },
  fill:    { label: '채우기 (화면 꽉 차게, 가장자리 잘림)', style: '10', tile: '0' },
  fit:     { label: '맞춤 (전체 보이기, 남는 곳은 검정)',   style: '6',  tile: '0' },
  stretch: { label: '늘이기 (화면에 맞게 늘림, 비율 바뀜)', style: '2',  tile: '0' },
  center:  { label: '가운데 (1장만 가운데)',               style: '0',  tile: '0' },
  tile:    { label: '바둑판식 (반복해서 깔기)',             style: '0',  tile: '1' },
  span:    { label: '스팬 (모니터 여러 대에 걸쳐서)',        style: '22', tile: '0' },
};

export function screenSize() {
  const r = window.devicePixelRatio || 1;
  return { w: Math.round(screen.width * r), h: Math.round(screen.height * r) };
}

/** 바탕화면용 이미지 캔버스: 가운데·바둑판식은 화면 높이에 맞춘 크기로, 나머지는 원본(300DPI) 그대로 */
export function wallpaperCanvas(pageCanvas, styleKey, scr) {
  if (styleKey !== 'center' && styleKey !== 'tile') return pageCanvas;
  const h = scr.h, w = Math.round(pageCanvas.width * h / pageCanvas.height);
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(pageCanvas, 0, 0, w, h);
  return c;
}

/** 화면에 어떻게 보일지 작게 그려 보기 */
export function simulate(out, img, scr, styleKey) {
  const W = out.width, H = Math.round(W * scr.h / scr.w); out.height = H;
  const k = W / scr.w; // 실제 화면 px → 미리보기 px
  const x = out.getContext('2d');
  x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
  const iw = img.width, ih = img.height;
  if (styleKey === 'stretch') x.drawImage(img, 0, 0, W, H);
  else if (styleKey === 'fill' || styleKey === 'span' || styleKey === 'arrange') { const s = Math.max(W / iw, H / ih); x.drawImage(img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s); }
  else if (styleKey === 'fit') { const s = Math.min(W / iw, H / ih); x.drawImage(img, (W - iw * s) / 2, (H - ih * s) / 2, iw * s, ih * s); }
  else if (styleKey === 'center') { const w = iw * k, h = ih * k; x.drawImage(img, (W - w) / 2, (H - h) / 2, w, h); }
  else if (styleKey === 'tile') { const w = iw * k, h = ih * k; for (let yy = 0; yy < H; yy += h) for (let xx = 0; xx < W; xx += w) x.drawImage(img, xx, yy, w, h); }
}

/** 실행될 PowerShell 내용 (읽기 쉬운 원문). 영어·ASCII만 써서 글자 깨짐을 막습니다. */
export function psScript(fileName, styleKey) {
  const s = STYLES[styleKey];
  return [
    "$ErrorActionPreference = 'Stop'",
    "# 1) Read this .bat file and take the image data after the last marker",
    "$text = [IO.File]::ReadAllText($env:A4P_SELF)",
    "$mark = '::' + 'IMAGE_BASE64' + '::'",
    "$data = $text.Substring($text.LastIndexOf($mark) + $mark.Length).Trim()",
    "# 2) Save the image to Pictures\\a4print",
    "$dir = Join-Path ([Environment]::GetFolderPath('MyPictures')) 'a4print'",
    "New-Item -ItemType Directory -Force -Path $dir | Out-Null",
    `$path = Join-Path $dir '${fileName}'`,
    "[IO.File]::WriteAllBytes($path, [Convert]::FromBase64String($data))",
    `# 3) Current user's desktop style only: ${styleKey} (WallpaperStyle=${s.style}, TileWallpaper=${s.tile})`,
    `Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name WallpaperStyle -Value '${s.style}'`,
    `Set-ItemProperty -Path 'HKCU:\\Control Panel\\Desktop' -Name TileWallpaper -Value '${s.tile}'`,
    "# 4) Apply now (SPI_SETDESKWALLPAPER = 20, save + notify = 3)",
    "Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public class A4PWall { [DllImport(\"user32.dll\", CharSet = CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'",
    "[A4PWall]::SystemParametersInfo(20, 0, $path, 3) | Out-Null",
    "Write-Host ('Done. Wallpaper: ' + $path)",
  ].join('\r\n');
}

function b64(bytes) { let s = ''; for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000)); return btoa(s); }
function utf16le(str) { const u = new Uint8Array(str.length * 2); for (let i = 0; i < str.length; i++) { const c = str.charCodeAt(i); u[2 * i] = c & 255; u[2 * i + 1] = c >> 8; } return u; }

/** .bat 본문: 위쪽 몇 줄만 실행되고, exit 아래는 읽기용 원문과 이미지 데이터입니다. */
export function buildBat(ps, imageBase64, styleKey) {
  const head = [
    '@echo off',
    'rem a4print - set desktop wallpaper (changes only the current user\'s wallpaper setting)',
    `rem style: ${styleKey}`,
    'set "A4P_SELF=%~f0"',
    `powershell -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${b64(utf16le(ps))}`,
    'pause',
    'exit /b',
    ':: ---- The PowerShell above, as readable text (not executed from here) ----',
    ...ps.split('\r\n').map(l => ':: ' + l),
    ':: ---- Image data (JPEG, base64) ----',
  ];
  return head.join('\r\n') + '\r\n::IMAGE_BASE64::\r\n' + imageBase64 + '\r\n';
}

/**
 * 화면 비율에 맞춰 작품 다시 배치 (바탕화면 전용, A4 배치와 별개)
 * 줄마다 높이를 같게 하고 가로를 꽉 채우는 '정렬 줄' 방식: 작품을 자르거나 늘이지 않고(비율 유지)
 * 줄 수를 1줄부터 n줄까지 모두 계산해 화면에서 작품이 가장 크게 보이는 배치를 고릅니다.
 * @param imgs  [{img, w, h}] 고른 순서대로, 불러오지 못한 것은 null
 */
export function justifiedLayout(aspects, W, H, gap) {
  const n = aspects.length;
  if (!n) return [];
  const total = aspects.reduce((a, b) => a + b, 0);
  let best = null;
  for (let r = 1; r <= n; r++) {
    // 순서를 지키며 r줄로 나누기: 누적 가로비가 total/r 의 배수에 가장 가까운 곳에서 자름
    const rows = []; let start = 0, cum = 0;
    for (let k = 1; k <= r; k++) {
      if (k === r) { rows.push([start, n]); break; }
      const target = total * k / r; let end = start + 1; cum += aspects[start];
      while (end < n - (r - k) && Math.abs(cum + aspects[end] - target) < Math.abs(cum - target)) { cum += aspects[end]; end++; }
      rows.push([start, end]); start = end;
    }
    // 각 줄을 화면 가로에 맞춘 높이 → 전체가 세로를 넘으면 같은 배율로 줄임
    const rowH = rows.map(([a, b]) => (W - 2 * gap - (b - a - 1) * gap) / aspects.slice(a, b).reduce((x, y) => x + y, 0));
    const sumH = rowH.reduce((x, y) => x + y, 0), avail = H - 2 * gap - (rows.length - 1) * gap;
    const s = Math.min(1, avail / sumH);
    const area = rows.reduce((acc, [a, b], i) => acc + aspects.slice(a, b).reduce((x, y) => x + y * (rowH[i] * s) ** 2, 0), 0);
    if (!best || area > best.area) best = { area, rows, rowH: rowH.map(h => h * s), s };
  }
  // 좌표 계산 (가운데 정렬)
  const out = []; const totalH = best.rowH.reduce((x, y) => x + y, 0) + (best.rows.length - 1) * gap;
  let y = (H - totalH) / 2;
  best.rows.forEach(([a, b], i) => {
    const h = best.rowH[i]; const rowW = aspects.slice(a, b).reduce((x, q) => x + q * h, 0) + (b - a - 1) * gap;
    let x = (W - rowW) / 2;
    for (let j = a; j < b; j++) { const w = aspects[j] * h; out[j] = { x, y, w, h }; x += w + gap; }
    y += h + gap;
  });
  return out;
}

export function arrangeCanvas(imgs, scr, { badges = false, start = 1, bg = '#000' } = {}) {
  const c = document.createElement('canvas'); c.width = scr.w; c.height = scr.h;
  const x = c.getContext('2d'); x.fillStyle = bg; x.fillRect(0, 0, c.width, c.height);
  x.imageSmoothingEnabled = true; x.imageSmoothingQuality = 'high';
  const list = imgs.map((m, i) => ({ m, n: i + start })).filter(o => o.m);
  const gap = Math.max(6, Math.round(scr.w * 0.005));
  const rects = justifiedLayout(list.map(o => (o.m.naturalWidth || o.m.width) / (o.m.naturalHeight || o.m.height)), scr.w, scr.h, gap);
  list.forEach((o, i) => {
    const r = rects[i]; x.drawImage(o.m, r.x, r.y, r.w, r.h);
    if (badges) {
      const rad = Math.max(10, Math.min(r.w, r.h) * 0.07);
      x.beginPath(); x.arc(r.x + rad * 1.3, r.y + rad * 1.3, rad, 0, Math.PI * 2);
      x.fillStyle = '#111'; x.fill(); x.lineWidth = Math.max(2, rad * 0.12); x.strokeStyle = '#fff'; x.stroke();
      x.fillStyle = '#fff'; x.font = `700 ${rad * 1.05}px "Malgun Gothic", Arial, sans-serif`; x.textAlign = 'center'; x.textBaseline = 'middle';
      x.fillText(String(o.n), r.x + rad * 1.3, r.y + rad * 1.36);
    }
  });
  return c;
}
