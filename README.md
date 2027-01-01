# 手洗麻將

四人連線、3D 物理洗牌的台灣 16 張麻將。開瀏覽器就能玩，桌面是同一張、牌是同一副，洗成什麼就打什麼。物理、規則、計時都在伺服器上算；瀏覽器只送出手勢和打牌意圖，也只收得到自己該看的牌。

## 在自己電腦上跑

需要 Node.js 20 以上。

```
npm install
npm run build
npm start
```

打開 http://localhost:3000 。同一個 Wi-Fi 的手機，用 `http://電腦的區網 IP:3000` 就能進同一桌（Windows 防火牆跳出詢問時要允許）。

手機可用瀏覽器「加到主畫面」安裝成 App。大廳會提示安裝；LINE / Instagram / Facebook 內建瀏覽器請改用 Safari 或 Chrome 開啟。

改了 `src/` 之後要重新執行 `npm run build`。不要直接改 `public/index.html`，它是產生出來的。

## 測試

```
npm test
```

## 上線

- 任何能長時間執行 Node、支援 WebSocket 的主機都可以；附了 `Dockerfile`。純靜態網站空間不行。
- 只能開 **一個** 執行個體：牌桌存在記憶體裡，開兩個會讓朋友分到不同的伺服器，看不到彼此。有持久磁碟時，重新啟動後可用原本的座位憑證坐回；沒有磁碟時重啟會清掉進行中的桌。
- 對外要有 HTTPS（網頁會自動改用 `wss://`）。
- Render 使用儲存庫裡的 `render.yaml`：`npm install && npm run build`、`npm start`，健康檢查路徑 `/healthz`。

| 環境變數 | 用途 | 預設 |
| --- | --- | --- |
| `PORT` | 連接埠 | 3000 |
| `ORIGIN` | 只接受這些網址的連線，逗號分隔，例如 `https://mahjong.example.com` | 不限制 |
| `GRACE` | 斷線後房主轉移的寬限毫秒數；座位會立刻改由託管接手，本人帶座位憑證仍可坐回 | 60000 |
| `ELEVENLABS_API_KEY` | AI 牌咖語音合成與備援語音辨識 | 無（沒有金鑰時只顯示對話泡泡） |
| `CUSTOM_TTS_URL` / `CUSTOM_TTS_API_KEY` | 自架 TTS（例如 CosyVoice）。POST `{ text, actor, voiceId, language:'zh-TW' }`，回傳音訊或 `{ audioB64 }` | 無（改用 ElevenLabs） |
| `RUNPOD_LLM_ENDPOINT_ID` + `RUNPOD_API_KEY` 或 `RUNPOD_SERVERLESS_API_KEY` | RunPod Serverless vLLM（OpenAI 相容） | 無 |
| `RUNPOD_LLM_MODEL` | RunPod 模型名稱 | `Qwen/Qwen2.5-7B-Instruct` |
| `LLM_TIMEOUT_MS` | 現場回話等待上限；逾時改用內建台詞 | 12000 |
| `XAI_API_KEY` / `OPENAI_API_KEY` / `GEMINI_API_KEY` / `ANTHROPIC_API_KEY` | AI 牌咖對話模型。順序：RunPod → xAI → OpenAI → Gemini → Anthropic | 無（改用內建台灣麻將台詞庫） |
| `MEMORY_DATA_DIR` | 每位玩家的私人角色記憶 JSON 目錄 | `data/memory` |
| `ROOM_DATA_DIR` | 進行中牌桌快照目錄。未設時：有 `MEMORY_DATA_DIR` 則用其上層的 `rooms`；否則若存在 `/data` 則用 `/data/rooms`；本機則用 `data/rooms` | `data/rooms` |
| `ICE_SERVERS_JSON` | WebRTC STUN/TURN 清單 JSON | Google / Cloudflare STUN |
| `TURN_URL` / `TURN_URLS` | TURN 位址，多個用逗號分隔，例如 `turn:turn.example.com:3478` | 無（只有 STUN） |
| `TURN_USERNAME` / `TURN_CREDENTIAL` | TURN 帳密。也可用 `TURN_PASSWORD` | 無 |
| `CLOUDFLARE_TURN_KEY_ID` + `CLOUDFLARE_TURN_API_TOKEN` | 向 Cloudflare 動態申請 TURN 憑證 | 無 |
| `METERED_APP_NAME` + `METERED_TURN_API_KEY` | 向 Metered 動態申請 TURN 憑證 | 無 |

`GET /healthz` 回 `ok`，可給主機做健康檢查。`GET /api/ai-status` 回 `{ llmProvider, ttsProvider, ttsReady, sttReady, memoryEnabled, readyState, readyAt, why }`，不含任何金鑰。`GET /api/rtc-config` 回 `{ iceServers, hasTurn }`。行動網路語音通常需要 TURN；請在 Fly.io 設定上面其中一組 TURN 變數，不要把密鑰寫進程式。`POST /api/ai-warmup` 會預熱目前設定的對話模型，並回報 `idle | warming | ready | error`。`GET /api/ai-templates` 回六位牌咖模板。`GET/PUT /api/ai-memory/:playerMemoryId` 讀寫該玩家的私人陣容與角色記憶；`PUT /api/ai-memory/:playerMemoryId/roster` 儲存三個座位模板；`DELETE /api/ai-memory/:playerMemoryId/entry` 刪除單則事實或恩怨。

語音合成只把 AI 要唸的那一句台詞送給 TTS；角色記憶留在伺服器磁碟，不會寫進 TTS 請求。

接手開發前先看 `HANDOFF.md`，規則看 `SPEC.md`。
