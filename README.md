# A4 이미지 출력기 (a4print)

**주소: https://alexlee23.github.io/a4print/**

검색 → 이미지 선택 → A4 번호 배치 → 여백(0mm/2mm) 선택 → 300DPI 고화질 PDF·ZIP 다운로드 또는 바로 인쇄.
설치 없이 브라우저에서 바로 쓰는 정적 웹앱입니다. 고른 이미지는 내 브라우저 안에서만 처리되고 어디에도 저장되지 않습니다.

## 사용법
1. 키워드로 검색하거나(Openverse·위키미디어 공용), 내 PC 이미지를 끌어다 놓습니다.
2. 결과를 클릭한 순서대로 번호가 붙습니다. 오른쪽 목록에서 끌거나 ◀ ▶로 순서를 바꿉니다.
3. 한 장에 몇 칸, 여백(0/2/5/10mm), 번호 위치·크기를 고르고 미리보기를 확인합니다. 칸마다 실제 인쇄 해상도(dpi)가 색으로 표시됩니다.
4. **PDF 받기**(복합기 출력용 추천), **ZIP 받기**(페이지별 PNG), **바로 인쇄** 중 하나를 누릅니다.

---

## 1) 아키텍처 요약

```
[브라우저: GitHub Pages 정적 사이트]
  ├─ 검색: Openverse API / 위키미디어 API  ← 둘 다 CORS 허용, 키 없음 → 브라우저에서 직접 호출
  ├─ 내 PC 업로드 (드래그앤드롭)
  ├─ 배치 계산(mm) → 미리보기(DOM) / 300DPI 캔버스(2480×3508px)
  └─ 출력: jsPDF(PDF) · JSZip(ZIP) · window.print()(인쇄 전용 화면)

[선택: Cloudflare Worker 프록시 (worker/)]  ← 아직 배포 안 함
  ├─ /search : 구글 Custom Search API · 네이버 이미지 검색 API (키는 Worker 비밀값에만)
  └─ /img    : 외부 이미지에 CORS 헤더를 붙여 전달 (캔버스에 그리기 위해)
```

**왜 프론트와 수집(프록시)을 나눴나**
- 구글·네이버 검색 페이지를 직접 긁으면 CAPTCHA·차단·이용약관 위반 위험이 큽니다. 그래서 공식 API만 쓰고, 그것도 서버(Worker)에서 부릅니다.
- API 키를 정적 사이트(공개 저장소)에 넣으면 누구나 볼 수 있습니다. 키는 Worker 비밀값에만 둡니다.
- 300DPI PDF를 만들려면 이미지를 캔버스에 그려야 하는데, 다른 사이트 이미지가 CORS를 허용하지 않으면 브라우저가 막습니다. 이때 원본 직접 → 내 프록시 `/img` → 공개 이미지 프록시(wsrv.nl) 순서로 다시 시도합니다.
- 결과적으로 기본 기능은 서버 비용 0원(GitHub Pages)으로 돌고, 구글·네이버가 필요할 때만 무료 Worker를 붙이면 됩니다.

## 2) 디렉터리 구조

```
a4print/
├─ index.html              화면 (검색 · 선택 · 배치 설정 · 출력 · 미리보기 · 인쇄 영역)
├─ css/style.css           화면 스타일 + 인쇄 규칙(@page A4, margin 0, print-color-adjust)
├─ js/
│  ├─ app.js               화면 동작(선택 순서, 끌어서 정렬, 미리보기, 출력 버튼)
│  ├─ layout.js            A4·300DPI 상수, 칸 배치(여백/간격), 이미지 맞춤, dpi 계산, 번호 위치
│  ├─ search.js            Openverse / 위키미디어 / 내 프록시 검색
│  └─ render.js            300DPI 캔버스 렌더, PDF·ZIP·인쇄, PNG에 300DPI 정보 기록
├─ lib/                    jsPDF 2.5.2, JSZip 3.10.1 (CDN 대신 저장소에 포함 → 외부 CDN 장애와 무관)
├─ worker/                 Cloudflare Worker 프록시 예시(선택) + 배포 안내
├─ .github/workflows/pages.yml   Actions 배포(수동 실행용, 선택)
├─ package.json            로컬 실행·검사 스크립트
└─ .nojekyll
```

## 3) 핵심 구현

| 기능 | 위치 | 내용 |
|---|---|---|
| 검색·선택 | `js/search.js`, `app.js` | 공통 결과 형식(썸네일·원본·가로세로·라이선스·만든 이). "고해상도 우선 정렬"은 가로×세로 픽셀이 큰 순. 클릭 순서 = 번호 순서. |
| A4 배치 | `layout.js` `buildPages()` | A4 = 210×297mm. 칸 너비 = (210 − 2×여백 − (열−1)×간격) ÷ 열. 여백 0mm/2mm(+5·10mm 프리셋), 간격 0/2/4mm, 칸 1~20개. |
| 번호 | `render.js` `drawBadge()` | 검은 원 + 흰 테두리 + 흰 숫자. 위치 4곳/숨김, 크기 6·9·13mm, 시작 번호 지정. 칸이 작으면 칸 크기의 30%로 자동 축소. |
| 300DPI | `layout.js` | 1mm = 300/25.4 = 11.81px → A4 = **2480×3508px**. 칸에 들어간 이미지의 실제 dpi = 25.4 ÷ (1px이 차지하는 mm). 300 이상 초록, 200~299 주황, 200 미만 빨강 경고. |
| 업스케일 최소화 | `placeImage(noUpscale)` | "작은 이미지는 늘리지 않기"를 켜면 300DPI 원본 크기보다 크게 키우지 않고 가운데 둡니다. 캔버스는 `imageSmoothingQuality='high'`. |
| PDF | `exportPDF()` | 페이지마다 2480×3508 캔버스 → jsPDF A4(mm)에 0,0,210,297로 꽉 맞춤. JPEG 95%(작음) 또는 무손실 PNG. |
| ZIP | `exportZIP()` | 페이지별 PNG에 pHYs 청크(300DPI)를 넣어 프로그램이 A4 크기로 인식. 출처·라이선스 목록 txt 포함. |
| 인쇄 | `printPages()` + CSS | 300DPI로 그린 페이지 이미지를 `.sheet`(210×297mm)에 하나씩 넣고 `window.print()`. CSS: `@page { size: A4 portrait; margin: 0; }`, `print-color-adjust: exact`. |

**PDF vs 바로 인쇄**
- PDF: 어느 PC·복합기에서도 결과가 같고, USB·메일로 복합기에 보내기 좋음. 파일을 받는 단계가 하나 더 있음. → **복합기 출력은 PDF를 추천**합니다.
- 바로 인쇄: 빠름. 다만 브라우저 인쇄 창의 배율·머리글/바닥글·여백 설정에 따라 결과가 달라질 수 있어 아래 체크리스트를 꼭 확인해야 합니다.
- 둘 다 같은 300DPI 렌더 결과를 쓰므로 화질은 같습니다.

## 4) GitHub 업로드 및 배포 순서

1. GitHub에서 공개 저장소 `a4print` 만들기
2. 이 폴더의 파일을 모두 올리기 (`git push` 또는 웹에서 "Add file → Upload files")
3. Settings → Pages → Source: **Deploy from a branch**, Branch: **main / (root)** → Save
4. 1~2분 뒤 `https://alexlee23.github.io/a4print/` 접속
5. (선택) Actions 배포로 바꾸려면 Pages Source를 **GitHub Actions**로 바꾸고 `.github/workflows/pages.yml`의 `on:`에 `push`를 추가
6. (선택) 구글·네이버 검색: `worker/README.md` 순서대로 Worker 배포 → 사이트의 "프록시 주소 설정"에 주소 입력

**API 키 관리**: 이 저장소는 공개입니다. 키·토큰·비밀번호는 절대 파일에 쓰지 마세요. Worker는 `wrangler secret put`, Actions가 필요하면 Settings → Secrets and variables → Actions에 넣습니다. `worker/wrangler.toml`, `.env`는 `.gitignore`에 들어 있습니다.

로컬에서 실행: `npm start` → http://localhost:8080

## 5) 복합기 테스트 체크리스트

- [ ] **배율 100% / 실제 크기**로 인쇄 ("용지에 맞춤", "Fit to page", "축소/확대" **끄기**)
- [ ] 용지 **A4**, 방향 **세로**, 급지 트레이도 A4인지 확인 (Letter로 되어 있으면 위아래가 잘림)
- [ ] 품질 **고품질 / 1200dpi**(또는 최고 화질), 절전·토너 절약 모드 **끄기**
- [ ] **양면 인쇄 끄기**(필요할 때만 켜기), 컬러/흑백 원하는 대로
- [ ] 브라우저 인쇄 시: 여백 **없음**, 머리글·바닥글 **끄기**, 배경 그래픽 **켜기**
- [ ] 0mm·2mm 여백은 복합기의 인쇄 불가 영역(보통 3~5mm) 때문에 가장자리가 조금 잘릴 수 있음 → 잘리면 5mm 프리셋 사용
- [ ] 첫 장만 시험 인쇄 후 자로 칸 크기 확인 (예: 4칸·2mm면 칸 하나가 102×145.5mm)
- [ ] 미리보기에 빨간 dpi 표시가 있으면 더 큰 원본으로 바꾸기

## 저작권 안내
검색 결과의 저작권은 각 원작자에게 있습니다. Openverse·위키미디어 이미지는 대부분 CC 라이선스이지만 출처 표시 등 조건이 있습니다(ZIP의 출처 목록 참고). 워터마크가 있거나 상업 스톡 사이트의 이미지는 쓰지 마세요. 구글·네이버 결과는 "저작권 확인 필요"로 표시됩니다.
