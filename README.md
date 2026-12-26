# 台灣物理麻將

四人連線的台灣 16 張麻將網頁原型。賣點是實體牌身分與立體物理洗牌：144 張牌在洗牌前綁定剛體，伺服器先公布 SHA-256 承諾雜湊，四家同時搓牌，再依實際位置收成牌牆，局末揭示對照表供驗證。

## 本機執行

```bash
npm install
npm run dev
```

開啟 http://127.0.0.1:3000 。先以信箱免驗證快速登入（或訪客進入），設定暱稱與底／台後建立或加入房間。可按「補滿電腦玩家」，一人也能打完一局。洗牌時在牌桌上拖曳搓牌。

正式模式：

```bash
npm run build
npm start
```

伺服器會聽 `0.0.0.0` 與 `PORT`（未設定時為 3000），同一個埠提供網頁、`/ws` 連線，以及 `GET /health`。

## 測試

```bash
npm test
```

涵蓋牌身分守恆、骰子朝上讀取、胡牌與台數、房間與 WebSocket 同步、最近牌牆收牌與收牌路徑不穿透。

## 部署到 Render

這個專案需要能長時間維持 WebSocket 的主機。Render 免費方案可以。

1. 把這個儲存庫放到 GitHub：`https://github.com/afuroyosam-dot/mahjong-3d`
2. 打開一鍵部署：  
   [![Deploy to Render](https://render.com/images/deploy-to-render-button.svg)](https://render.com/deploy?repo=https://github.com/afuroyosam-dot/mahjong-3d)  
   或直接開啟：https://render.com/deploy?repo=https://github.com/afuroyosam-dot/mahjong-3d
3. 用 GitHub 登入 Render，確認使用儲存庫裡的 `render.yaml`。
4. 方案選 Free，建立 Web Service。
5. 等建置完成後，用 Render 給的 `https://….onrender.com` 網址開啟。健康檢查路徑是 `/health`。

免費方案閒置後會休眠，第一次喚醒可能要等幾十秒。WebSocket 會走同一個網址的 `/ws`。

也可以用同一個 `Dockerfile` 部署到 Railway 或 Fly.io。容器會執行 `npm start`，並讀取平台提供的 `PORT`。
