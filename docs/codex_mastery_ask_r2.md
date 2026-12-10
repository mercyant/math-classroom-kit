# Codex CLI 第 2 輪複審請求（個人化線上精熟評量 Phase 1）

本次為 **第 2 輪驗收審核**（上限 3 輪），請以繁體中文（zh-TW）、唯讀模式重點檢查我們針對第 1 輪所有 `(A)` 擋點與相鄰介面的修復是否確實到位、有無引入新問題，並嚴格區分：
- **(A) 擋點（必修）**：安全性／資料正確性／核心流程重大缺陷（若已全數解除，請明確寫「無 A 擋點」）。
- **(B) 不擋的改善建議**。

注意：本任務範圍僅限本機 D1 與測試驗證，**刻意未連線遠端 D1 或部署 Cloudflare 正式環境**。

---

## 一、第 1 輪審查全文（前輪回顧）

```text
**有 A 擋點。暫緩合併與進入 Phase 2。** 前三項風險最大。路徑以 `math-classroom-kit/` 為基準。

**(A) 擋點（必修）**

1. **護照越權**｜`worker/mastery.ts:724–749,1027–1049`：課堂未啟用個人識別碼時，可冒用座號領護照。教師端也只驗角色。改以班級 ID 綁定名冊，領取須通過個人驗證，教師查寫須核對班級擁有者。
2. **交卷前洩題**｜`scripts/mastery-seed.mjs:284,343,386`：841 題把完整詳解當提示。`worker/mastery.ts:841–872` 未核對派題，提示旗標由前端提供。伺服器應核對派題、記錄提示，只在交卷後提供詳解。
3. **進度失真**｜`worker/mastery.ts:883–967,1385–1449`：併發可漏計，重送會重算。以派題 ID／匯入來源鍵去重，核對任務歸屬，原子更新證據與進度。
4. **憑證與個資**｜`migrations/0004_mastery.sql:66`：本機實存 60 筆明碼護照。改為只存雜湊，發卡時一次輸出。`worker/mastery.ts:124–150,934` 的根式錯答可儲存任意文字，應只存驗證過的算式。
5. **技能與計分**｜`scripts/mastery-seed.mjs:681–688` 把「分母有理化」歸入畢氏定理，須按題號覆核並重建關聯。`worker/mastery.ts:263` 看提示答對可從 90 降至 75，應保留原分數下限。
6. **預設 E2E 缺資料**｜`playwright.config.ts:23` 未載入精熟資料，`tests/e2e/mastery.spec.ts:34` 卻要求有 815。用合成資料初始化獨立測試庫。

**(B) 不擋的改善建議**

讓 E2E 固定測到數值鍵盤，並用實機掃描匯出的護照 PDF。

唯讀核對本機 D1，209 題數值題的標準答案均判對，含 0。型別檢查通過。本輪未重跑 E2E 或連線遠端。
```

---

## 二、第 1 輪各擋點修復對照表（均以 `math-classroom-kit/` 為基準）

1. **護照越權（`/me` 個人識別碼門檻 + `owner_id`／`class_id` 隔離）**
   - `worker/app.ts:1470` 與 `worker/workshop.ts:48`：`/api/practice/_whoami` 與 `WorkshopWho` 回傳 `requireCode: !!cl.classroom.requireCode`。
   - `worker/mastery.ts:344,1084`：`/api/mastery/me*` 強制驗證 `who.classroom.requireCode === true`，並比對 `class_id` + `seat`（或 `class_id` 未綁時依班主任 `owner_id` 綁定後查詢）。未啟用個人識別碼之班級一律回 `403`（`studentWaiting` 入口卡片也相應隱藏）。
   - `worker/mastery.ts:1149,1187,1269,1337,1386,1427,1472,1524`：所有 `/api/mastery/teacher/*` 路由（總覽、學生明細、匯出護照卡、開班建檔、重發、派任務包、匯入證據）全面強制 `owner_id = user.id` 隔離；`provision` 另驗證 `who.classes` 屬於該老師才允許建檔，且防止跨師搶佔同名班級。
2. **交卷前洩題（純方向性提示 + 派題綁定 + 伺服器端 `hint_count`）**
   - `scripts/mastery-seed.mjs:74,291,350,394,757`：移除把完整 `explanation` / `solution` 放進 `steps_json` 的寫法，改用 `hintStepsFor(skillId, topic)`，僅結合技能救命口訣 `tip_md` 與方向性步驟提示，完全不洩漏計算過程或數值答案。
   - `migrations/0004_mastery.sql:76`：新增 `mastery_deliveries`（含 `deliveryId, student_key, item_id, skill_id, pack_id, hint_count, served_at, answered_at`）。
   - `worker/mastery.ts:489,779–817,850`：`GET /next` 建立 `deliveryId`；`POST /hint` 驗證 `deliveryId` 且未交卷後原子累加伺服器端 `hint_count`；`POST /answer` 核對 `deliveryId` 與 `itemId`/`skillId`/`packId` 綁定，且直接以伺服器端 `Number(dlv.hint_count ?? 0) > 0` 與 `served_at` 計算 `hintUsed` / `elapsedMs`，忽略前端偽造值。
3. **進度失真（交卷原子鎖 + 任務包歸屬 + 證據去重）**
   - `worker/mastery.ts:819–828,855–862`：若帶 `packId` 則先核對該題／技能屬於該名學生的開放任務包；非 `needsSimplify` 時執行 `UPDATE mastery_deliveries SET answered_at = ? WHERE id = ? AND student_key = ? AND answered_at IS NULL`，檢查 `changes === 1`，併發或重送一律回 `409 Conflict`。
   - `migrations/0004_mastery.sql:106` & `worker/mastery.ts:1535`：新增唯一索引 `mastery_evidence_import_dedup`（`student_key, source, source_ref, skill_id` 條件式部分索引），`/teacher/import-evidence` 改採 `INSERT OR IGNORE` 並計入 `deduped`，防止重複匯入灌水；`src/mastery.ts` 已同步傳送 `deliveryId`。
4. **憑證與個資（零明碼 DB + 數學字元白名單）**
   - `migrations/0004_mastery.sql:58`：移除 `mastery_students.pass_token` 欄位，DB 僅存 `token_hash`（SHA-256）與 `token_version`。
   - `worker/mastery.ts:1337–1356,1427–1445` & `src/mastery.ts`：教師總覽與個人明細不回傳明文 token；重發護照卡（`POST /teacher/cards/issue` 或個人 `/rotate`）當下產生 128-bit 新隨機 token、即時覆寫 `token_hash` 作廢舊卡、並於回應一次性交給教師下載無姓名 PDF（前端加入確認視窗）。`scripts/mastery-seed.mjs:857` 亦配合改為只存雜湊，匯出全班紙本卡後即不留明文於 D1。
   - `worker/mastery.ts:100,130,160,183`：`radical` / `number` / `exact` 作答先經 `sanitizeMathAnswer()` 或嚴格數學算式字元白名單驗證（並擋除中文字元），防止學生在填空欄輸入姓名或任意文字寫入 DB。
5. **技能映射與計分保底**
   - `scripts/mastery-seed.mjs:219,738`：修正 `809` 題庫章節對應，優先依 `section` / `topic` / `codes` 判斷，不再因 `chapter` 含 `"畢氏定理"` 而把 `2-2` 根式與有理化題誤歸 `G8-2-3-*`。本機 D1 重建後抽查確認 `bank_809` 內 21 題根式／有理化歸入 `G8-2-2-01`（另有 `G8-2-2-02` 1 題、`G8-2-2-03` 1 題），`G8-2-3-*` 10 題全數為畢氏定理與距離應用題（其中 2 題 `source_ref` 為 `HL112T2-10`、`HL112T2-25` 含字元 `T2-` 而已）。
   - `worker/mastery.ts:270`：看提示答對時分數改為 `Math.max(prev.masteryScore, Math.min(75, prev.masteryScore + 8))`，保留高分生既有分數下限、不倒扣，且不增加無提示連對 `streak`。
6. **預設 E2E 獨立合成資料＋確定性數值小鍵盤路徑**
   - `scripts/mastery-seed.mjs:36,412` 新增 `--fixture` 模式（`E2EM801` 3 位學生，且 `01` 號任務包固定塞入 `numeric` 根式填空題）；`scripts/dev.mjs` 與 `playwright.config.ts` 預設 `MCK_MASTERY_SEED = fixture`。
   - `tests/e2e/mastery.spec.ts:70–80` 已移除第 1 輪 `(B)` 提及的 `if/else` 分支，改為直接斷言點擊 `ms-hint` 與數學鍵盤 `ms-key-√` + `ms-num-input` + `ms-submit-num`。

---

## 三、最新實測結果（皆在最後一次改檔後重跑）

1. **`node scripts/mastery-seed.mjs --check`**（改後驗證）：
   `✓ 資料盤點完成：技能 20 個｜題目 841 題（課後檢核 570、作業數值填空 209 跳過 584、個人化母題庫 62）｜學生 60 人｜證據 2631 筆｜初始狀態 830 筆｜任務包 60 份`
2. **`npm run check`**（包含 `npm run lessons` 86 份課程 0 錯、`tsc --noEmit`、`node --test tests/*.test.mjs`、`vite build`）：
   - `tests 258｜pass 258｜fail 0｜skipped 0`（含 `tests/mastery.test.mjs` 全數 5 項新增防禦測試）
   - `vite build` 成功（`✓ built in 1.50s`）
3. **本機 D1 重置＋重跑 `0004_mastery.sql`＋`mastery-seed.mjs --local --export-cards`**：
   - `✓ 已寫入 D1（local）：SQL 5389 筆（含關聯 809 B3 題圖 53 題）`
   - `PRAGMA table_info(mastery_students)` 確認 60 筆學生且已無 `pass_token` 欄位；`mastery_deliveries` 資料表已就緒；`護照連結對照表_無姓名.csv` 共 61 行（含表頭 1 行＋60 位學生，無姓名欄位）。
4. **Playwright E2E (`tests/e2e/mastery.spec.ts` ＋ `tests/e2e/workshop.spec.ts`)**：
   - `npx playwright test tests/e2e/mastery.spec.ts tests/e2e/workshop.spec.ts`（預設 `MCK_MASTERY_SEED=fixture`、`PW_CHANNEL=msedge`、`MCK_PORT=8789`）：`3 passed (36.7s)`。
5. **規格文件同步**：已更新 `專案文件/個人化線上精熟評量系統規劃_v1.md`（8 張表、無明文 token、`requireCode` 門檻、`mastery_deliveries` 與 `owner_id` 隔離）。

請依目前 workspace 實際檔案做唯讀複審，檢驗上述 6 項 `(A)` 擋點與周邊介面（含 `worker/mastery.ts`、`worker/app.ts`、`worker/workshop.ts`、`migrations/0004_mastery.sql`、`scripts/mastery-seed.mjs`、`src/mastery.ts`、`src/main.ts`、`tests/mastery.test.mjs`、`tests/e2e/mastery.spec.ts`）。
