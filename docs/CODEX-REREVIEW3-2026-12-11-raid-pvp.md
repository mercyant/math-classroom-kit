# Codex 複審（第 4 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK3-2026-12-11-raid-pvp.txt；範圍 b08b907、0c7b55f。

## 第 3 輪問題逐條複核

**第 4 輪仍有合併阻擋。** 唯讀檢查了 `b08b907`、`0c7b55f`，在記憶體執行既有 42 項規則與 API 測試，全部通過。另以定向重播確認下列邊界問題。未修改檔案、啟動伺服器，或執行瀏覽器端到端與 Cloudflare alarm 實測。

| 第 3 輪項目 | 判定 | 複核結果 |
|---|---|---|
| 1、C．過期事件題與同 revision 回應 | **部分** | 十字交乘在無推播時，已能靠本機時鐘隱藏到期題。但晚到的抽題回應仍可寫回 `mine.item`。重播確認，若同 revision 的較早快照接著把校準時鐘往回調，已隱藏的題會重新顯示。`liveItem` 也應沿用 `crossPvpLive` 的暫停時鐘。 [src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[src/cross-live.ts:680](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:680>)、[src/cross-live.ts:765](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:765>)、[src/api.ts:16](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/api.ts:16>) |
| 2．加入、換隊後的事件人數 | **部分** | 兩個模式都會記下開戰後加入的 `team` 動作，事件前換隊也會更新人數。事件中更新的人數仍可能在下一次事件開場回到舊值，見下節。 [worker/app.ts:2907](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2907>)、[worker/app.ts:3079](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3079>)、[shared/raid-pvp.ts:755](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:755>) |
| 3．單份學生回應中的個人事件明細 | **已修** | 自己的明細照給，其他同學只以兩隊彙總重建。跨快照的差值列為已知限制。 [worker/raid-pvp.ts:244](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:244>) |
| 4．發題身分核對與 `409` 推播 | **部分** | 課堂端強制核對 `q` 和 `tok`，前端與試玩呼叫都會帶齊。十字交乘仍使用 `itemId`，兩個模式清除過期題時都保留變更推播。`tok` 仍有重複情形，見下節。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)、[worker/app.ts:2975](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2975>)、[worker/app.ts:3116](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3116>) |
| 5．備份還原 `quorum`、`ws` | **已修** | 保留原有欄位與 `team` 動作。另驗證 `maxBy` 三個欄位都須為 1,000–600,000 毫秒的整數，缺欄、非整數及超界會拒絕。未帶 `maxBy` 的設定會沿用 `max`。 [worker/raid-pvp.ts:346](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:346>)、[worker/raid-pvp.ts:395](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:395>)、[shared/raid-pvp.ts:573](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:573>) |
| 6、B．血量精度、逐筆捨入與大招滿格 | **已修** | 27 人答錯 75 次的案例已能觸發大招。答錯加量、自隊蓄力、事件加碼及落地後續發都採同一個 `ULT_FULL` 門檻，血量仍用固定精度判零。 [shared/raid-pvp.ts:230](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:230>)、[shared/raid-pvp.ts:495](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:495>)、[shared/raid-pvp.ts:683](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:683>)、[shared/raid-pvp.ts:800](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:800>)、[shared/raid-pvp.ts:866](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:866>) |
| 7．十字交乘提前結算 | **已修** | 大屏算出勝負可提前請求結算，伺服器重播後判定。開場與重開都用 `startedAt + pvpMaxMs`，前後端採相同戰鬥時間換算。重播確認 40／60／90 秒，共 190 秒，暫停會凍結戰鬥時間。提早發動仍檢查 10 秒預告與決戰前 15 秒的起點餘裕，事件期間會順延決戰。 [src/cross-live.ts:526](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:526>)、[worker/app.ts:2238](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2238>)、[worker/app.ts:2282](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2282>)、[worker/cross.ts:281](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:281>)、[shared/raid-pvp.ts:412](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:412>) |
| 8．只做事件題的個人結算 | **已修** | 只答事件題也會建立個人紀錄，`sok` 納入答對總數。 [shared/raid-pvp.ts:520](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:520>)、[worker/raid-pvp.ts:218](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:218>) |
| 9．舊回應、署名與換場回饋 | **部分** | 舊推播與送出失敗已有防護。**舊的 HTTP 成功回應仍會覆蓋新狀態。** 重播確認 revision 11 晚於 revision 12 時，會刪除同 ID、新 `tok` 的題，並套回舊回饋與冷卻。成功分支仍缺 `fresh()`，清題也只比 ID。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>) |
| 10．換隊後作答卡重畫 | **已修** | 作答卡 key 仍包含隊伍，題目欄位也維持在索引 `[4]`。 [src/raid-pvp-ui.ts:457](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:457>)、[src/main.ts:2433](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:2433>) |
| A．事件中換隊後重新判定 80% | **已修** | 當次事件會搬移該生的作答、更新兩隊分母，再立即判定是否達標。 [shared/raid-pvp.ts:764](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:764>) |
| 第 3 輪新增．同題重發沿用舊選項 | **部分** | 作答卡 key 和按鈕都綁定 `tok`，不同憑證會重畫，舊按鈕也會被攔下。若同 ID 的兩次發題拿到相同 `tok`，兩層防護都無法辨識。 [src/raid-pvp-ui.ts:457](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:457>)、[src/raid-pvp-ui.ts:485](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:485>)、[src/raid-pvp-act.ts:91](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:91>) |
| 第 3 輪新增．單人換隊的彙總差值 | **未修** | 已依老師決定記入已知限制。 [docs/RAID-PVP.md:50](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/docs/RAID-PVP.md:50>) |

## 新發現的阻擋

1. **發題憑證在答對清題後仍可能重複。** `pvpDraw` 只與當前 `seat.cur.at` 比較，答對後 `pvpAnswer` 會刪除 `seat.cur`。固定在同一毫秒做記憶體測試，答對後重抽到同一題，兩次得到完全相同的 `id + tok`。應將發題序號存在獨立於 `cur` 的欄位，或每次發題產生新的憑證。 [worker/raid-pvp.ts:175](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:175>)、[worker/raid-pvp.ts:205](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:205>)
2. **事件中的名單變動沒有完整帶到下一次事件。** 重播紅 5、藍 5 的隊伍在第一場事件中換成紅 4、藍 6，之後無人答題，第二場事件開場仍以 5／5 計算，藍隊顯示需 4 人完成，正確是 5 人。事件中只更新 `cur.w`，下次開場卻讀 `side.w`。事件外更新也會略過人數為 0 的隊伍。一般出招仍按當筆 `a.w` 計算，已預告的大招使用既定 `ultX`，新預告則讀 `side.w`。應保存獨立、可重播的最新名單人數，從開場起供事件使用。 [shared/raid-pvp.ts:424](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:424>)、[shared/raid-pvp.ts:690](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:690>)、[shared/raid-pvp.ts:755](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:755>)

## 可記為已知限制

- 單人換隊時，兩份公開彙總的差值仍可能對回該生的事件成績。 [docs/RAID-PVP.md:50](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/docs/RAID-PVP.md:50>)
- 舊課堂用戶端缺 `tok` 會收到 `409`。以功能尚未部署、沒有既有正式紀錄的前提，現行呼叫端已能配合這項契約。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)、[worker/app.ts:3116](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3116>)
- 還原驗證仍接受缺 `ws` 的 `team` 動作，以及 `w` 和 `ws[team]` 不一致的資料。既有換隊測試仍有時間戳交錯，備份測試也尚未對照還原前後的事件結束時間、血量與勝負。 [worker/raid-pvp.ts:395](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:395>)、[tests/raid-pvp.test.mjs:513](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp.test.mjs:513>)、[tests/raid-pvp-api.test.mjs:320](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp-api.test.mjs:320>)
- 同毫秒仍由計時器先處理，兩隊大招同時落地時紅隊先結算。 [shared/raid-pvp.ts:703](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:703>)
