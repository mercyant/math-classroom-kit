# Codex CLI 第 3 輪複審請求（個人化線上精熟評量 Phase 1 — 最終輪）

本次為 **第 3 輪（最後一輪上限）驗收審核**，請以繁體中文（zh-TW）、唯讀模式核對我們針對第 2 輪所有 8 項 `(A)` 擋點與 2 項 `(B)` 建議之修復，並嚴格區分：
- **(A) 擋點（必修）**：若皆已確實修復且無新擋點，請明確判定「**無 A 擋點**」。
- **(B) 不擋的改善建議**。

注意：依專案邊界與老師指示，本任務**刻意維持本機驗證，尚未連線遠端 D1 或部署 Cloudflare 正式環境**；紙本 QR 實體相機掃描亦待交由老師於本機／課堂實機操作。

---

## 一、第 2 輪審查全文（前輪回顧）

```text
**第 2 輪有 A 擋點。判定暫緩合併與進入 Phase 2。** 同一張派題的重送已有防護，但不同派題仍可能互相覆寫技能進度。本機也確認了名冊未綁定、提示含正答，以及 809 題庫仍有錯標。

## (A) 擋點（必修）

1. **815、806 的既有護照無法走課堂登入入口，建檔也未完整驗證班級歸屬。** 本機兩班共 60 筆護照的 `class_id` 都是空值。`/me/*` 只接受已綁定的班級 ID，`provision` 遇到既有座號又直接跳過，因此教師與學生即使完成課堂端的識別碼設定，仍無法把這批名冊接上等待室。此外，省略 `classId` 且查無自有班級時，`provision` 仍能建立同名未綁定名冊，後續班名衝突會擋住真正的班級擁有者。應要求可驗證的自有班級，並提供保留既有護照與進度的重綁流程。
2. **部分提示仍在交卷前直接給出正答，提示與交卷也有競態。** 本機 `hw-g8-2-3a-q4-3` 問兩股為 8、15 時的斜邊，第二步提示直接列出 `(8,15,17)`。救急站還會把同一口訣預先顯示在題面，`hint_count` 仍從 0 起算。另方面，交卷使用先前讀到的提示次數，提示端也未檢查更新是否成功，因此同時操作時可能把已領提示的答案算成無提示答對。應移除與題目共用數字的解答型提示，並讓提示紀錄與交卷判定採用同一份一致的派題狀態。
3. **線上交卷仍可能漏計，寫入失敗後也無法重試。** `answered_at` 先獨立寫入，再讀技能快照並批次寫入證據與新狀態。若後面的批次失敗，派題已標成答過，重送只會收到 `409`。兩張不同派題同時交卷也可能讀到同一份舊快照，留下兩筆證據、卻只增加一次作答。應將派題消耗、證據與狀態更新放入同一原子操作，並防止舊快照覆寫新進度。
4. **證據匯入仍可能重算或漏算。** 省略 `sourceRef` 時，系統以當次請求時間產生來源鍵。同批次內同學生、同技能的不同題可能被當成重複，重送同一批卻又會取得新來源鍵。匯入也先逐筆寫證據，最後才更新快照，途中失敗後重跑會略過已寫入的證據，無法補回漏掉的進度。應要求穩定到單筆紀錄的來源鍵，並讓去重與進度更新一起提交。
5. **任務包的完成條件與派題綁定不一致。** 進度查詢會把建包後的任何同題正答算入，包括每日練習或另一份任務包的作答。交卷端也沒有檢查任務包仍為 `open`。前端則有一條正常操作會送出錯誤綁定，學生從任務包點救急站的先備技能時，新題以技能模式派出，交卷仍帶著舊 `packId`，會被拒絕。應依派題所屬任務包計進度，並讓前端以本次派題回應同步模式與包別。
6. **作答白名單仍會放行無效算式與任意英文字串。** 記憶體內呼叫判題函式確認，`radical` 會把無效算式 `2*/3` 當一般錯答，並回傳原字串供寫入證據。`exact` 則接受純英文字串。目前本機有 137 題使用 `radical`，`exact` 尚無題目。應在寫證據前依題型驗證算式語法與允許的變數。
7. **809 題庫仍有會寫錯技能進度的映射。** 本機確認分母有理化 `113-11` 已歸到 `G8-2-2-03`。但 `HL110T3-24` 的題意與詳解皆為畢氏定理求直線距離，因同時帶有 `N-8-1` 而被歸入「根式的乘除與最簡根式」。`109-10`、`111-10` 的主要任務是解一元二次方程式，也落在同一根式技能。應按題號覆核這批映射，重建關聯時同步移除被更正的舊連結。
8. **預設 E2E 仍可能重發既有本機學生的護照。** Playwright 在非 CI 環境會沿用同埠既有伺服器，此時不會啟動合成資料庫。測試只挑畫面上第一筆「01 號」，在確認班級前就重發護照。若預設埠已有載入真實名冊的本機服務，測試可能作廢該生的舊卡。應強制使用獨立測試服務，且在第一次寫入前斷言班級為 `E2EM801`。

## (B) 不擋的改善建議

- 數值鍵盤 E2E 已固定走根式題，但目前只斷言出現回饋。我用合成資料核對，測試輸入的 `√21` 判為錯答。可加上答對、提示已計入、任務包進度前進的斷言，並補測啟用識別碼後從等待室進入的完整流程。
- 回技能地圖時重新讀取總覽，讓燈號與任務包進度立即反映剛完成的作答。護照 PDF 的下載流程已有 E2E 紀錄，紙本 QR 實機掃描仍待驗證。
```

---

## 二、第 2 輪 8 項 `(A)` 擋點與 `(B)` 建議之逐項修復對照（以 `math-classroom-kit/` 為基準）

1. **強制自有班級建檔＋無損重綁既有未綁定護照**
   - `worker/mastery.ts:1257,1268`：`GET /teacher/overview` 的 `classes` 新增 `unboundCount`（統計 `class_id = ''` 筆數；同步定義於 `shared/types.ts:1506`）。
   - `worker/mastery.ts:1476–1547`：`POST /teacher/students/provision` 強制必須匹配 `who.classes` 自有班級（否則 `403`），禁止建立未綁定班級或跨師同名佔用；對既有 `owner_id === user.id` 但尚未綁定 `class_id` 的名冊執行無損 `UPDATE` 補綁 `class_id`（完整保留原 `token_hash`、`token_version` 與精熟狀態）並回傳 `rebound`。
   - `src/mastery.ts:595–601,899–919`：教師端戰情室顯示「綁定既有護照至課堂等待室（保留原 QR 與進度）」按鈕；`scripts/mastery-seed.mjs:36–43,931–940` 支援 `--class-id` 並於重跑種子時保留 DB 既有 `class_id`。
2. **移除解答型數組提示、交卷前隱匿口訣與 `POST /hint` + `/answer` CAS 一致性**
   - `content/mastery/skills-g8.json:71`：移除 `G8-2-3-01` `tip_md` 內 `$(3,4,5)$、...、$(8,15,17)$` 等具體畢氏數組，改為純求邊概念引導。
   - `scripts/mastery-seed.mjs:81–87`：`hintStepsFor` 第一步改為「先圈出題目給的已知條件與要求的目標量（考點：${topic}）」。
   - `worker/mastery.ts:415–440,609,692,1078` 與 `src/mastery.ts:370`：`buildIntervention(..., includeTip)` 在 `GET /next` 派題時一律傳 `false`（`tipMd: ''`），僅在 `POST /answer` 交卷後才傳完整 `tipMd`；前端僅在 `tipMd` 非空時渲染 `.ms-tip-body`。
   - `worker/mastery.ts:793–817`：`POST /hint` 改採最多 3 次 CAS 迴圈（`UPDATE ... WHERE ... AND answered_at IS NULL AND hint_count = ?`），確認 `changes === 1` 才回傳提示，已交卷回 `409`。
3. **線上交卷單一交易全原子化＋CAS 重試防併發漏計**
   - `migrations/0004_mastery.sql:85,122`：於 `mastery_deliveries` 與 `mastery_states` 新增 `claim_token TEXT NOT NULL DEFAULT ''`。
   - `worker/mastery.ts:965–1071`：`POST /answer` 以最多 4 次 CAS 迴圈讀取最新 `dlv`（`hint_count`）、`pRow`（`status = 'open'`）與 `prevRow`（`attempts`、`updated_at`），並將「派題消耗 (`UPDATE mastery_deliveries SET answered_at, claim_token WHERE answered_at IS NULL AND hint_count = ? AND state CAS AND pack open`) + 寫入 `mastery_evidence` + 更新 `mastery_states` + 達標時標記 `mastery_packs.status='done'`」全部放進同一筆 `d.batch(stmts)`。任一步受 `claim_token` 保護、失敗整批回滾不消耗派題、併發狀態衝突自動重試不遺失更新。
4. **證據匯入要求穩定 `sourceRef` 與單批原子提交**
   - `worker/mastery.ts:1626–1824`：`POST /teacher/import-evidence` 強制每筆必帶非空 `sourceRef`（否則 `400`），驗證技能與學生歸屬、先做批次內去重；再以 `(studentKey, skillId)` 分組跑最多 4 次 CAS 迴圈，查詢已存在 `source_ref` 後於**同一筆 `d.batch()`** 內以 `claim_token` CAS 更新/寫入 `mastery_states` 並用一般 `INSERT ... SELECT ... WHERE EXISTS (... claim_token = ?)` 寫入所有新證據（若遇併發 `UNIQUE` 衝突整批回滾重試，絕不殘留孤兒證據或漏更進度）。
5. **任務包進度嚴格綁定與前端切換同步**
   - `worker/mastery.ts:442–457`：`packProgress` 改為只統計 `source = 'mastery_online' AND source_ref = ?`（本任務包專屬 `pack.id`）的正答；`pickNextMasteryItem` 與 `POST /answer`（`:565,914,974`）皆檢查 `pack.status === 'open'`，已完包不再派題或收卷（`409`）。
   - `src/mastery.ts:168–198`：`loadNextQuestion` 無條件寫入 `s.packId = opts.packId`（從任務包切換到先備技能時同步清網址與舊 `packId`），並在取得 `/next` 回應後依 `next.mode` 與 `next.packId` 同步狀態。
6. **作答算式語法與變數白名單**
   - `worker/mastery.ts:129–196`：`radical` 模式在 `sanitizeMathAnswer` 後強制以 `parseNumberAnswer(safeGiven)` 檢查語法有效性（擋下 `2*/3`、`√` 等回 `400`，不寫入證據）；`exact` 模式移除任意英文字串放行，僅允許 `sqrt` 與答案中出現過的單字元變數。
7. **809 題庫章節優先映射＋清理舊關聯與下架越界題**
   - `scripts/mastery-seed.mjs:246–251,782–835,892–904`：先依 `chapter` 鎖定 `第2/3/4章`（排除 `第1章`、`2-1`、`4-2` 平方根法／判別式），且在 `第2章` 優先辨識 `2-3`（使 `HL110T3-24` 正確歸 `G8-2-3-03`）、`第4章` `115-09` 歸 `G8-4-1-02`、`HL112T2-23` 歸 `G8-4-1-04`、`第3章` `HL112T2-11` 歸 `G8-3-2-01`；寫入前刪除每題舊 `mastery_item_skills`，並將本輪排除之舊 `bank_809` 題標記 `active = 0` 且清除關聯。
8. **Playwright 強制隔離測試服與 E2E 寫入前斷言＋(B) 完整驗證**
   - `playwright.config.ts:7,26`：`port = process.env.MCK_PORT || (process.env.E2E_BASE_URL ? '8787' : (process.env.MCK_PORT = '8791'))` 並設 `reuseExistingServer: false`，確保所有 E2E 統一啟動獨立合成測試服，絕不誤連本機 8787。
   - `tests/e2e/mastery.spec.ts:34–40,68–102`：重發前斷言頁籤為 `E2EM801` 且精準選取 `115-E2EM801-01`；`scripts/mastery-seed.mjs:423–505` 新增確定性根式題 `fix-rad-1` (`√12 → 2√3`) 與 `fix-rad-2` (`√18 → 3√2`)；E2E 實測交卷前 `.ms-tip-body` 不出現、領 `ms-hint`、鍵入 `√12` 出現最簡根式提醒、改鍵入 `2√3` 驗證 `答對了` 與 `連對 0`（提示已計入）、點「回技能地圖」自動刷新（`src/mastery.ts:794–814`）後顯示 `進度 1 / 2`，最後下載 PDF 並驗證舊卡作廢。

---

## 三、最新實測結果（皆於最後一次修改檔案後重跑完成）

1. **`node scripts/mastery-seed.mjs --check`**：
   `✓ 資料盤點完成：技能 20 個｜題目 841 題（課後檢核 570、作業數值填空 209 跳過 584、個人化母題庫 62）｜學生 60 人｜證據 2631 筆｜初始狀態 830 筆｜任務包 60 份`
2. **`npm run check`**（`build-lessons` 86 份 0 錯誤、`tsc --noEmit`、`node --test tests/*.test.mjs`、`vite build`）：
   - `tests 262｜pass 262｜fail 0｜skipped 0`（含 `tests/mastery.test.mjs` 9 項完整覆蓋上述擋點）
   - `vite build`：`✓ built in 1.42s`
3. **本機 D1 重建＋`mastery-seed.mjs --local --export-cards`**（嚴禁 `--remote`）：
   - `✓ 已寫入 D1（local）：SQL 6264 筆（含關聯 809 B3 題圖 46 題）`
   - D1 查詢確認：`active bank_809 = 46`、`HL110T3-24 -> G8-2-3-03`、`HL112T2-11 -> G8-3-2-01`、`115-09 -> G8-4-1-02`、`HL112T2-23 -> G8-4-1-04`、`bad_tips_in_items = 0`（無 `(8,15,17)`）、`ch1_in_809 = 0`。
4. **Playwright E2E（未設 `MCK_PORT`／`MCK_MASTERY_SEED`，由 `playwright.config.ts` 自動開啟 `8791` 隔離測試服）**：
   - `npx playwright test tests/e2e/mastery.spec.ts tests/e2e/workshop.spec.ts`：`3 passed (45.9s)`（`mastery.spec.ts` 1 項＋`workshop.spec.ts` 2 項皆通過）。

請依目前 workspace 實際檔案做最後一輪唯讀複審並給出裁決！
