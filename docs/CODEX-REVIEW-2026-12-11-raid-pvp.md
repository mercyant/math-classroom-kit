# Codex 審核（第 1 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-TASK-2026-12-11-raid-pvp.txt；範圍 f4c9c984..5695f07。

審核範圍為 `feat/raid-pvp` 的 `f4c9c984..5695f07`。已讀交接檔並完成靜態審核，`git diff --check` 通過。全程唯讀，未執行測試或啟動伺服器。

## 合併前必修（阻擋）

1. **突發事件的加分題會在結算後變成普通攻擊。** 學生做完兩題後抽了記憶加分題，另一隊先達到 80%，或事件剛滿 40 秒。此時送出原題，兩條 API 都會依送出當下的狀態計為普通普攻，答對會扣城堡血，答錯會增加對方大招計量。即使兩筆送出在同一毫秒，只要結算先入列，也會發生。建議在出題時記錄事件編號及題目用途，事件結束後拒絕送出該事件的題目，並讓前端換題。 [worker/app.ts:2965](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2965>)、[worker/app.ts:3096](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3096>)

2. **80% 門檻使用過期人數，事件中換隊也會轉移已答的題。** 例如紅隊 5 人中已有 4 人完成，第 6 人加入但尚未作答。此時藍隊達標，重播仍以紅隊 `4/5` 提早結算，實際應等到 5 人完成。另外，學生第一題答在紅隊、第二題答在藍隊時，`mine.team` 會被覆蓋，兩題一起算進藍隊。建議把事件開始時的分隊名單及後續加入記入可重播的資料，並明定換隊從何時生效，保留已提交題目的隊伍歸屬。 [shared/raid-pvp.ts:411](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:411>)、[shared/raid-pvp.ts:493](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:493>)

3. **學生回應帶有其他座號的突發事件成績。** `pvpLive` 過濾了 `state.stats`，但 `state.surge.cur.by` 仍完整送出。事件中，學生可從課堂回應看到每個座號的作答題數、答對數及加分題答對數。十字交乘共用同一條路徑。建議學生回應只提供兩隊彙總和自己的事件明細，並調整學生端的倒數與結算顯示，避免依賴全班逐人資料。 [worker/raid-pvp.ts:217](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:217>)、[worker/cross.ts:307](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:307>)

4. **延遲或重送的答案可能判錯題，或作廢另一題。** 紅藍魔王對決只傳 `choice`。同一學生在另一分頁換題後，原分頁在畫面上選的是 A 題，伺服器卻會用 B 題的選項順序判分。十字交乘雖有 `itemId`，事件中的作廢分支卻在核對它之前就刪除並保存目前的題目，而且 409 缺少變更推送標頭。建議兩邊都先核對每次出題的唯一 ID，再判分或作廢。確實寫入作廢狀態時，應推送新的 revision。 [src/raid-pvp-act.ts:77](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:77>)、[worker/raid-pvp.ts:179](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:179>)、[worker/app.ts:2965](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2965>)

5. **備份還原會把新版 80% 改成全員完成。** `restorePvp` 重建 `surge` 時遺漏 `quorum`。原本兩隊各 5 人、各 4 人完成即結算的紀錄，還原後會用全員門檻重播。結算時間一變，後續作答可能被算進事件，影響血量、勝負與 CSV 貢獻分。建議驗證並保留存在的 `quorum`，舊資料缺欄位時沿用全員規則，再比對備份往返前後的重播結果。 [worker/raid-pvp.ts:297](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:297>)

6. **浮點殘值會讓城堡在應歸零時繼續存活。** 普攻傷害取到小數一位，血量卻直接逐次相減。例如 1000 血依序承受 50 次 `17.3`、6 次 `22.5`，數學上恰好歸零，實際仍約剩 `1.02 × 10⁻¹²`，`hurt` 便不判勝。建議用整數十分位保存血量，並為大招計量定義固定精度，測試恰好歸零、半血及 100% 計量的邊界。 [shared/raid-pvp.ts:630](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:630>)、[shared/raid-pvp.ts:805](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:805>)

7. **十字交乘的大招擊破城堡後，閒置場次可能幾分鐘才正式結算。** 若最後一筆答案觸發大招預告，之後沒人再操作，alarm 不會排在大招命中時。大螢幕可先算出勝負，但伺服器仍未寫入 `endedAt`、`winner`，學生也可能停在作答畫面。前端備援同樣等到硬截止時間。建議每次改變下一個戰況時間點時重排 alarm，涵蓋大招落地與可致勝的事件結算，並讓前端在算出勝負時請求結算。 [worker/cross.ts:297](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:297>)、[worker/app.ts:2978](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2978>)、[src/cross-live.ts:520](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:520>)

8. **只參加突發事件的學生會從個人結算消失。** 例如一位晚到學生答對兩題事件題和一題加分題，會累積 `sn`、貢獻及星星，但 `pvpResults` 只看普通作答次數。學生最後會看到「這一場你沒有作答」。建議把 `sn` 納入參賽判定，答對總數包含計分事件題，加分星星維持獨立。 [worker/raid-pvp.ts:204](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:204>)、[src/raid-pvp-ui.ts:462](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:462>)

9. **同場次的舊回應能覆蓋較新的題目或署名。** 課堂 PvP 有 route、session、run 檢查，但未使用操作回應的 `revision`。例如學生已作答並移除題目，較早發出的輪詢才回來，就可能把已答題裝回去。隊長送出署名後，若老師先清除、學生再收到延遲的成功回應，也會在本機復原舊署名。建議以場次維護 revision，雙向防止舊推送或舊操作回應覆蓋新狀態，並在換場時清掉上一場的作答回饋。 [src/raid-pvp-act.ts:31](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:31>)、[src/main.ts:3367](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:3367>)

10. **教師換隊後，學生作答卡可能繼續顯示原隊。** `pvpCardKey` 漏掉隊伍本身。學生正在答題、換隊前後皆非隊長且兩隊都沒有署名或號令時，key 可以完全相同，造成迷你戰況更新成新隊，卡片的隊名、角色圖和配色卻維持舊隊。建議把 `mine.team` 納入 key，並以學生開著題目的情境驗證換隊。 [src/raid-pvp-ui.ts:432](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:432>)

## 可記為已知限制

- 同一毫秒先處理計時器，再按動作陣列順序作答。兩隊大招同時命中時固定紅隊先，紅隊若先打到零血，藍隊那發就不落地。這個順序可重播，但有紅隊優勢。匯入資料也沿用陣列順序，未驗證時間是否單調。 [shared/raid-pvp.ts:697](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:697>)、[shared/raid-pvp.ts:839](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:839>)
- 突發事件會延後戰鬥截止、護盾流失、大招及號令。疲乏、合擊與陣型的歷史視窗仍按經過時間老化，一次 40 秒事件就能清空 30 秒疲乏視窗。 [shared/raid-pvp.ts:437](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:437>)、[shared/raid-pvp.ts:564](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:564>)

## 建議

- 現有引擎測試確實驗了 80% 的無條件進位、`39,999`／`40,000` 毫秒邊界，以及事件內加分題對隊伍結算的隔離。分段重播測試關閉了突發事件，建議補上同毫秒作答、事件前後分段重播及還原後重算。 [tests/raid-pvp.test.mjs:183](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp.test.mjs:183>)、[tests/raid-pvp.test.mjs:429](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp.test.mjs:429>)
- API 測試應在事件進行中檢查學生回應的完整資料，而非只看 `state.stats`。目前事件鎖定測試只驗最晚到期時間，接著直接清鎖，應補驗到期前拒絕、到期當下放行。試玩腳本的號令發光與事件橫幅失敗只寫入紀錄，可保留作觀察，另用會使測試失敗的斷言驗收。 [tests/raid-pvp-api.test.mjs:239](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp-api.test.mjs:239>)、[tests/e2e/raid-pvp-playtest.spec.ts:296](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/e2e/raid-pvp-playtest.spec.ts:296>)
- 靜態核對中，學生座號取自登入身分，跨班有課堂權限檢查。抽題回應未見標準答案，署名和題目文字的渲染路徑未發現 XSS。舊十字交乘場次沒有 `pvp` 時仍走原拔河分支，建議保留舊場次載入及結算的回歸測試。
