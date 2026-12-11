# Codex 複審（第 6 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK5-2026-12-11-raid-pvp.txt；範圍 e14fb07。

## 第 5 輪問題逐條複核

- **名單人數與首場突發事件門檻：已修。** 課堂 PvP 開場、十字交乘 PvP 開場與重開都記錄 `seat: 0` 的 `team` 動作。課堂倒數時加入也會在 `t: 0` 追加兩隊人數，重播依寫入順序採用最新值。`restorePvp` 可完整還原這兩筆動作。初始紅藍各 5 人、只有紅隊作答時，首場門檻仍是兩隊各 4 人。 [worker/app.ts:483](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:483>)、[worker/app.ts:2246](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2246>)、[worker/app.ts:2292](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2292>)、[worker/app.ts:3081](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3081>)、[worker/raid-pvp.ts:394](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:394>)
- **其他同學的推送吃掉本人的答錯回饋：原案例已修。** 重播確認，他人的 revision 14 先到時，本人 revision 13 的答錯回應仍顯示正解與詳解，冷卻沿用較新的快照。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)
- **項目 9，舊作答回應覆蓋新狀態：部分修復，有回歸。** 新 `tok` 的題目仍在畫面上時，舊回應不會清題、改冷卻或顯示回饋。新題已經答完時，舊回饋仍可能出現，見下節。 [src/raid-pvp-act.ts:97](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:97>)
- **十字交乘過期事件題與同 revision 回應：部分修復，仍是阻擋。** 合併當下若時鐘已越過事件截止，`mergeCrossPush` 會刪題。但推送會先呼叫 `syncClock`。記憶體重播確認，題目在截止後 100 毫秒已隱藏，接著收到同 revision、時間戳為截止前 50 毫秒的快照，時鐘先回撥，合併便保留原題，題目再次變成可顯示。 [src/main.ts:3223](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:3223>)、[src/api.ts:16](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/api.ts:16>)、[src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[src/cross-live.ts:770](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:770>)

## 新發現的阻擋

- **同座號在另一分頁答完新題後，舊回饋會配上新題的冷卻。** 第一題答對的 HTTP 回應延遲，另一分頁抽到第二題並答錯。等第二題的快照清掉 `mine.question`、設好冷卻後，第一題的回應才到。此時 `newer` 因為沒有現行題目而判為 `false`。記憶體重播產生的作答卡同時顯示第一題「答對」與第二題「答錯了，幾秒後再出招」。這會把兩次作答的回饋混在一起，屬於項目 9 的回歸。 [src/raid-pvp-act.ts:97](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:97>)、[src/raid-pvp-ui.ts:478](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:478>)

## 可記為已知限制

無新增項目。

本輪以 `e14fb07` 為審核基準。既有 39 項規則與 API 測試，加上 2 項名單驗證，皆在記憶體中通過。兩個前端競態另以記憶體重播確認。全程唯讀，未啟動伺服器或執行瀏覽器測試。
