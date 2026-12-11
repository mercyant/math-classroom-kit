# 審核交接 — 2026-12-11 紅藍魔王對決（feat/raid-pvp）

分支：`feat/raid-pvp`（工作樹 `_wt/mck-raid-pvp`），基準 main `f4c9c98`。未 push、未部署。

## 範圍

1. **戰況引擎** `shared/raid-pvp.ts`：兩隊城堡（各 1000 血），三招＝三種題型（普攻＝記憶、護盾＝理解、大招＝應用），
   疲乏、角色被動、隊長號令（+20% 20 秒、冷卻 40 秒）、背水一戰（血量 < 50% 大招計量 ×4）、決戰時刻（最後 60 秒 ×1.5）。
   決定性重播：`pvpReplay(config, actions, t)`；伺服器只存動作，各裝置推算同一個戰況。
2. **突發事件**（同檔）：每場 3 次（決戰前那一段的 25／50／75%，依種子 ±15 秒），依序記憶 → 理解 → 應用；
   事件中戰鬥暫停（計時、護盾流失、大招預告、號令都延後），每人只算前 2 題；
   **2026-12-11 老師決定**：兩隊做完 2 題的人數都達到 80%（無條件進位）或滿 40 秒就結算（`surge.quorum`、`surge.max`）；
   做完 2 題後可以做同一類的加分題（`by[seat].bonus` → `stats.bonus`，只加個人 ✨，不影響隊伍答對率／補血／加碼／結算時間）。
   舊場次的設定沒有 `quorum`，照舊「全員做完」。
3. **伺服器** `worker/raid-pvp.ts`、`worker/app.ts`：分隊（依學習紀錄蛇形分隊）、角色（開戰後換角色冷卻 20 秒）、抽題作答
   （答錯鎖 5 秒、大招 3 秒、事件中 2 秒）、號令與署名（8 字、過濾）、老師換隊／換隊長／清署名／提早發動突發事件、遊戲區開戰、備份與 CSV。
4. **十字交乘**（`worker/cross.ts`、`src/cross-live.ts`）：原本的「拔河」改成紅藍對決（三種重點各是一招），
   共用引擎與畫面；舊的拔河場次照舊。
5. **畫面** `src/raid-pvp-ui.ts`、`src/raid-pvp-act.ts`、`src/raid-pvp.css`：大螢幕兩座城堡、六個角色 SVG、
   三種角色排行榜（守護／突擊／術者，兩隊合排前 5）、學生作答卡、隊長區、突發事件畫面（含加分題畫面與兩隊即時完成人數）。
6. **模擬** `scripts/raid-pvp-sim.ts`（平衡情境 A～D）、`scripts/raid-pvp-tourney.ts`（7 種策略循環賽）；
   遊戲性分析見 `docs/PLAYTEST-2026-12-11-raid-pvp.md`。

## 測試

- 單元：`tests/raid-pvp.test.mjs`、`tests/raid-pvp-api.test.mjs`、`tests/cross-pvp.test.mjs`（全部 `node --test tests/*.test.mjs`）。
- e2e：`tests/e2e/raid-pvp.spec.ts`、`tests/e2e/cross-pvp.spec.ts`、`tests/e2e/cross-live.spec.ts`；
  實機試玩 `tests/e2e/raid-pvp-playtest.spec.ts`（`PVP_PLAYTEST=1` 才跑）。

## 想請審核特別看

- 重播決定性：`pvpReplay` 在事件中暫停、80% 門檻、加分題下，各裝置與伺服器算出的戰況是否一致（浮點、排序、同一毫秒）。
- 伺服器擋題：事件中只能抽那一類；事件開始前抽的別類題目作廢；做完 2 題後的加分題不能影響隊伍；鎖定時間。
- 學生端只拿到自己的 stats，拿不到答案。
- 十字交乘舊場次（沒有 `pvp`）不受影響。
- 與 main 可能衝突的檔案：`src/main.ts`、`worker/app.ts`、`shared/types.ts`、`src/cross-live.ts`、`worker/cross.ts`。
