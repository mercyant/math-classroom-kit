**第 3 輪裁決：有 A 擋點。Phase 1 驗收未通過，暫緩合併與進入 Phase 2。** 前輪第 2、8 項通過，其餘六項仍有可重現的問題。

## (A) 擋點（必修）

| 前輪項次 | 複審結果 |
|---|---|
| **1．班級重綁** | 自有班級驗證與未綁護照補綁已生效，但補綁也會改寫**已綁到其他班級 ID** 的同名護照。用同一教師名下兩個同名的合成班驗證，補綁後原班 `/me/overview` 由 `200` 變成 `403`，另一班同座號則能讀到原護照。補綁應只更新 `class_id` 為空的資料，遇到已綁定不同 ID 的紀錄應回報衝突。 [重綁程式](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:1496>) |
| **3．交卷交易與資料庫升級** | 交卷交易已通過併發測試，模擬證據寫入失敗後也能重送成功。問題在於 `claim_token` 直接加進已存在的 `0004`。用已登記舊版 `0004` 的 SQLite 模擬升級，沒有待套用的 migration，交卷與匯入都會遇到 `no such column: claim_token`。需提供可保留既有本機護照與進度的升級路徑。 [資料庫遷移](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/migrations/0004_mastery.sql:85>) |
| **4．證據匯入去重** | `sourceRef` 在去除空白前就通過長度檢查。記憶體測試將同一筆純空白 `sourceRef` 送兩次，兩次都回 `200`、各匯入一筆，作答次數也各加一。需在 `trim()` 後拒絕空字串。目前交易的提交單位為「學生 × 技能」。 [匯入驗證](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:1635>) |
| **5．任務包完成條件** | 每日練習與任務包進度已隔離，完成後也會拒收舊派題。但既有包內的題目若被下架，系統會派替代題，完成判定仍只認舊題單。合成包實測答對替代題後仍停在 `1 / 2`、狀態為 `open`。下架或換題時，派題與完成判定須使用同一份有效題單。 [派題流程](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:576>) · [完成判定](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:1041>) |
| **6．作答語法** | `radical` 已擋下前輪的無效算式，`exact` 也限制了變數，但仍缺語法驗證。用合成 `exact` 題實測，標準答案為 `x+2` 時，`2*/x` 仍回 `200`，並以錯答寫入證據。本機現行題庫沒有 `exact` 題，影響限於這個已支援的作答模式。 [判題程式](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:187>) |
| **7．809 技能映射** | 本機 D1 確認 `HL110T3-24` 已移出根式技能，`109-10`、`111-10` 也已排除。但 `HL112T2-11` 的二次項係數為 **57**，仍歸到「首項係數為 1」的 `G8-3-2-01`。`105-06`、`108-08`、`111-08` 也有相同錯標。這些題答完會更新錯誤的技能，且第二步提示會套用首項係數為 1 的規則。 [映射程式](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/scripts/mastery-seed.mjs:250>) · [技能定義](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/content/mastery/skills-g8.json:183>) |

**通過的 A 項目。** 第 2 項，原畢氏題的提示已移除直接給答案的數組，交卷前救急站隱藏口訣。記憶體併發測試也確認，成功領到的提示有計入作答證據。第 8 項，Playwright 預設使用 `8791` 隔離測試服，禁止沿用既有服務，重發前會核對合成班與指定學生。 [提示程式](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/worker/mastery.ts:803>) · [Playwright 設定](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/playwright.config.ts:7>) · [重發前檢查](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/tests/e2e/mastery.spec.ts:34>)

## (B) 不擋的改善建議

- **根式 E2E 已補齊，等待室流程仍可補測。** 現有測試已斷言未化簡提醒、正答、提示計入與 `1 / 2` 進度。啟用識別碼後，從學生登入、等待室到精熟館的完整瀏覽器流程仍可補上。目前 `/me` 門檻及重綁有 Worker 測試。 [根式 E2E](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/tests/e2e/mastery.spec.ts:68>) · [重綁測試](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/tests/mastery.test.mjs:366>)
- **技能地圖刷新已完成。** 回地圖會重新讀取總覽，E2E 有進度更新、PDF 下載與舊卡作廢的斷言。紙本 QR 相機掃描依原訂分工留待課堂實機驗證。 [地圖刷新](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/src/mastery.ts:794>) · [PDF 與舊卡測試](<C:/Users/User/我的雲端硬碟/2026數學課/math-classroom-kit/tests/e2e/mastery.spec.ts:97>)

本輪獨立執行了 TypeScript 型別檢查、9 項精熟 Worker 測試與資料盤點，並以記憶體 SQLite 重現上述問題。Playwright 的 **3 項通過**由既有報告核對，`npm run check` 的 **262 項通過**採用你提供的紀錄。複審全程維持本機唯讀。