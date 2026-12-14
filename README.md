# 資料空間連接器 測試環境（第一步：可試用版）

給數發部資料創新司承辦科與 TTC 承辦人試用的網站。介面依 116 年「資料空間連接器」目標設計，瀏覽器登入即可操作，不需安裝。

## 串接 TCC Data Space V1.1（週五 Demo 版）

兩個網站共用一台主機、一個程式，依網址分開：

| 網站 | 網址 | 誰登入 |
|---|---|---|
| 景翊科技｜資料提供方連接器 | `https://provider.<DOMAIN>` | `jingyi`、試用帳號 |
| 運點科技｜資料使用方連接器 | `https://consumer.<DOMAIN>` | `yundian`、試用帳號 |

試用帳號（moda01–04、ttc01–03）兩個網站都能登入：在提供方網站代表景翊科技，在使用方網站代表運點科技。

- 使用方網站的「我的合約」會向 `TCC_CONSUMER_URL/contracts` 同步生效中的合約（例如 CT-920009），每 5 分鐘一次；不在清單上的合約會顯示「已終止」，取用時被拒絕（403）。
- 按「取得資料」由伺服器端呼叫 `POST /exchange`（對方未開放 CORS，瀏覽器不能直接呼叫）。成功條件：`live`、`state = SUCCEEDED`、`audit = MATCHED`，且本機重算 `raw` 的 SHA-256 與回傳的 `sha256` 一致。資料原樣存成 `tms_events_YYYYMMDD_HHMMSS.json`，可預覽與下載。
- 同一時間只送一筆交換；BUSY、CENTER_REJECTED、EXCHANGE_UNCERTAIN、逾時都不自動重送。
- 提供方網站只對 `TCC_PROVIDER_URL` 做健康檢查（文件中提供方對外只開放健康檢查）；傳輸紀錄與稽核結果來自使用方網站的交換。
- 「國道路段即時車速（示範）」是示範資料，用來體驗申請與核准流程。

## 這一版做到什麼

| 項目 | 狀態 |
|---|---|
| 登入、帳號、密碼變更、營運者重設密碼與停用帳號 | 真實運作 |
| 提供方：發布資料到目錄（可選內建來源或上傳 JSON）、待審申請、核准／婉拒、終止合約 | 真實運作 |
| 使用方：搜尋目錄、申請使用、取得資料、看資料、下載檔案 | 真實運作 |
| 營運台（中介層）：總覽、交換紀錄、參與者、帳號管理、清除試用紀錄 | 真實運作 |
| 交換流程：確認合約 → DSP 協商 → EDR → 傳輸 → 指紋稽核 | **由程式模擬**步驟；合約查驗、終止後拒絕、SHA-256 指紋比對是真的計算 |
| 即時交通事件 | 有設定憑證時讀真實來源；沒有設定時使用示範資料（畫面會標示「示範資料」） |

第二步會把模擬的交換流程換成每個組織一個雲端託管的 Eclipse EDC Connector，介面不用重做。

## 部署（一台雲端主機）

需求：Linux 主機 1 vCPU / 2 GB RAM 以上、已安裝 Docker 與 Docker Compose、一個網域名稱指到這台主機、開放 80 和 443 埠。

```sh
cp .env.example .env        # 填入 DOMAIN；即時資料來源有憑證再填
docker compose up -d --build
docker compose exec app cat /data/accounts.csv   # 取得所有測試帳號密碼（只在第一次啟動時產生）
```

Caddy 會自動申請並更新 HTTPS 憑證。開啟 `https://<DOMAIN>` 即可登入。

### 調整組織與帳號

改 `deploy/accounts.json` 後，要清空資料重建才會生效：

```sh
docker compose down && docker volume rm $(basename "$PWD")_appdata && docker compose up -d
```

試用期間若只想清除合約與傳輸紀錄，用營運者帳號登入，在「交換紀錄」按「清除試用紀錄」。

### 即時交通事件來源（`.env`）

三種擇一，都不填就用示範資料：

1. **TMS 事件服務**：`TMS_EVENT_URL`、`TMS_COOKIE`
2. **事故開放資料**：`INCIDENT_JSON_URL`（任何回傳 JSON 陣列的網址）
3. **TDX**：`TDX_CLIENT_ID`、`TDX_CLIENT_SECRET`、`TDX_INCIDENT_URL`

讀取失敗時會自動退回示範資料，試用不會中斷。

## 本機開發

```sh
npm install
npm start            # http://localhost:8080，資料在 ./data
```

需要 Node.js 22.13 以上（使用內建的 node:sqlite，不需另外安裝資料庫）。

## 程式結構

```
server/index.js    API、登入、合約、交換流程模擬
server/db.js       SQLite 資料表
server/seed.js     首次啟動建立組織、資料與帳號
server/sources.js  資料來源轉接（TMS／TDX／開放資料／示範資料）
public/            前端（無框架）
deploy/            帳號設定、Caddy 設定
```

## 安全

- 密碼以 scrypt 雜湊儲存；登入失敗 10 次鎖 10 分鐘；工作階段 12 小時。
- 帳號密碼檔 `accounts.csv` 只存在主機的資料磁碟區，請以安全管道交給試用者，並請試用者登入後變更密碼。
- 這是測試環境，請勿上傳個資或機敏資料。
