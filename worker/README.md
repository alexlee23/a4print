# a4print 프록시 (선택 사항)

기본 사이트는 이 프록시 없이도 동작합니다(Openverse·위키미디어 검색, 내 PC 업로드).
구글·네이버 이미지 검색을 쓰고 싶을 때만 배포하세요. **배포는 아직 하지 않았습니다.**

## 배포 순서 (Cloudflare 무료 계정)
1. Node.js 설치 후 이 폴더에서: `npx wrangler login`
2. `cp wrangler.toml.example wrangler.toml`
3. 키 넣기 (저장소에는 절대 올리지 않음)
   - 네이버: `npx wrangler secret put NAVER_CLIENT_ID`, `npx wrangler secret put NAVER_CLIENT_SECRET`
   - 구글: `npx wrangler secret put GOOGLE_API_KEY`, `npx wrangler secret put GOOGLE_CX` (wrangler.toml의 PROVIDER를 "google"로)
4. `npx wrangler deploy` → `https://a4print-proxy.<계정>.workers.dev` 주소가 나옵니다.
5. 사이트에서 **프록시 주소 설정**을 눌러 그 주소를 넣고, 검색 출처를 **내 프록시(구글·네이버)**로 바꿉니다.

`/img?url=` 경로는 다른 사이트 이미지를 CORS 허용으로 다시 내려줘서, 300DPI PDF를 만들 때 "불러오지 못함" 빈칸을 줄여 줍니다.
`ALLOWED_ORIGIN` 덕분에 내 사이트에서 온 요청만 받습니다.
