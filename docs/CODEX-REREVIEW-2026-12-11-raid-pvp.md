# Codex 複審（第 2 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK-2026-12-11-raid-pvp.txt；範圍 4339c1b。

## 上一輪阻擋逐條複核

`4339c1b` 仍有合併阻擋。10 項中 **3 項已修、7 項部分修復**。本次以唯讀方式檢查差異與呼叫路徑，`git diff --check` 通過，並在記憶體中重播換隊及大招計量案例。未執行完整測試套件或啟動伺服器。

| # | 判定 | 理由 |
|---|---|---|
| 1 | **部分** | 兩條 API 都會在出題時加上 `sg`，並在事件結算後拒絕該題，避免直接計成普攻。學生端仍可能保留已作廢的題目，或被延遲的抽題回應裝回，詳見下方。 [worker/app.ts:2970](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2970>)、[worker/app.ts:3108](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3108>) |
| 2 | **部分** | 下一筆事件作答會用 `ws` 更新兩隊人數，已答題也會留在第一次作答的隊伍。加入或換隊本身仍未記入重播，若此後直接逾時，補血仍可能用舊人數。換隊後取各隊人數最大值，也會使門檻與作答歸屬不一致。 [shared/raid-pvp.ts:420](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:420>)、[shared/raid-pvp.ts:497](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:497>)、[worker/app.ts:2131](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2131>) |
| 3 | **部分** | `pvpSurgeForStudent` 已移除他人的座號與加分答對數，但仍逐人傳送 `team`、`n`、`ok`。即使兩隊彙總相同，學生仍能區分「兩人各答對一題」和「一人全對、一人全錯」。十字交乘共用這份回應。學生端所需資料是兩隊彙總與自己的明細。 [worker/raid-pvp.ts:236](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:236>)、[worker/cross.ts:310](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:310>) |
| 4 | **部分** | 十字交乘已先核對每次發題的 `itemId`，再判斷是否作廢。課堂 PvP 的 `q` 仍可省略，而且是可重抽的題庫 ID。重抽同一題時選項會重新洗牌，舊答案仍可能通過 ID 核對。兩條會寫入作廢狀態的 `409` 也都缺 `X-Classroom-Changed`，其他分頁收不到這次變更推送。 [worker/app.ts:2966](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2966>)、[worker/app.ts:3106](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3106>)、[worker/raid.ts:72](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid.ts:72>)、[worker/index.ts:114](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/index.ts:114>) |
| 5 | **已修** | `restorePvp` 保留並驗證 `quorum` 和 `ws.red`、`ws.blue`。舊備份缺 `quorum` 時沿用 100% 門檻，缺 `ws` 時仍可用舊動作的 `w` 重播。 [worker/raid-pvp.ts:325](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:325>)、[worker/raid-pvp.ts:378](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:378>)、[shared/raid-pvp.ts:427](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:427>) |
| 6 | **部分** | `hurt` 先取固定精度再判零，已修正上一輪的零血殘值。大招計量逐筆捨入則會改變 100% 的觸發時點，詳見下方重播結果。 [shared/raid-pvp.ts:637](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:637>)、[shared/raid-pvp.ts:834](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:834>) |
| 7 | **部分** | 正式 alarm 路徑已修。`crossPvpDue` 在事件中取事件結束時間，平時取戰鬥時限和兩隊大招落地的最早時間。送出後會重排，alarm 判出勝負後會保存並推送。前端備援仍等到 `run.deadline` 才請求結算。 [worker/cross.ts:298](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:298>)、[worker/app.ts:2987](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2987>)、[worker/index.ts:229](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/index.ts:229>)、[src/cross-live.ts:520](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:520>) |
| 8 | **已修** | `pvpResults` 以 `sn` 納入只做事件題的學生，答對總數加入 `sok`，加分星星維持獨立。 [worker/raid-pvp.ts:210](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:210>) |
| 9 | **部分** | 角色、抽題、署名的操作回應已有 revision 檢查。作答成功仍可套用舊的冷卻與回饋，作答失敗會直接清掉目前題目。較舊推送只保留 `mine`，仍可覆蓋本機剛更新的 `run.sign`。換場也未清除全域 `pvpLocal.flash`。 [src/raid-pvp-act.ts:49](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:49>)、[src/raid-pvp-act.ts:93](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:93>)、[src/main.ts:3371](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:3371>) |
| 10 | **已修** | `pvpCardKey` 已納入隊伍。學生開著原題時，單獨換隊就會改變 key，使隊名、角色圖與配色重畫。 [src/raid-pvp-ui.ts:438](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:438>)、[src/raid-pvp-ui.ts:449](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:449>) |

## 新發現的阻擋

1. **換隊可使全員答完仍達不到 80%。** 記憶體重播確認，紅藍各 5 人都答完第一題後，將兩名紅隊學生換到藍隊，再讓 10 人答完。作答歸屬仍是紅 5、藍 5，`Math.max` 卻把事件人數留在紅 5、藍 7，結果藍隊需要 6 人完成，只能等到逾時。事件分母和完成數應使用同一份可重播的事件名單，換隊生效時點也應套用於兩者。 [shared/raid-pvp.ts:424](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:424>)、[shared/raid-pvp.ts:502](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:502>)

2. **逐筆取千分位會改變同一份紀錄的大招時間。** 用兩個 commit 重播同一串作答，父版在第 `16,740 ms` 排定紅隊大招，`4339c1b` 則停在 `99.998%`，沒有排定落地。新版對同一輸入仍可決定性重播，但相同 `v: 1` 的舊紀錄跨版本會得到不同戰況。應保留足夠的計量精度，並以規則版本保護既有場次的重播結果。 [shared/raid-pvp.ts:174](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:174>)、[shared/raid-pvp.ts:772](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:772>)、[shared/raid-pvp.ts:834](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:834>)

3. **事件逾時後，同 revision 仍可保留或裝回作廢題。** 40 秒到期由時間推進判定，revision 可以維持原值。十字交乘收到同 revision 且已省略題目的伺服器畫面時，`mergeCrossPush` 會把本機舊題補回。課堂 PvP 則會接受同 revision 的延遲抽題成功回應，即使稍早收到的伺服器畫面已移除該題。題目有效性應一併核對發題身分及事件編號，讓逾時後的畫面直接回到選招。 [worker/cross.ts:523](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:523>)、[src/cross-live.ts:761](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:761>)、[worker/raid-pvp.ts:263](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:263>)、[src/raid-pvp-act.ts:65](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:65>)

## 可記為已知限制

- 新增隊伍欄位後，題目 ID 移到 key 的索引 `[4]`，`refreshPvp` 仍讀 `[3]`。同角色換題時會重畫，但原本自動捲回題目頂端的行為會失效。 [src/raid-pvp-ui.ts:449](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:449>)、[src/main.ts:2432](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:2432>)
- 原有的同毫秒順序仍保留：先處理計時器，再依動作陣列順序作答。兩隊大招同時落地時，紅隊先結算。 [shared/raid-pvp.ts:709](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:709>)、[shared/raid-pvp.ts:846](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:846>)
- 還原測試目前核對 `quorum` 和帶 `ws` 的動作筆數。備份往返後的事件結束時間、血量與勝負，以及 Cloudflare alarm 的實際執行，仍待驗證。 [tests/raid-pvp-api.test.mjs:306](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp-api.test.mjs:306>)
