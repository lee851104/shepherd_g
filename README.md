---
title: Shepherd Capital Markets Dashboard
emoji: 📈
colorFrom: yellow
colorTo: gray
sdk: docker
app_port: 7860
pinned: false
---

# SHEPHERD CAPITAL MARKETS — MARKET DASHBOARD

復刻自 YouTube 頻道 **Shepherd Capital (`@ShepherdCapital`)** 影片中使用的黑橘色彭博風暗黑投研終端機。

支援三種運行與部署方式：
1. **Hugging Face Spaces (Docker 動態後端版)**：全天候執行 `node server.js`（Port `7860`），支援線上即時查詢**全球任意美股／ETF 代號**並即時運算所有技術與基本面指標。
2. **GitHub Pages (靜態每日自動更新版)**：`https://lee851104.github.io/shepherd_g/`
3. **本機快速啟動 (Windows 零依賴版)**：雙擊 `啟動看盤終端機.bat` 或執行 `node server.js` 開啟 `http://127.0.0.1:8000`。

## 九大核心看盤分頁

1. **MARKETS**：`SPY` / `QQQ` / `IWM` 報價、回撤幅度與交易日數、漲跌家數比、站上 200MA 市場寬度、11 大 GICS 板塊權重與單日貢獻、板塊均線寬度與斜率表。
2. **HEAT MAPS**：S&P 500 成分股互動市值權重熱力圖（`1D` / `1W` / `1M` / `3M` / `YTD` / `1Y`）。
3. **SECTOR ROTATION**：四象限相對輪動圖（RRG：`LEADING` / `WEAKENING` / `LAGGING` / `IMPROVING`）與相對 SPX 強弱走勢。
4. **TECHNICALS**：
   - **Relative Strength Ratio**：任意兩標的相對強弱比值（預設 `XSD / SMH`）+ `60/200 MA` + `MACD (8/17/9)`。
   - **Single-Ticker Technicals**：11 項技術 KPI、K 線/折線圖、均線斜率、`Z-Score vs 200 DMA`、歷史全樣本 **40 日遠期報酬與上漲勝率統計表**。
5. **FIXED INCOME**：美債 14 天期殖利率曲線（最新 / 1週前 / 1月前 / 年初）、`2s10s` 與 `3m10s` 利差斜率、各信評 `OAS` 信用利差、實質利率與通膨預期。
6. **MACRO**：成長與活動、勞動市場、PCE/CPI 通膨 12 個月紅藍熱力表、Fed 市場隱含利率路徑與機率表、`NFCI` 與 `OFR` 金融壓力指數。
7. **VALUATION & QUALITY**：8 大估值倍數、10 大獲利品質指標（含 `ROIC`、`Rule of 40`）與年度/季度 2×2 財務趨勢圖。
8. **FINANCIALS**：損益表、利潤率與成長率明細、資產負債表、現金流量表（含 YoY 變動）。
9. **REL VALUE**：同業 13 欄位橫向對標表（橘底高亮目標股 + 自動計算同業 `MEDIAN` 中位數 + 欄位排序）。
