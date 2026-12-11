# Codex 複審（第 3 輪）— 2026-12-11 紅藍魔王對決

模型 gpt-6.2-sol、reasoning high、read-only；任務：docs/CODEX-RETASK2-2026-12-11-raid-pvp.txt；範圍 6688f14。

## 第 2 輪問題逐條複核

**`6688f14` 仍有合併阻擋。** 唯讀檢查了程式與差異，並在記憶體執行 30 項規則測試、12 項 API 測試，全部通過。額外重播確認了測試未涵蓋的事件名單、題目同步與大招門檻問題。未修改檔案，未啟動伺服器，也未執行瀏覽器端到端或 Cloudflare alarm 實測。

| 第 2 輪項目 | 判定 | 理由 |
|---|---|---|
| 1. 過期事件題 | **部分** | 兩條 API 仍會拒絕已結束事件的題目。課堂 PvP 的 `liveQuestion` 會用本機推進後的戰況隱藏舊題。十字交乘只在合併推播或處理抽題回應時檢查伺服器快照，學生畫面仍可能保留到期題。 [src/raid-pvp-ui.ts:435](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:435>)、[src/cross-live.ts:308](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:308>) |
| 2. 加入或換隊後的事件人數 | **部分** | 事件中的教師換隊已有可重播動作。學生遲到前來選角色或拿題時，分隊會保存，但加入本身沒有動作。若接著直接逾時，仍用舊分母。另重播確認，事件前一刻換隊後，實際紅 4、藍 6，事件仍以紅 5、藍 5 開始，直到下一筆事件作答才更新。 [worker/app.ts:2903](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2903>)、[worker/app.ts:3075](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3075>)、[shared/raid-pvp.ts:415](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:415>)、[shared/raid-pvp.ts:747](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:747>) |
| 3. 學生端直接收到個人作答分布 | **已修** | 單份回應中，他人的假明細只取決於各隊的完成人數、未完成題數總和與答對總數。兩人各對一題和一人全對、一人全錯，在這些總量相同時會產生相同資料。換隊前後的差值另有可識別風險，見下節。 [worker/raid-pvp.ts:237](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:237>) |
| 4. 每次發題的身分核對與 `409` 推播 | **部分** | 十字交乘強制核對當次 `itemId`，兩條會清題的 `409` 都已加上 `X-Classroom-Changed`。課堂前端會送 `q` 和 `tok`，後端卻都只在欄位存在時核對。`tok` 也只取發題毫秒，沒有保證每次發題都唯一。既然功能未部署，可以直接要求當次發題憑證。 [worker/app.ts:2972](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2972>)、[worker/app.ts:3110](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:3110>)、[worker/raid-pvp.ts:180](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:180>) |
| 5. 備份還原 `quorum`、`ws` | **已修** | `restorePvp` 保留並驗證 `quorum`、兩隊 `ws`，也會把 `op: 'team'` 還原為操作。隊長活躍度已排除換隊動作。驗證仍容許 `team` 缺 `ws`，或 `w` 與同隊 `ws` 不一致。 [worker/raid-pvp.ts:99](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:99>)、[worker/raid-pvp.ts:343](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:343>)、[worker/raid-pvp.ts:383](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:383>) |
| 6. 血量與大招精度 | **部分** | 血量仍先取固定精度再判零，大招計量也已移除逐筆千分位捨入。大招仍以浮點數直接比較 `>= 100`，數學上恰好滿格時仍可能漏觸發，見下節。 [shared/raid-pvp.ts:638](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:638>)、[shared/raid-pvp.ts:781](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:781>) |
| 7. 十字交乘提前結算 | **已修** | 記憶體測試中，大屏算出大招擊破城堡後，`maybeSettle` 在 `run.deadline` 前即送出結算請求。伺服器仍依自己的重播結果判定並保存。 [src/cross-live.ts:520](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:520>)、[worker/app.ts:716](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:716>) |
| 8. 只做事件題的個人結算 | **已修** | `sn` 會讓只答事件題的學生進入結算，答對總數加入 `sok`，加分星星另計。API 測試通過。 [worker/raid-pvp.ts:215](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:215>) |
| 9. 舊回應、署名與換場回饋 | **部分** | 作答失敗已用 `id + tok` 清題，舊推播會保留較新的 `mine` 與署名，回饋也已按場次顯示。作答成功分支仍未用 `fresh()`。記憶體測試確認，revision 11 的成功回應晚於 revision 12 時，仍會刪掉同 ID、不同 `tok` 的新題，並套回舊冷卻與回饋。 [src/raid-pvp-act.ts:93](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:93>)、[src/main.ts:3372](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:3372>)、[src/raid-pvp-ui.ts:390](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:390>) |
| 10. 換隊後作答卡重畫 | **已修** | 作答卡 key 仍含隊伍，`refreshPvp` 也已改讀正確的題目欄位索引 `[4]`。 [src/raid-pvp-ui.ts:457](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:457>)、[src/main.ts:2433](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:2433>) |

| 第 2 輪新增阻擋 | 判定 | 理由 |
|---|---|---|
| A. 事件中換隊使全員答完仍達不到 80% | **已修** | `pvp-team` 和 `cross-pvp-team` 都會記下換隊後的名單人數。事件中的 `team` 動作會搬移該生題數與答對數，更新分母後立即再判門檻。用依時序排列的有效動作重播紅藍各 5 人換成紅 3、藍 7，兩隊達標即結算。 [worker/app.ts:2132](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2132>)、[worker/app.ts:2315](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/app.ts:2315>)、[shared/raid-pvp.ts:497](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:497>)、[shared/raid-pvp.ts:747](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:747>) |
| B. 逐筆捨入改變大招時間與舊紀錄重播 | **已修** | 已移除造成上一輪偏差的逐筆捨入。依題示，功能從未部署且沒有正式場次紀錄，因此跨版本保留舊戰況無須阻擋本次合併。現版滿格漏觸發是另一個已重播確認的問題。 [shared/raid-pvp.ts:677](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:677>)、[shared/raid-pvp.ts:844](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:844>) |
| C. 同 revision 保留或裝回作廢題 | **部分** | 已確認十字交乘收到同 revision、且事件已結算的新快照時會清掉舊題。若沒有新推播，本機時鐘跨過 40 秒後，作答卡仍停在 `item`，晚到的 `fetchNext` 回應也只查原始快照。alarm 在事件結束但整場尚未決勝時不會推播，WebSocket 正常的學生端也不會定期輪詢。課堂 PvP 即使把晚到的題寫回 `mine`，`liveQuestion` 仍會在本機已知事件結算時將它隱藏。 [src/cross-live.ts:674](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:674>)、[src/cross-live.ts:759](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/cross-live.ts:759>)、[worker/index.ts:229](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/index.ts:229>)、[src/main.ts:3152](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:3152>) |

## 新發現的阻擋

1. **同題重發後，畫面可能顯示舊選項，但送出新憑證。** `pvpCardKey` 只納入題庫 ID。記憶體測試中，同 ID、不同 `tok`、選項順序交換時，key 完全相同。若另一分頁重發同題，而目前分頁只收到重發後的快照，畫面會沿用舊選項。點擊時作答函式從最新 `mine.question` 取 `tok`，後端就會依新順序判讀舊畫面上的位置。重畫與送出都應綁定同一次發題。 [src/raid-pvp-ui.ts:457](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-ui.ts:457>)、[src/main.ts:2431](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/main.ts:2431>)、[src/raid-pvp-act.ts:87](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/src/raid-pvp-act.ts:87>)
2. **大招計量恰好 100% 仍可能不發動。** 用預設五分鐘規則重播，27 人的藍隊累計答錯 75 次，紅隊理論上得到 `75 × 3 × 12 ÷ 27 = 100%`，引擎卻得到 `99.99999999999991`，`ultAt` 仍為 `null`。門檻需要一致的精度處理，涵蓋答錯加量、自隊蓄力、事件加碼與大招落地後續發。 [shared/raid-pvp.ts:490](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:490>)、[shared/raid-pvp.ts:675](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:675>)、[shared/raid-pvp.ts:785](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:785>)、[shared/raid-pvp.ts:852](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:852>)
3. **單人換隊可把彙總差值對回座號。** 若相鄰兩份事件快照之間只有一位學生被換隊，學生端的 `run.teams` 會指出哪個座號移動。兩隊的作答總量與答對總數也會隨同一人轉移，因此差值可還原這位學生的事件題數及答對數。假明細已消除單份回應中的逐人分布，但兩個模式共用的學生回應仍有這個跨快照的缺口。 [shared/raid-pvp.ts:747](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:747>)、[worker/raid-pvp.ts:237](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:237>)、[worker/raid-pvp.ts:264](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/raid-pvp.ts:264>)、[worker/cross.ts:310](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/worker/cross.ts:310>)

## 可記為已知限制

- 新換隊測試雖通過，但輸入交錯了時間戳，部分動作的 `w` 也與 `ws[team]` 不一致。用時序正確、兩欄一致的紀錄重播，會在 `at + 1013 ms` 達標，測試目前寫的是 `at + 1014 ms`。備份測試另只比對帶 `ws` 的動作筆數，尚未比較還原前後的事件結束時間、血量與勝負。 [tests/raid-pvp.test.mjs:509](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp.test.mjs:509>)、[tests/raid-pvp-api.test.mjs:316](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/tests/raid-pvp-api.test.mjs:316>)
- 同毫秒仍先處理計時器，再依動作陣列順序處理作答。兩隊大招同時落地時紅隊先結算。 [shared/raid-pvp.ts:695](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:695>)、[shared/raid-pvp.ts:858](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/shared/raid-pvp.ts:858>)
- 規則文件仍寫「事件中換隊，已答題算在原隊」，也仍用舊方式描述學生明細。兩處需與修正後的行為對齊。 [docs/RAID-PVP.md:43](<C:/Users/User/我的雲端硬碟/2026數學課/_wt/mck-raid-pvp/docs/RAID-PVP.md:43>)
