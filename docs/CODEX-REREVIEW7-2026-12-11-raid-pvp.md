# Codex 複審（第 8 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK7-2026-12-11-raid-pvp.txt；範圍 32e24be。

## 第 7 輪問題逐條複核

1. **同座號跨分頁，第二題答錯時混入第一題回饋｜已修。** 伺服器記錄最後一次有效作答的 `lastTok`。前端收到第二題的快照後，會用出題序號擋下第一題的延遲回饋與音效，判斷與裝置時鐘無關。 [worker/raid-pvp.ts:213](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:213>)、[src/raid-pvp-act.ts:101](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:101>)
2. **十字交乘刪除過期題後，同 revision 的舊快照帶回題目｜原案例已修。** 同 revision 的合併會保留本機「無題目」的狀態。若由 `liveItem` 移除題目，也會把題目 ID 加入 `done`。 [src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[src/cross-live.ts:774](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:774>)
3. **第二題答對時仍顯示第一題的延遲回饋｜已修。** 答對也會更新 `lastTok`。第二題的快照即使沒有現行題目和冷卻時間，前端仍能擋下第一題的回饋與音效。 [worker/raid-pvp.ts:212](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:212>)、[worker/raid-pvp.ts:299](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:299>)、[src/raid-pvp-act.ts:101](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:101>)
4. **延遲抽題回應或較高 revision 的快照帶回過期題｜部分修復。** 兩個入口都會擋下已在 `done` 的題目，但若題目先由 `mergeCrossPush` 的過期檢查刪除，該路徑沒有記下 ID，時鐘回撥後仍可能短暫重現。 [src/cross-live.ts:685](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:685>)、[src/cross-live.ts:784](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:784>)、[src/cross-live.ts:787](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:787>)

## 新發現的阻擋

- **十字交乘暫停後，仍有效的事件題可能被封鎖到事件結束。** 老師在截止前暫停，若通知晚到，學生端可能先按原截止時間判定過期，把題目 ID 加入 `done`。伺服器暫停時會凍結戰鬥時間，繼續後保留同一題。同一事件只允許選指定題型，重按會拿到同一個 ID，而最新快照與抽題回應都會被 `done` 擋下。正常同步後，學生仍無法在該分頁完成這道有效題，會失去該事件剩餘時間內的作答與得分機會。 [src/cross-live.ts:300](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:300>)、[worker/cross.ts:546](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:546>)、[worker/app.ts:2940](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2940>)、[src/cross-live.ts:685](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:685>)、[src/cross-live.ts:784](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:784>)

## 可記為已知限制

- 十字交乘過期題若因時鐘回撥短暫重現，伺服器仍會在計分前拒收。 [worker/app.ts:2978](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2978>)
- 同座號跨分頁時，若第一題的回應先到、第二題的快照後到，第一題回饋仍可能先顯示或播放音效。伺服器依現行題目 ID 與出題序號驗證作答。 [src/raid-pvp-act.ts:95](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:95>)、[worker/app.ts:3121](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3121>)

本輪依 `32e24be` 與現行程式做唯讀靜態複核，未執行瀏覽器或端對端測試。
