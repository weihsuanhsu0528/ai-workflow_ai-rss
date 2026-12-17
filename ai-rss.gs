// ================= 設定區 =================
// 從專案設定的「指令碼屬性」安全讀取 API Key
const GEMINI_API_KEY = PropertiesService.getScriptProperties().getProperty("GEMINI_API_KEY");
const RECIPIENT_EMAIL = Session.getEffectiveUser().getEmail(); // 取得執行者帳號

// 可放入多個 Google 快訊 RSS 網址，或科技媒體 RSS（如 TechCrunch AI、Hacker News 等）
const RSS_URLS = [
  "https://www.google.com/alerts/feeds/02000065992587433420/15269605236109164189"
];

// === 已寄送網址儲存設定（改存 Google 試算表，並限制保留最新 200 筆）===
const SHEET_ID = PropertiesService.getScriptProperties().getProperty("SHEET_ID"); // 網址列 /d/ 後面那串英數字
const SHEET_NAME = 'queriedUrls';          // 存放紀錄的工作表名稱
const MAX_SENT_URLS = 200; // 與您原本設定一致：保留最新 200 筆

// ==========================================
/**
 * 取得（或自動建立）存放 SENT_URLS 的工作表
 */
function getSentUrlsSheet_() {
  const ss = SpreadsheetApp.openById(SHEET_ID);
  let sheet = ss.getSheetByName(SHEET_NAME);

  if (!sheet) {
    sheet = ss.insertSheet(SHEET_NAME);
    // 建立標題列：A欄為網址，B欄為記錄時間
    sheet.appendRow(['URL', 'SavedAt']);
    sheet.setFrozenRows(1);
  }
  return sheet;
}

/**
 * 讀取目前試算表中所有已記錄的網址（回傳 Set 方便快速比對）
 */
function getSentUrlsSet_() {
  const sheet = getSentUrlsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return new Set();
  }

  // 只讀取 A 欄（第 2 列到最後一列）
  const values = sheet.getRange(2, 1, lastRow - 1, 1).getValues();
  const urlSet = new Set();

  values.forEach((row) => {
    const url = row[0];
    if (url) {
      urlSet.add(String(url).trim());
    }
  });

  return urlSet;
}

/**
 * 批次儲存多筆尚未記錄的新網址到試算表
 * @param {string[]} newUrls - 要記錄的新網址陣列
 */
function saveNewSentUrlsToSheet(newUrls) {
  if (!Array.isArray(newUrls) || newUrls.length === 0) return;

  const sheet = getSentUrlsSheet_();
  const existingSet = getSentUrlsSet_();
  const now = new Date();
  const rowsToAppend = [];

  newUrls.forEach((rawUrl) => {
    const url = rawUrl ? String(rawUrl).trim() : '';
    if (url && !existingSet.has(url)) {
      rowsToAppend.push([url, now]);
      existingSet.add(url);
    }
  });

  if (rowsToAppend.length > 0) {
    const startRow = sheet.getLastRow() + 1;
    sheet.getRange(startRow, 1, rowsToAppend.length, 2).setValues(rowsToAppend);
  }
}

function dailyAiNewsDigest() {
  if (!GEMINI_API_KEY) {
      throw new Error("找不到 GEMINI_API_KEY，請先至「專案設定 > 指令碼屬性」中設定！");
    }
  // 1. 抓取過去 24 小時內的文章，並自動排除「歷史已寄送過」的網址
  const newArticles = fetchUnseenRssItems(RSS_URLS, 24);
  
  // 【防呆第一關】沒有任何新網址，直接結束（不耗費 API 額度、不寄信）
  if (newArticles.length === 0) {
    Logger.log("偵測結果：無任何未讀新資訊，流程自動中止。");
    return;
  }

  // 2. 請 Gemini 過濾廣告並產生摘要
  const summaryHtml = summarizeWithGemini(newArticles);
  
  // 【防呆第二關】若 AI 判斷全數為廣告或無價值新聞，回傳 NO_NEWS，同樣不寄信
  if (!summaryHtml || summaryHtml.includes("NO_VALID_NEWS")) {
    Logger.log("偵測結果：雖有新文章，但經 AI 過濾後無具備價值的 AI 情報，不發送郵件。");
    return;
  }

  // 3. 確認有實質內容才寄出郵件，並將這次的文章網址存入「已讀記憶庫」
  const today = Utilities.formatDate(new Date(), "Asia/Taipei", "yyyy/MM/dd");
  GmailApp.sendEmail(RECIPIENT_EMAIL, `🤖 每日 AI 情報精選 (${today})`, "", {
    htmlBody: summaryHtml
  });
  
  saveSentUrls(newArticles.map(a => a.link));
  Logger.log("郵件發送成功！共彙整 " + newArticles.length + " 則新資訊。");
}

// 抓取 RSS 並比對歷史紀錄，只留下真正沒看過的新文章
function fetchUnseenRssItems(urls = RSS_URLS, hoursLimit = 24) {
  const cutoffTime = new Date(Date.now() - hoursLimit * 60 * 60 * 1000);
  const sentUrls = getSentUrls();
  const articles = [];

  urls.forEach(url => {
    if (!url || !url.startsWith("http")) return;
    try {
      const response = UrlFetchApp.fetch(url, {
        muteHttpExceptions: true,
        headers: { "User-Agent": "Mozilla/5.0 (compatible; GoogleAppsScript)" }
      });
      const code = response.getResponseCode();
      if (code !== 200) {
        Logger.log(`抓取失敗 [${code}]: ${url}`);
        return;
      }

      const xml = XmlService.parse(response.getContentText());
      const root = xml.getRootElement();
      const ns = root.getNamespace();

      // 情況 A：Atom 格式 (<entry>)
      const entries = root.getChildren("entry", ns);
      if (entries.length > 0) {
        Logger.log(`成功解析 Atom (${entries.length} 筆): ${url}`);
        entries.forEach(entry => {
          const updatedStr = entry.getChildText("updated", ns) || entry.getChildText("published", ns);
          const pubDate = updatedStr ? new Date(updatedStr) : new Date();
          const title = entry.getChildText("title", ns);
          const linkEl = entry.getChild("link", ns);
          const link = linkEl ? linkEl.getAttribute("href").getValue() : "";

          if (pubDate >= cutoffTime && link && !sentUrls.includes(link)) {
            articles.push({ title, link, pubDate });
          }
        });
        return;
      }

      // 情況 B：RSS 2.0 格式 (<channel> -> <item>)
      const channel = root.getChild("channel");
      if (channel) {
        const items = channel.getChildren("item");
        Logger.log(`成功解析 RSS 2.0 (${items.length} 筆): ${url}`);
        items.forEach(item => {
          const pubDateStr = item.getChildText("pubDate");
          const pubDate = pubDateStr ? new Date(pubDateStr) : new Date();
          const title = item.getChildText("title");
          const link = item.getChildText("link");

          if (pubDate >= cutoffTime && link && !sentUrls.includes(link)) {
            articles.push({ title, link, pubDate });
          }
        });
      }
    } catch (e) {
      Logger.log(`解析錯誤 (${url}): ${e.message}`);
    }
  });

  return articles;
}

function cleanGoogleAlertUrl(url) {
  const match = url.match(/[?&]url=([^&]+)/);
  return match ? decodeURIComponent(match[1]) : url;
}

// 讀取已寄送過的網址陣列
function getSentUrls() {
  const sheet = getSentUrlsSheet_();
  const lastRow = sheet.getLastRow();
  if (lastRow <= 1) {
    return [];
  }

  return sheet
    .getRange(2, 1, lastRow - 1, 1)
    .getValues()
    .map((row) => (row[0] ? String(row[0]).trim() : ''))
    .filter(Boolean);
}

/**
 * 儲存新網址並限制只保留最新 MAX_SENT_URLS 筆（相容原本 saveSentUrls(newUrls) 介面）
 */
function saveSentUrls(newUrls) {
  if (!Array.isArray(newUrls) || newUrls.length === 0) return;

  const existing = getSentUrls();
  const cleanedNewUrls = newUrls
    .map((u) => (u ? String(u).trim() : ''))
    .filter(Boolean);

  // 去重並保留最新 MAX_SENT_URLS（200）筆
  const updated = [...new Set([...existing, ...cleanedNewUrls])].slice(-MAX_SENT_URLS);

  const sheet = getSentUrlsSheet_();
  const now = new Date();
  const rows = updated.map((url) => [url, now]);

  // 清空舊資料列（保留第 1 列標題）後一次寫入最新 200 筆
  const lastRow = sheet.getLastRow();
  if (lastRow > 1) {
    sheet.getRange(2, 1, lastRow - 1, 2).clearContent();
  }
  if (rows.length > 0) {
    sheet.getRange(2, 1, rows.length, 2).setValues(rows);
  }
}

// 呼叫 Gemini API 進行過濾與摘要
function summarizeWithGemini(articles) {
  const model = "gemini-3.5-flash-lite";
  const apiUrl = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;

  const articlesText = articles.map((a, idx) =>
    `[${idx + 1}] 標題: ${a.title}\n連結: ${a.link}\n摘要: ${a.snippet}`
  ).join("\n\n");

  const prompt = `你是一位專業的 AI 技術情報分析師。請閱讀以下蒐集到的 AI 資訊，執行以下任務：
1. 剔除重複報導、純廣告或無實質內容的資訊。
2. 篩選出最具價值的「最新 AI 應用、開源專案、模型更新或實用工具」。
3. 【重要規則】如果過濾後「完全沒有」具備實質價值的 AI 資訊，請只回覆 NO_VALID_NEWS 這組英文代碼，不要輸出任何其他文字。
4. 若有值得分享的資訊，請使用繁體中文，直接輸出乾淨的 HTML 程式碼（不要包含 \`\`\`html 標記）：
   - <h3><a href="原始連結">工具或技術名稱（繁體中文簡述）</a></h3>
   - <ul><li><b>解決痛點：</b>...</li><li><b>適用場景：</b>...</li></ul>

以下是原始資料：
${articlesText}`;

  const payload = {
    contents: [{ parts: [{ text: prompt }] }],
  };

  const options = {
    method: "post",
    contentType: "application/json",
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };

  try {
    const response = UrlFetchApp.fetch(apiUrl, options);
    const code = response.getResponseCode();
    const rawText = response.getContentText();

    if (code !== 200) {
      Logger.log(`Gemini API 回應異常 [${code}]: ${rawText}`);
      return null;
    }

    const data = JSON.parse(rawText);
    const resultText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    return resultText;
  } catch (e) {
    Logger.log(`呼叫 Gemini API 發生例外: ${e.message}`);
    return null;
  }
}
