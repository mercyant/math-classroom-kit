# Codex 複審 第 3 輪 2026-12-11：解一元二次方程式・全班連線對戰

模型 gpt-6.2-sol，reasoning high，唯讀。以下是審查結論原文。

第 3 輪複審結果為 **1 項阻擋**。新場次的亂數公開 ID 修正成立，阻擋出在缺少 `cur.ids` 的舊題無法接續作答。

`git diff --check HEAD`、TypeScript 檢查及 19 項單元測試通過。單元測試以記憶體打包執行，因為唯讀環境不允許原測試建立暫存目錄。Playwright 與實機 iPad 本輪未執行。未修改檔案。

## 阻擋（合併前必修）

1. **缺少 `cur.ids` 的舊題會反覆回 400，重新整理也無法繼續。** `pubId` 的選用串連可以安全讀取舊資料，但備用 ID 含有原始磚號。學生送出畫面上的 ID 時，`ensureIds` 先產生一套新 ID，判定隨即拒絕原 ID。錯誤路徑沒有寫回新 ID，下一次 GET 又會送出同一套備用 ID。我用舊題資料重現了兩次「讀題 → 正確送出 → 400」，兩次讀到的 ID 相同。請在回傳可作答畫面前補齊並持久化亂數 ID，並驗證舊題能保留原進度及已試過的答案卡。 [worker/quad-live.ts:201](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:201>)、[worker/quad-live.ts:307](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:307>)、[worker/app.ts:3225](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:3225>)

## 應修

1. **`quadStale` 會存下結算，但老師收不到指令被拒的訊息。** 五種控制都會核對 `runId`，正常的教師按鈕也都有帶。當錯誤或缺漏的 `runId` 恰好遇到到期，伺服器會略過指令、存下結算，回傳 HTTP 200 與完整的教師 `SessionView`，其中沒有任何欄位說明指令未執行。老師按「重新開始」時，畫面只會更新成已結束。可沿用學生端「先寫入，再回帶 `X-Classroom-Changed` 的 409」的做法，讓結算、推送及提示都生效。 [src/main.ts:2321](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/main.ts:2321>)、[worker/app.ts:2110](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2110>)、[worker/app.ts:2711](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2711>)、[worker/app.ts:3192](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:3192>)

2. **同場次的舊步驟仍可能跳出錯誤提示。** 模擬測試確認，離開路由後收到的錯誤會被丟棄。同一座號若已在另一台裝置完成選方法，舊裝置收到晚到的 409 時仍會顯示提示並重新同步。送出前的 330ms 等待也只核對題目 ID 和存在的 `stepId`，因此 `method`、`cross` 可能在階段已變更後才送出。請把題目與階段納入送出前及錯誤回來時的核對。 [src/quad-live.ts:401](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:401>)、[src/quad-live.ts:423](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:423>)

3. **拖拉已有收尾，但同一張作答卡重繪或第二根手指落下時仍有缺口。** 換題或換步後，舊磚會在放手時被擋下。不過，重繪同一個作答卡容器時，`bindQuadDrag` 會直接返回，拖動中的浮卡仍留到放手。另以事件模擬確認，第二根手指按另一張卡會覆蓋第一根手指的拖拉狀態，兩根手指都放開後仍殘留一張浮卡。請在替換卡片內容前清理拖拉，並在一次拖拉期間只接受原本的指標。 [src/main.ts:2244](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/main.ts:2244>)、[src/quad-live.ts:549](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:549>)、[src/quad-live.ts:570](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:570>)

## 建議

1. **把測試斷言補到本輪修正的邊界。** `A → B → A → B` 重送只計兩次，答案卡 `tried` 也確實對到同一個公開 ID。公開 ID 測試目前只檢查與內部 ID 不同、拒絕內部 ID、重整後穩定，前一輪的雜湊設計也可能通過這些斷言。建議用相同題目各自建立兩份作答進度，比對公開 ID 與排列，並補上舊資料接續案例。e2e 的 `solve()` 已移除固定等待，但第一個情境的手寫流程仍有兩個 320ms 等待，第三個情境也只對計算磚使用觸控拖拉。可補上十字圖拖拉中重繪的情境。 [tests/quad-live.test.mjs:250](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:250>)、[tests/quad-live.test.mjs:423](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:423>)、[tests/quad-live.test.mjs:547](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:547>)、[tests/e2e/quad-live.spec.ts:174](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/e2e/quad-live.spec.ts:174>)、[tests/e2e/quad-live.spec.ts:271](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/e2e/quad-live.spec.ts:271>)
