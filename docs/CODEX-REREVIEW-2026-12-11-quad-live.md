# Codex 複審 第 2 輪 2026-12-11：解一元二次方程式・全班連線對戰

模型 gpt-6.2-sol，reasoning high，唯讀。以下是審查結論原文。

複審結果：**1 項阻擋**。`git diff --check HEAD`、TypeScript 檢查及 17 項單元測試均通過。另以記憶體測試核對原題再做一次、逾時作答、交錯重送與離頁後的錯誤回應。瀏覽器 e2e 與實機 iPad 未重跑。

## 阻擋（合併前必修）

1. **`pubId` 仍可透露原始卡片編號。** 加鹽後，伺服器確實會拒絕直接送入 `t0`、`c0` 等內部 ID，同題重新整理也會保留原 ID。但公開 ID 的前段完整暴露可逆的 FNV-1a 32 位元結果，同一步的連號卡片共用雜湊前綴，五張卡的情形仍可從整組結果辨認原始編號。用實際發題產生的 256 組鹽抽查，五張磚只出現 12 種排序，樣本內未見同一步碰撞。請為每一步獨立產生並保存唯一的隨機卡片 ID 與排列，讓重新整理及 `tried` 沿用同一份對應。 [worker/quad-live.ts:178](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:178) · [shared/quad-steps.ts:138](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/shared/quad-steps.ts:138)

## 應修

1. **`nonce` 只記最後一次，交錯重送仍會多扣。** 實測同一步依序送出 `A → B → A`，每次冷卻結束後再送，三次都回 200，`misses` 增加 3。新的 `nonce` 可以正常再試。請在目前題目或步驟中記住已判定的 `nonce`，並補測交錯重送。 [worker/quad-live.ts:265](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:265) · [tests/quad-live.test.mjs:449](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:449)
2. **教師控制仍允許省略 `runId`，被拒的控制也可能丟掉到期結算。** 正常按鈕有帶 `runId`，目前場次可正常控制，舊場次會回 409。後端在欄位缺少時會跳過檢查。另實測 `pending` 期間送出帶舊 `runId` 的暫停，回 409 後結束時間仍未落盤。請要求這五種控制都帶 `runId`，並讓到期結算獨立於控制指令是否成功。 [src/main.ts:2319](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/main.ts:2319) · [worker/app.ts:2103](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2103)
3. **晚到的錯誤回應仍會影響新頁面。** 成功回應會重新核對範圍與 `revision`，等待送出時也會重新核對題目及步驟。錯誤分支只比較尚未更新的 `gen`。模擬換頁後才收到 409，仍觸發提示、重新同步與重繪。請讓成功、錯誤與 `finally` 共用同一套範圍檢查。 [src/quad-live.ts:402](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:402) · [src/quad-live.ts:423](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:423)
4. **拖拉清理仍漏掉卡片內部重繪及短距離觸控。** `window` 監聽只註冊一次，可處理視窗內的卡外放手、取消及失焦。`renderQuadCard()` 保留外層元素，只替換 `innerHTML`，因此同一元素重新綁定時會提前返回，舊拖拉仍可留到放手。8–12px 的短拖也可能觸發全域延後 40ms 的補點擊，十字圖卡則仍允許瀏覽器接管捲動。請在重繪、換題及離場時取消拖拉，並讓拖曳與補點擊共用手勢判定。 [src/main.ts:2239](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/main.ts:2239) · [src/quad-live.ts:546](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/quad-live.ts:546) · [src/main.ts:5277](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/main.ts:5277) · [src/cross-live.css:578](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/src/cross-live.css:578)
5. **測試已補上 40／41 次邊界及公布前回應檢查，仍缺幾個第 1 輪要求的情境。** 公開 ID 測試只驗證字串不同及重連穩定。e2e 仍先等 320ms，拖拉也只使用滑鼠。請補測兩裝置交錯或跨步送出、前端自動等待、觸控取消與重繪、`practice-start` 互斥，以及遊戲區清單重繪後保留選項。 [tests/quad-live.test.mjs:423](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:423) · [tests/quad-live.test.mjs:515](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/quad-live.test.mjs:515) · [tests/e2e/quad-live.spec.ts:169](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/e2e/quad-live.spec.ts:169) · [tests/e2e/quad-live.spec.ts:259](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/tests/e2e/quad-live.spec.ts:259)

**已確認修正的路徑**：分隊重開會保留舊隊、補齊個人模式期間的參賽者，兩隊合計等於全班題數。`activity` 與 `practice-start` 都會收起對戰，`cross-close` 只收十字交乘。`pending` 時畫面鎖定，逾時作答回 409 並補存結算。答案卡的 `tried` 使用和卡片一致的公開 ID，重連沿用同題的鹽。學生端 `run.types` 已清空。 [worker/app.ts:2122](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2122) · [worker/app.ts:2160](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2160) · [worker/app.ts:2335](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2335) · [worker/app.ts:2463](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:2463) · [worker/app.ts:3185](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/app.ts:3185) · [worker/quad-live.ts:226](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:226) · [worker/quad-live.ts:429](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/worker/quad-live.ts:429)

## 建議

1. **同步更新操作文件。** 說明公式解與開平方的已完成算式可能先顯示解，以及試錯卡片會停用。把 300ms／每分鐘 40 次標明適用於 `method`、`step`、`cross`，另列 `next` 的限速，並把單元測試數更新為 17 項。 [docs/QUAD-LIVE.md:38](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/docs/QUAD-LIVE.md:38) · [docs/QUAD-LIVE.md:49](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/docs/QUAD-LIVE.md:49) · [docs/QUAD-LIVE.md:64](C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-quad-live/docs/QUAD-LIVE.md:64)
