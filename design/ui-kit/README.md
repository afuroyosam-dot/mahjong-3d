# 手洗麻將 UI 編輯檔（Illustrator）

這份是**目前線上介面**的向量稿，給設計師在 Adobe Illustrator 2021（v25.2）裡直接改。3D 牌桌無法向量化，所以每一張畫板最底層是實機截圖；按鈕、名牌、提示、設定、結算都是可改的向量與文字。

請用 **檔案 → 開啟** 打開 `mahjong-ui-kit.svg` 或 `mahjong-ui-kit.pdf`。若 Illustrator 把整份主檔當成單一畫板，請改開 `screens/` 裡依畫面拆好的檔。SVG 內的 `<g id="…">` 會變成圖層／群組名稱。

字型請先安裝 **Noto Serif TC**、**Noto Sans TC**。文字都是真正的 `<text>`，沒有轉外框。

## 畫板尺寸

遊戲以橫式為主。手機直拿時，整個畫面會轉 90°，所以直向畫板看起來是「橫過來的牌桌」。

| 檔名前綴 | 裝置 | 畫板 |
| --- | --- | --- |
| `iphone-land-*` | iPhone 15/16 橫式 | 852 × 393 pt |
| `iphone-port-*` | iPhone 直拿（畫面轉 90°） | 393 × 852 pt |
| `android-land-*` | Android 橫式 | 915 × 412 pt |
| `desktop-*` | 桌機 | 1440 × 900 pt |

每個裝置都有這些階段：

| 後綴 | 內容 |
| --- | --- |
| `lobby` | 大廳：名字、語音、開桌、桌號入座 |
| `install` | 加到主畫面教學（iOS 分享流程／Android 安裝鈕） |
| `room` | 房間等人：座位、規則、加入電腦、開始抽位 |
| `wash` | 洗牌：搓牌／捏牌／拍桌、倒數、洗好了砌牌、洗勻度 |
| `play` | 打牌：四家名牌、吃碰槓胡過、聽牌提示、離桌、桌號、圈風、麥克風、設定 |
| `settings` | 設定面板：聲音、麥克風、自動理牌、自動代打、自動等胡、自動代搓 |
| `score` | 點名牌後的正負點數，或一局結束的結算 |

目前版本裡，**自動代打／自動等胡／自動代搓** 放在「設定」面板，不在牌桌兩側。手機設定面板一屏放不下全部內容，設定畫板會捲到「對局輔助」，方便改自動理牌、自動代打、自動等胡。畫面與聲音在同一面板上方。洗牌畫板上看得到倒數與「洗好了，砌牌」。

## 圖層怎麼命名

由下而上：

1. `BG_table`：3D 牌桌 PNG（鎖定、不要改成向量）
2. `HUD`：所有介面元件。群組 id 對應程式裡的 `#id` 或 class
3. `GUIDE_grid`：8 pt 格線
4. `GUIDE_keepout`：牌桌與手牌的保留區，HUD 不要長期蓋住
5. `GUIDE_safearea`：安全區。綠虛線內才是穩妥擺放範圍；紅半透明是瀏海、狀態列、Home Indicator 可能擋住的地方
6. `GUIDE_device`：機身圓角、Dynamic Island／狀態列、Home Indicator

`GUIDE_*` 是給你對位用的，請鎖定，交回時可隱藏或刪除，不要畫進最終視覺。

安全區數字：

- iPhone 橫式：左右約 59 pt，底部約 21 pt
- iPhone 直向：頂部約 59 pt，底部約 34 pt
- Android：狀態列 24 dp，底部手勢列 24 dp

## 你可以改什麼

可以改：

- 按鈕外形、顏色、圓角、字級、間距
- 名牌、提示條、設定面板、結算卡
- 大廳與「加到主畫面」教學的排版
- 文字內容（請保持繁體中文）

請不要改、或改了也無法直接變回 3D 的：

- `BG_table` 裡的牌桌、牌墩、手牌透視
- 導引層的機身尺寸（除非你要換裝置）

陰影在稿裡是用偏移色塊近似 CSS `box-shadow`，方便 Illustrator 讀取。設定裡「自動代打off」目前是深底深字，稿中改成淺色字，方便你看見並修改。

## 改完怎麼交回

請任選一種，並**保留圖層／群組名稱**：

1. 交回 SVG（建議，文字仍可改）
2. 交回 PDF（請勿把文字轉外框）
3. 若只能交截圖，請附每個元件的 x、y、寬、高、字級、色碼

不要重新命名 `leave`、`copy`、`tingbtn` 這類 id。我們會依名稱對回程式。

## HUD 對照表

| 元件 | CSS / DOM | 說明 |
| --- | --- | --- |
| 大廳底板 | `#lobby` | 酒紅面板；橫式在左側 |
| 標題 | `#lobby h1` | Noto Serif TC |
| 名字 / 語音 | `#name` `#voice` | 輸入與選單 |
| 開一桌 / 入座 | `#open` `#join` | 主按鈕是象牙牌面＋玉色厚度 |
| 安裝提示 | `#pwa` `#pwainstall` `#pwaios` `#pwahide` | 加到主畫面教學 |
| 離桌 | `#leave` | 頂列左側 |
| 桌號 | `#copy` `#rc` | 顯示四位桌號 |
| 圈風 | `#infob` | 例如「東風圈 南家莊」 |
| 洗牌倒數 | `#washcd` | 洗牌剩餘秒數 |
| 麥克風 | `#mic` | 麥克風關／開 |
| 設定 | `#snd` `#sndpanel` | 設定面板 |
| 房間座位 | `#panel` `#pseats` `.ps` | 等人時的四家 |
| 規則 / 電腦 / 準備 | `#rule` `#bot` `#ready` | 房間主按鈕 |
| 洗牌手勢 | `#tools` | 搓牌、捏牌、拍桌 |
| 洗好了 | `#ready` | 洗牌階段文字為「洗好了，砌牌」 |
| 洗勻度 | `#meter` `#mixbar` `#mixt` | 右側或底部 |
| 自動代搓 | `#autob` | 在設定「對局輔助」 |
| 名牌 | `#seats .seat` `#seat0`… | 頭像、名字、風位、分數、莊印 |
| 吃碰槓胡過 | `#acts .tile` | 打牌宣告鈕；胡是紅底 |
| 聽 | `#tingbtn` `#tingpill` `#tingwait` | 聽牌提示 |
| 自動代打 | `#playauto` | 在設定「對局輔助」，文字為自動代打off/on |
| 自動等胡 | `#autowait` | 在設定「對局輔助」的開關 |
| 自動理牌 | `#sortb` | 在設定內 |
| 點數卡 | `#scorepop` | 點名牌後出現 |
| 結算 | `#res` | 一局結束 |

色票（與程式 `:root` 相同）：

| 名稱 | 色碼 |
| --- | --- |
| 背景 | `#240b13` |
| 桌布紅 | `#8a2233` |
| 文字 | `#fff6e6` |
| 次文字 | `#e3bfb4` |
| 牌面象牙 | `#fbf3df` |
| 牌面字 | `#3a0f1a` |
| 玉色 | `#1c8a62` / `#0f5f43` |
| 強調金 | `#ffd86b` |
| 胡／聽紅 | `#c4212d` / `#c8202e` |

## 資料夾

- `mahjong-ui-kit.svg` / `mahjong-ui-kit.pdf`：全部畫板直向排列的主檔
- `screens/`：單一畫面 SVG（請與 `tables/` 放在一起，底圖用相對路徑）
- `pdf/`：單一畫面 PDF
- `tables/`：3D 牌桌 PNG 與擷取用的座標 JSON
- `previews/`：實機截圖與 SVG 轉出的預覽
- `scripts/`：重新擷取與產出用，設計師可忽略

重產：先在專案根目錄 `PORT=3000 MJ_FAST=1 node server.js`，再執行 `node design/ui-kit/scripts/capture.mjs`、`node design/ui-kit/scripts/build-svg.mjs`、`node design/ui-kit/scripts/export-pdf.mjs`、`node design/ui-kit/scripts/render-previews.mjs`。打牌畫板會同時畫出吃、碰、槓、胡、過，方便逐顆修改。
