# Codex 複審（第 3 輪確認）：解一元二次方程式雙人大屏對戰

- 日期：2026-12-09；模型 gpt-6.2-sol、reasoning high、唯讀；任務檔 docs/codex-rereview2-task-quad-duel.txt

## 阻擋（合併前必修）

- **180 秒測試局仍會重複出題。** 三段備援已保住左右不同題、有實根時左右不同解，`time=600` 也已回到預設 120 秒。但 `freeze=0` 仍可用，每 250 毫秒答錯一次就能超過回歸測試的 400 對。以 `focus=formula&seed=18260&time=180&test=1&freeze=0` 跑實際遊戲邏輯與模擬時鐘，左方第 521 題和第 680 題都是 `4x²+5x+4=0`，重出時畫面還剩 11 秒。900 對的測試只檢查單對左右與正解唯一性，因此沒抓到這個重複。請讓最短換題間隔與時長上限一起約束題量，或在無法配出全新題目時結束出題，並用這組設定補回歸。 [shared/quad-duel.ts:571](shared/quad-duel.ts:571)、[shared/quad-duel.ts:613](shared/quad-duel.ts:613)、[src/quad-duel.ts:271](src/quad-duel.ts:271)、[tests/quad-duel.test.mjs:135](tests/quad-duel.test.mjs:135)

## 應修

- **交接紀錄寫錯跨類別的時長行為。** 背景更新確實會跳過 `quad` 類別，保留原本的卡片、焦點與入口網址。但切換類別會以 `preserve=false` 重建卡片，切回時仍是 120 秒。請修正「從其他類別切回時用」的記載。 [docs/REVIEW-2026-12-09-quad-duel.md:83](docs/REVIEW-2026-12-09-quad-duel.md:83)、[src/main.ts:488](src/main.ts:488)、[src/main.ts:3457](src/main.ts:3457)、[src/main.ts:3828](src/main.ts:3828)

## 建議

- **補鍵盤與背景回應的瀏覽器回歸。** 模擬焦點確認答對和答錯換題後都能回到該側首個選項，焦點已移到其他控制項時也會保留。暫停會聚焦「繼續」，恢復後回到「暫停」。本輪未重跑瀏覽器 E2E，現有案例也未控制背景回應在入口取得焦點後才抵達。 [src/quad-duel.ts:172](src/quad-duel.ts:172)、[src/quad-duel.ts:349](src/quad-duel.ts:349)、[src/quad-duel.ts:383](src/quad-duel.ts:383)、[tests/e2e/quad-duel.spec.ts:94](tests/e2e/quad-duel.spec.ts:94)
- **讓單元測試直接比對解集合。** 本輪用判別式與韋達定理枚舉 18 種題型的 6,839 組有效生成輸入，每題恰好一個正確選項，且與標記一致。現有測試仍會先排除 `one`，建議讓它也能判定單值選項與重根是否等價。 [shared/quad-duel.ts:501](shared/quad-duel.ts:501)、[tests/quad-duel.test.mjs:19](tests/quad-duel.test.mjs:19)

已比對相對 `main` 的差異及未追蹤檔。TypeScript 型別檢查通過，10 項單元測試以記憶體載入方式執行皆通過。
