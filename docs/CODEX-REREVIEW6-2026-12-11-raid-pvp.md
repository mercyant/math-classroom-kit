# Codex 複審（第 7 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK6-2026-12-11-raid-pvp.txt；範圍 12debfe。

## 第 6 輪問題逐條複核

- **同座號跨分頁的舊作答回饋｜部分修復。** 裝置時鐘對準伺服器時，第二題答錯且仍在冷卻，第一題的延遲回饋與音效會被擋下。模擬裝置時鐘快 10 秒時，`otherLock` 用 `Date.now()` 誤判冷卻已結束，畫面卻仍用校準後的時間顯示冷卻，第一題的「答對」和第二題的「答錯了」會同時出現。 [src/raid-pvp-act.ts:101](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:101>)、[src/main.ts:2401](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:2401>)、[src/raid-pvp-ui.ts:478](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:478>)
- **十字交乘過期事件題｜原案例已修，仍有阻擋。** `liveItem` 會刪除已判定過期的本機題目。單獨收到第 6 輪所述的同 revision 舊快照時，即使時鐘回撥，合併也會保留「無題目」的狀態。 [src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[src/cross-live.ts:773](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:773>)

## 新發現的阻擋

- **第二題答對時，第一題的延遲回饋仍會出現。** 另一分頁答對第二題後，快照沒有現行題目，也沒有冷卻。即使第一題的回應 revision 較舊，`newer` 仍為 `false`，舊回饋會出現在「選下一招」畫面。重播確認第一題的答對音效也會播放。 [worker/raid-pvp.ts:213](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:213>)、[src/raid-pvp-act.ts:98](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:98>)、[src/raid-pvp-ui.ts:491](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:491>)
- **延遲的抽題回應仍可讓已刪除的過期題重現。** 題目刪除後，截止前的舊快照先回撥時鐘，接著同 revision 的抽題回應讓 `fetchNext` 重新裝入該題。另一條路徑也重播成功：截止前產生、截止後才到達的較高 revision 快照，可直接帶回過期題。兩條路徑都會讓學生重新看到伺服器已拒收的題目。 [src/api.ts:16](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/api.ts:16>)、[src/cross-live.ts:683](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:683>)、[src/cross-live.ts:773](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:773>)、[worker/app.ts:2982](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2982>)

## 可記為已知限制

無新增非阻擋項目。本輪以 `HEAD`（`d89ef1c`）為準，程式修正在前一筆 `12debfe`。驗證限於唯讀檢查與記憶體重播，未啟動伺服器或執行瀏覽器端對端測試。
