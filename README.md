# 旅遊行程排程與公休查核

輸入機票、租車、住宿和想去的地方，網站會排出順路的行程，並檢查每間店當天有沒有開。

不用設定任何金鑰就能用。這時營業時間要自己填，車程用 OSRM 或直線距離估算，臨時公休不會上網查。設定金鑰後才會查 Google 地圖和店家公告。

## 怎麼用

1. 到「設定」填日期、機票、租車、住宿。這些時間固定不動。
2. 到「地點」加入餐廳和景點。貼 Google Maps 的完整網址會自動帶入名稱和位置。
3. 按「自動排程」，再按「查核營業」。
4. 看燈號處理有問題的站，也可以拖曳或按箭頭調整順序。「地點」頁的地圖會標出全部地點，勾選想去的、選好日期，就會依營業時間和遠近排出當天順序；「排順序」只重排那一天。「行程」和「地點」頁的每個地點都能直接選日期，「地點」頁還可以拖到別天。

上方的時間表一列是一天，看得出哪天趕、哪裡有空檔，點一列就換到那天。旁邊的地圖畫出當天的先後順序，編號和清單相同。捲動清單時，地圖會標出目前那一站；點地圖上的編號會跳到那一站。底圖跟著行程的位置走，任何國家都能用，不用金鑰。

| 燈號 | 意思 |
|---|---|
| 綠色圓點，營業中 | 時間對得上，而且查過沒有公休公告，或你已勾選確認 |
| 黃色菱形，待確認 | 還沒查、查不到、疑似公休，或營業時間是假設值 |
| 紅色方塊，有衝突 | 公休、已打烊、待不完，或趕不上班機、還車、訂位 |

網址後面帶 `#add=` 的連結可以把地點加到別人的行程：打開會先列出內容，按了才加入，已排好的日期不會動。用 `scripts/make-pack.mjs` 產生，內容有加密，金鑰只在連結裡。

行程只存在你的瀏覽器。換裝置要用「設定 → 備份」匯出再匯入。

## 兩種執行方式

| | GitHub Pages | 自己的伺服器或電腦 |
|---|---|---|
| 金鑰放哪裡 | 每個人在「設定」填自己的，只存在瀏覽器 | `.env.local`，瀏覽器看不到 |
| 後端 API | 沒有，瀏覽器直接呼叫 Google | `/api/*` |
| 適合 | 自己用，免費 | 給別人用，或放到 Vercel |

### 在電腦上執行

```bash
npm install
cp .env.example .env.local   # 選填，金鑰申請方式寫在檔案裡
npm run dev                  # http://localhost:3000
```

### 發布到 GitHub Pages

1. 專案要是公開的（免費帳號的私人專案不能用 Pages）：Settings → General → Danger Zone → Change visibility
2. Settings → Pages → Source 選 **GitHub Actions**
3. Actions → 檢查並發布 → Run workflow

之後每次推到 `main` 都會自動檢查並發布。

在公開網站使用金鑰時，請到 Google Cloud 把金鑰限制成只接受你的網址，並設定用量上限。

## 程式結構

```
src/
  types/            型別
  lib/
    scheduler.ts    排程演算法（純函式，不連網、不用 AI）
    hours.ts        營業時間，含跨午夜與 24 小時
    status.ts       燈號與摘要
    day-map.ts      地圖上的站點、路線與標籤位置
    rhythm.ts       整趟時間表的色塊與時間軸
    map-style.ts    底圖樣式（OpenFreeMap，免費、不用金鑰）
    providers/      Google Places、Routes、OSRM、Gemini、示範資料
    actions.ts      畫面觸發的動作（查詢、排程、移動）
    store.ts        狀態與 localStorage
    storage.ts      匯入匯出與格式檢查
  app/api/          check-place、check-closure、travel-times、capabilities
  components/       介面
```

API 的檔名是 `route.api.ts`。靜態建置不認得這個副檔名，會自動略過後端。

排程分三步：先用最近鄰居加時間窗排出初步順序，再逐站搬到更好的位置，最後反覆拆掉幾站重排。同樣的輸入會得到同樣的結果。

## 檢查

```bash
npm run lint && npm test && npm run build
```

## 限制

- AI 查公告可能漏掉或看錯，重要的店請自己點 IG、FB 或打電話確認，再勾選「我已確認當天有營業」。
- Google 的特別營業日只涵蓋未來 7 天，出發前幾天請再查一次。
- 大眾運輸沒有免費的查詢來源。沒有 Google 金鑰，或 Google 沒有當地資料時，會用直線距離估算。
- 遇到日光節約時間切換的那一天，跨過切換時刻的行程可能差一小時。

規格怎麼從原本的 prompt 改過來，寫在 [docs/spec-review.md](docs/spec-review.md)。
