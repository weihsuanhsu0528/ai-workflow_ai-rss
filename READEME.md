# AiFlow_AI-RSS

透過 [Google Apps Script](https://script.google.com/home) 抓取 RSS 資訊來源，呼叫 Gemini API（目前設定為 `gemini-3.5-flash-lite`）篩選並彙整有價值的 AI 技術情報（如最新 AI 應用、開源專案、模型更新或實用工具），再以 HTML 格式寄送摘要通知並記錄已處理網址的自動化腳本。

## 專案資訊

- **專案名稱**：`AiFlow_AI-RSS`
- **主要檔案**：`ai-rss.gs`
- **主要進入點函式**：`dailyAiNewsDigest`
- **Script ID**：`11cc9zb3ZEeHaflmdaKixczGLA9WIoxEpCeEAmT4JweC74Bp8P0kzHYAQ`

## 核心用途與運作流程

1. **蒐集 RSS 資訊**：讀取設定的 RSS 來源（例如 Google 快訊）文章標題、連結與摘要。
2. **比對去重紀錄**：查詢已寄送過的網址紀錄，過濾重複內容，避免反覆推播相同資訊。
3. **AI 篩選與摘要**：將文章整理為提示詞送交 Gemini API（`gemini-3.5-flash-lite`），過濾廣告或無實質內容，若無符合條件的資訊則回傳 `NO_VALID_NEWS`；若有值得分享的內容，則輸出包含「解決痛點」與「適用場景」的繁體中文 HTML 片段。
4. **發送通知與更新紀錄**：寄出情報摘要信件，並更新已寄送紀錄。

## 相關設定

### 1. 指令碼屬性（Script Properties）
於 Apps Script 專案的「專案設定 → 指令碼屬性」中設定敏感或環境相關參數（避免寫死在程式碼中）：

| 屬性名稱 | 說明 |
| :--- | :--- |
| `GEMINI_API_KEY` | Google Gemini API 金鑰 |
| `SHEET_ID` | 用於存放已寄送網址紀錄的 Google 試算表 ID（若改由 Script Properties 管理） |
| `RECIPIENT_EMAIL` | 接收摘要信件的收件者信箱（若改由 Script Properties 管理） |

### 2. 程式碼常數與參數（`ai-rss.gs`）

| 項目 | 說明 |
| :--- | :--- |
| `model` | 呼叫 Gemini `generateContent` API 所使用的模型（目前為 `gemini-3.5-flash-lite`） |
| `RSS_URLS` | 來源 RSS 網址清單（可填入一或多個 Google 快訊或媒體 RSS Feed） |
| `SHEET_NAME` | 存放已寄送紀錄的工作表名稱（例如 `queriedUrls`） |
| `MAX_SENT_URLS` | 保留已寄送網址的上限筆數（例如 `200`） |

## 如何套用到你的環境

### 步驟一：建立或開啟 Apps Script 專案
1. 前往 [Google Apps Script](https://script.google.com/home) 建立新專案（或開啟既有專案 `AiFlow_AI-RSS`）。
2. 在左側「檔案」建立或編輯 `ai-rss.gs`，貼上完整程式碼後按儲存。

### 步驟二：設定指令碼屬性
1. 點擊左側選單的 **專案設定**（齒輪圖示）。
2. 在「指令碼屬性」區段新增 `GEMINI_API_KEY`（以及 `SHEET_ID`、`RECIPIENT_EMAIL`，視程式讀取方式而定）並儲存。

### 步驟三：手動測試執行
1. 回到左側 **編輯器**，在上方函式選單選擇 `dailyAiNewsDigest`。
2. 點擊 **執行**，首次執行時依畫面提示完成 Google 帳號與權限授權。
3. 點擊 **執行記錄** 確認 API 回應狀態、摘要輸出與是否有例外錯誤。

### 步驟四：設定排程觸發條件（自動化）
1. 點擊左側選單的 **觸發條件**（鬧鐘圖示）→ **新增觸發條件**。
2. 選擇要執行的函式（如 `dailyAiNewsDigest`）。
3. 事件來源選擇 **時間驅動**，依需求設定每日或定時執行頻率並儲存。