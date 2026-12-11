# Codex 複審（第 5 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK4-2026-12-11-raid-pvp.txt；範圍 b6c25fa。

## 第 4 輪問題逐條複核

| 第 4 輪項目 | 第 5 輪判定 |
|---|---|
| 新阻擋 1、項目 4、同題重發沿用舊選項 | **已修。** 用單題題庫重播，答對清題後在同一毫秒重抽，題號相同，`tok` 從 `1` 變成 `2`。同類、同事件重按仍保留原題與憑證。前端依 `tok` 辨識選項，後端用同一個 `pvpTok` 核對送出，清除過期題時仍會推播。 [worker/raid-pvp.ts:168](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:168>)、[src/raid-pvp-ui.ts:485](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:485>)、[worker/app.ts:3116](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3116>) |
| 新阻擋 2、項目 2．名單人數 | **部分已修，仍有阻擋。** 第一場事件中從紅 5／藍 5 換成紅 4／藍 6，之後無人作答，第二場開場仍正確採 4／6，門檻為 4／5。`pvpAct` 保存兩隊人數，`startSurge` 複製 `s.ws`，0 人也會保留。兩個模式開場都只有分隊名單，未把初始人數帶入重播。重播初始 5／5、第一場事件前只有紅隊作答的情境，藍隊門檻顯示 **1 人**，應為 **4 人**。 [worker/app.ts:478](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:478>)、[worker/app.ts:2237](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2237>)、[shared/raid-pvp.ts:421](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:421>)、[shared/raid-pvp.ts:749](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:749>) |
| 項目 1、C．十字交乘過期事件題與同 revision 回應 | **部分已修，仍有阻擋。** `liveItem` 和 `fetchNext` 現在都用 `crossPvpLive` 的暫停時鐘，收到時已過期的抽題回應會被丟棄。重播確認，先前已載入的題目在本機判定事件結束後只會隱藏，仍留在 `mine.item`。同 revision 的較早快照若把時鐘往回校準，合併時會保留該題，讓它重新顯示。 [src/cross-live.ts:130](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:130>)、[src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[src/cross-live.ts:680](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:680>)、[src/cross-live.ts:765](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:765>)、[src/api.ts:16](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/api.ts:16>) |
| 項目 9．舊作答成功回應覆蓋新狀態 | **原案例已修。** 重播 revision 11 晚於 revision 12，舊回應無法覆蓋畫面回饋與冷卻，也無法清除同題號、新 `tok` 的題目。`fresh()` 另有一個回饋回歸，見下節。 [src/raid-pvp-act.ts:49](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:49>)、[src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>) |

第 4 輪已判定修復的 3、5、6、7、8、10、A，本次差異檢查未見回歸。項目 7 的提前結算也改用 `crossPvpLive`，且暫停時仍會先退出。兩份規則與 API 測試以記憶體載入執行，**38 項通過**。上述競態另以記憶體重播驗證，未啟動伺服器或執行瀏覽器測試。 [src/cross-live.ts:526](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:526>)

## 新發現的阻擋

1. **其他同學的操作可讓本人的答錯回饋消失。** 重播本人作答成功、判定答錯的 HTTP 回應為 revision 13，另一位同學的操作先送來 revision 14 的快照。本人的題目已由快照清除，冷卻也正確，但 `fresh()` 會在產生回饋前直接返回，學生看不到這一題的正解與詳解。全班同時作答就可能觸發。建議以本座號的作答識別判斷回饋是否仍適用，題目與冷卻則繼續以新版快照為準。 [src/raid-pvp-act.ts:49](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:49>)、[src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)、[src/raid-pvp-ui.ts:542](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:542>)

## 可記為已知限制

- **答對音效可能晚到。** 同一場已由另一分頁換題時，舊的答對回應仍會播放音效，因為 `playCorrect()` 在 `fresh()` 前執行。重播確認新題、畫面回饋與冷卻均未被覆蓋。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)
