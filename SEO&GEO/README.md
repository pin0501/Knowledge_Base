# SEO/GEO 前端實戰教材

這是一套給「想掌握現代搜尋流量，但前端 HTML/DOM 基礎還不穩」的系統化教材。核心原則很簡單：每個 SEO/GEO 策略都必須落回 Django Template 會輸出的前端位置，知道它寫在 `<head>`、`<body>`、語意標籤、連結、渲染輸出，或 JSON-LD 裡。

## 學習路線

1. 先理解機器眼中的網頁：HTML 不是畫面，而是一棵 DOM Tree。
2. 再學傳統 SEO：title、description、canonical、語意化 HTML、連結與媒體。
3. 接著學 GEO：讓 AI 搜尋與答案引擎更容易抽取、驗證與引用你的內容。
4. 最後學渲染陷阱：Django server-rendered templates、cache、HTMX 局部更新、JavaScript 載入與可爬取性。

## 章節資料夾

```text
01_機器眼中的網頁/
02_傳統SEO與語意化結構/
03_GEO與機器可讀資料/
04_渲染機制與陷阱/
99_總複習與檢查清單/
```

每章都包含：

```text
# 章節標題

## 本章目標
## 先懂觀念
## 它對應到前端程式碼哪裡
## 正確 Django Template / JSON-LD 範例
## 常見錯誤
## Code Review 挑戰
## 參考解答
## 本章檢查清單
```

## 實作原則

- 不把 SEO 當成外掛設定，而是當成 HTML 資訊架構。
- 不把 GEO 當成保證被 AI 引用的魔法，而是讓內容更可爬、可索引、可抽取、可驗證。
- JSON-LD 內容必須與頁面可見文字一致，不能用結構化資料標記不存在或誇大的資訊。
- 重要內容應優先出現在初始 HTML 或伺服器可輸出的 HTML 中，不要只藏在使用者互動後才出現的 JavaScript 狀態裡。
- Django view 負責整理 context 與序列化 JSON-LD；template 用 `{% block %}` 覆寫 metadata，並用 `{{ json_ld|safe }}` 輸出後端產生的 JSON。
- HTMX 只能作為互動增強；`hx-get` 指向的 URL 也必須能用一般 GET 回傳完整頁，並用 `hx-push-url` 維護網址。

## 官方參考

- Google Search Central: [SEO Starter Guide](https://developers.google.com/search/docs/fundamentals/seo-starter-guide)
- Google Search Central: [Intro to structured data](https://developers.google.com/search/docs/appearance/structured-data/intro-structured-data)
- Google Search Central: [JavaScript SEO basics](https://developers.google.com/search/docs/crawling-indexing/javascript/javascript-seo-basics)
- Google Search Central: [AI features and your website](https://developers.google.com/search/docs/appearance/ai-features)
- Schema.org: [Getting started](https://schema.org/docs/gs.html)
- Schema.org: [EducationalOrganization](https://schema.org/EducationalOrganization), [Dataset](https://schema.org/Dataset), [SoftwareApplication](https://schema.org/SoftwareApplication), [FinancialProduct](https://schema.org/FinancialProduct)
- HTMX: [hx-get](https://htmx.org/attributes/hx-get/), [hx-push-url](https://htmx.org/attributes/hx-push-url/), [request headers](https://htmx.org/reference/#request_headers)
- OpenAI Platform: [Overview of OpenAI Crawlers](https://developers.openai.com/api/docs/bots)
- Bing Webmaster Blog: [AI Performance in Bing Webmaster Tools Public Preview](https://blogs.bing.com/webmaster/February-2026-284b440771373a5a245425a5d31a8ad6/Introducing-AI-Performance-in-Bing-Webmaster-Tools-Public-Preview)
