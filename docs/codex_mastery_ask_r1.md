請獨立審核，不要只是確認。

## 審查任務：個人化線上精熟評量系統（Phase 1）
我們在 `math-classroom-kit/` 實作了個人化線上精熟評量系統（方案 A：擴充既有 Cloudflare D1 `math-classroom-db`，Worker 直接處理 `/api/mastery/*`），並以八年級 `815`、`806`（60 人）二段與 12/04 個人化複習卷實測資料庫進行冷啟動。

### 實際用途與設計邊界
- 雙層免登入 QR：個人護照卡 `/m/<token>`（128-bit token，DB 存 SHA-256 `token_hash`，教師可重發作廢舊卡）＋ 紙本錯題任務包直達 `/m/<token>/pack/<packId>`。
- 作答模式（0 AI 成本）：選擇題 + 數值／最簡根式填空（複用 `shared/expr.ts`）+ 逐條分步提示 + 連錯 2 題自學介入（口訣、先備技能、既有視覺化網站連結）。
- 嚴格零姓名：只用班級代號與座號；尚未部署遠端 Cloudflare 或遠端 D1（全部在本機驗證）。

### 新增／修改檔案清單（請直接唯讀檢閱）
1. `專案文件/個人化線上精熟評量系統規劃_v1.md`（架構規劃）
2. `math-classroom-kit/migrations/0004_mastery.sql`（7 張 `mastery_*` 表，未動 `0001`–`0003`）
3. `math-classroom-kit/shared/types.ts`（新增精熟相關型別）
4. `math-classroom-kit/worker/mastery.ts`（後端 API、判題、5 級狀態機、最小權限讀圖）
5. `math-classroom-kit/worker/index.ts`（掛載 `/api/mastery/*` 與 `/api/mastery/images/` Cache-Control）
6. `math-classroom-kit/content/mastery/skills-g8.json`（八上 2-2～4-1 共 20 個技能）
7. `math-classroom-kit/scripts/mastery-seed.mjs`（匯入 quizzes 570 題 + homework 數值填空 209 題 + 母題庫 62 題 + 809 B3 關聯 + 60 人冷啟動 + 無姓名護照卡 HTML/CSV）
8. `math-classroom-kit/src/mastery.ts`、`math-classroom-kit/src/mastery.css`、`math-classroom-kit/src/main.ts`（師生前端與路由整合）
9. `math-classroom-kit/scripts/dev.mjs`、`math-classroom-kit/tests/mastery.test.mjs`、`math-classroom-kit/tests/e2e/mastery.spec.ts`

### 實測指令與真實結果（皆在本輪修改後跑過）
- `npm run check`（`math-classroom-kit`）：0 錯誤（86 課驗證、0 錯誤；`tsc --noEmit` 0 錯誤；`node --test tests/*.test.mjs` **258/258 通過**（含 `tests/mastery.test.mjs` 5/5）；`vite build` 成功）。
- `npx wrangler d1 migrations apply math-classroom-db --local`：`0004_mastery.sql` 18 句 SQL 成功。
- `node scripts/mastery-seed.mjs --local --export-cards "../考卷/20261204_八年級二段個人化複習卷/個人精熟護照卡"`：技能 20 個、題目 841 題（＋809 B3 關聯 59 題）、學生 60 人、證據 2,631 筆、初始狀態 830 筆、任務包 60 份；已確認輸出 CSV 含 0 姓名。
- `PW_CHANNEL=msedge MCK_MASTERY_SEED=1 MCK_PORT=8789 npx playwright test tests/e2e/mastery.spec.ts`：**1 passed (31.4s)**（實測教師切換 815 班開明細、學生免登入直訪 `/m/<token>` 且靜態資源／KaTeX 字型 0 個 4xx/5xx、作答與提示、換人離開、教師重發 Token 作廢舊卡）。
- 已知未測範圍：數值鍵盤 E2E 未強制測到「必定抽中 `numeric` 題」、教師端匯出護照卡 PDF 按鈕未於 E2E 點擊、既有 E2E 全套件（`workshop.spec.ts` 等）本次未重跑。

### 擋點定義與審查要求
請明確區分 **`(A) 擋點（必修）`** 與 **`(B) 不擋的改善建議`**：
- 什麼算 **(A) 擋點**：
  1. 資安／隱私／洩題漏洞（學生姓名外洩、跨生或未授權存取、交卷前洩漏 `answer`/`solution`/`steps`/`trap`、R2 越權讀圖、XSS / CSP / Origin 繞過）。
  2. D1 SQL 錯誤、併發／冪等錯亂、狀態機或判題錯誤（如把合法 `0` 當空值、錯誤扣連對、HTML 清洗破版或錯題映射錯誤）。
  3. 破壞既有 `math-classroom-kit` 課堂／練功坊／回家作業功能，或違反 `AGENTS.md` / `專案文件/標準試卷包規格_v1.md`。

請回答（800 字以內）：
1. 有沒有 (A) 擋點？若有請逐條指出檔案與行號及具體修法。
2. 最大的 3 個風險或邊界條件（歸入 (A) 或 (B)）。
3. 明確結論：是否可進入下一階段／可否合併？
