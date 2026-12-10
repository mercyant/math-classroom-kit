# 審核交接：解一元二次方程式・雙人大屏對戰（八上第 4 章）

## 需求
老師（2026-12-09）：「我現在上第四章，也需要可以大屏對戰的遊戲，幫我設計並新增」。
本學期八上第 4 章＝一元二次方程式（4-1 因式分解法、4-2 配方法與公式解、4-3 應用問題）。參考既有「十字交乘雙人大屏對戰」。

## 改了哪些檔
- 新增 `shared/quad-duel.ts`：出題、判定、化簡、排版片段、設定（純邏輯，無 DOM）。
- 新增 `src/quad-duel.ts`：大屏畫面（#/games/quad-duel?focus=&time=&seed=），殼沿用 `cross.css` 的 `.xd-*`，計時／勝負沿用 `shared/cross-duel.ts` 的 `CrossDuelTimer`、`crossDuelClock`、`crossDuelWinner`、`crossDuelResultText`。
- 新增 `src/quad.css`：方程式與四個選項的版面。
- 新增 `tests/quad-duel.test.mjs`。
- 修改 `src/main.ts`：遊戲區多一個類別「解一元二次方程式對戰（八上 4-1、4-2）」、路由 `/games/quad-duel`（放在 `/games/cross-duel` 前面）。
- 沒有動 worker、資料契約、D1、教材。

## 設計重點
- 玩法：左右兩人各一題方程式＋四個「解集合」選項，點一下作答（pointerdown，兩人同時點互不影響；鍵盤 click detail=0 也可）。
- 答對：+1、0.7 秒後換題。答錯：標紅、虛線標出正確答案、該側凍結 3 秒（暫停時倒數停住），之後換下一題、不得分。理由：四選一若可重選，亂猜划算；改成錯了換題，亂猜期望值低於真解。
- 重點：factor（十字交乘、提公因式 ax²+bx=0 與 ax²=kx、完全平方重根、平方差 kx²−m²、首項不為 1、(px+q)(rx+s)=0）、sqrt（ax²=b、(x+p)²=q、(ax+b)²=c，有理／無理、右邊負數→無解）、formula（a=1 與 a≠1 無理根、重根、無解）、mix。
- 干擾選項＝常見錯誤：根的正負號、漏 ±、漏 x=0（同除 x）、忘了開平方、公式解分母寫 a、判別式寫成 b²+4ac、只取正根；不足 3 個時用「把正確答案挪一點」補。
- 公平：第 i 題兩邊同 kind、同 shape，數字不同；整局（兩邊合起來）方程式不重複；同 seed 可重現。
- 4-3 應用問題不納入（文字題不適合秒答對戰）。

## 已驗證（雲端容器）
- `node --test tests/quad-duel.test.mjs`：8 項通過。逐題代回驗證正確答案、**每個干擾選項都不是完整解集合（防多重正解）**、四選項互異、兩邊同題型不同題、80 回合不重複、可重現、每個題型都出得到。另做 300 seed×3 重點×100 題＝9 萬題模糊測試：0 重複、0 多重正解。
- `tsc --noEmit`（只含新檔）通過。
- Playwright（1920×1080、1366×768、1024×1366）：答對計分、答錯凍結＋看答案＋換題、凍結中點擊無效、暫停時凍結不結束、時間到結算一次、選項不溢出、無 console 錯誤。

## 本機整合驗證（2026-12-09，worktree `feat/g8-4-quad-duel`，Windows＋Edge）
- `main.ts.patch` 以 `git apply --ignore-whitespace` 直接套上，無衝突。
- `npm run check`：通過（含既有全部單元測試與 build）。
- `node --test tests/quad-duel.test.mjs`：8／8 通過。
- 新增 `tests/e2e/quad-duel.spec.ts`：遊戲區→類別卡→對戰卡→`?focus=mix&time=10&seed=5&test=1&freeze=1500`→左邊依 `data-correct` 答對計分換題；右邊答錯看到 `qd-wait`、凍結中再點無效、凍結後換題、分數不變；時間到 `qd-result`、最終分數一致；無 console error。
- `PW_CHANNEL=msedge npx playwright test tests/e2e/quad-duel.spec.ts tests/e2e/games.spec.ts tests/e2e/cross-duel.spec.ts`：21／21 通過。games.spec 沒有寫死類別數量，不需修改。

## 沒驗證
- 實體觸控大屏兩人同時點擊（e2e 只用 dispatch pointerdown 模擬）。

## 要特別審的地方
1. `shared/quad-duel.ts` 的 `pm()`／`one()` 化簡與 `answerKey` 是否可能讓兩個數學上相同的解集合有不同 key（導致「多重正解」逃過去重）。
2. 各題型干擾選項是否有可能與正確答案相同解集合卻沒被濾掉。
3. `src/quad-duel.ts` 答錯凍結與暫停／結束／再來一局的計時器互動（round 世代檢查）。
4. 截止時間核對：`choose()` 與 `nextQuestion()` 皆先 `inTime()`。

## Codex 審核處理（第 1 輪，docs/CODEX-REVIEW-2026-12-09-quad-duel.md）

### 阻擋（已修）
1. **同一局重出原題／左右同解**（`focus=sqrt&seed=18260` 重出 `4x²＝196`；`seed=0` 第 9 題 `x²＝81` 對 `6x²＝486`）— 採用。
   - `shared/quad-duel.ts` 新增 `polyKey()`：移項成 Ax²＋Bx＋C、約去公因數、首項化正，`QuadItem.key` 改用它，所以等價方程式算同一題。
   - `quadDeck()`：同一對左右的解集合不得相同（兩邊都是「無解」題型時例外，因為該題型答案必為無解，不構成抄答案）；指定題型 60 次內湊不出新題時，兩邊**一起**改用同一重點的其他題型（仍同題型、公平）；全部用完才允許重複（題池遠大於一局，實際到不了）。
   - `tests/quad-duel.test.mjs` 新增回歸測試：上述兩個 seed＋6 個 seed×4 重點，各 150 對，檢查不重複、恰好一個正解、左右不同解。
2. **截止瞬間按暫停卡在 0:00** — 採用。`pause()` 改用同一個時間戳 `t` 判斷截止與暫停；已截止就直接 `finish()`。

### 應修（已一併修）
- **暫停期間答對那一側仍換題** — 採用。答對後的 0.7 秒換題延遲改成和凍結一樣可暫停（`armAdvance`，暫停時保存剩餘毫秒、繼續後接著算）；`nextQuestion()` 只在 `play` 階段執行。e2e 新增「答對後立刻暫停，暫停 1.2 秒不換題，繼續後才換」。
- **右鍵也會計分** — 採用。滑鼠只接受主鍵（`pointerType==='mouse' && button!==0` 不算）。e2e 新增右鍵不計分。
- **鍵盤焦點** — 部分採用：非 `play` 階段（設定、倒數、暫停、結算）把題區設為 `inert`；鍵盤作答後換題時，若焦點原本在該側，送回該側第一個選項。
- **遊戲區背景更新重設卡片時長** — 採用。`renderGamesStage(preserve)` 比照十字交乘保留 `qd-card-time` 並觸發 change 更新入口連結。

### 不採用／另案處理
- **「放開才提交、滑出取消」**：不採用。本遊戲刻意沿用十字交乘對戰的 pointerdown 即時作答，是為了兩人同時在大屏點擊時都能即時算分；放開才提交在多點觸控大屏上較易被手勢或 pointercancel 吃掉。誤觸的代價是 3 秒凍結，屬遊戲規則。列為另案觀察（實體大屏試用後再決定）。
- **建議：有理單值 `one` 與重根 `double` 共用去重鍵**：目前生成器不會讓 `one` 成為正解（`one` 只當「漏一個根」的干擾項），且測試已獨立以根的個數判定恰好一個正解；另案處理。
- **建議：路由精確比對**：已改為 `/^\/games\/quad-duel(\?|$)/`。
- **建議：長分數選項在窄視窗換行**：大屏與 1366 寬已驗證不溢出；窄視窗（手機）非目標裝置，另案處理。
- e2e 另新增：從卡片選 60 秒＋混合進場，設定畫面帶入 60 秒與混合。

### 修後驗證
- `npm run check`：262 通過、0 失敗。
- `node --test tests/quad-duel.test.mjs`：9／9。
- `PW_CHANNEL=msedge npx playwright test tests/e2e/quad-duel.spec.ts tests/e2e/games.spec.ts tests/e2e/cross-duel.spec.ts`：22／22。

## Codex 審核處理（第 2 輪，docs/CODEX-REREVIEW-2026-12-09-quad-duel.md）

Codex 確認第 1 輪兩個阻擋已修（模擬時鐘驗證截止前 1 ms／恰好／之後 1 ms 都只結算一次；`armAdvance`、右鍵、路由正確；獨立核對 126 萬題皆恰好一個正解），並認可「按下即作答」「窄視窗另案」兩項不採用理由。

### 阻擋（已修）
- **超長局（`test=1&time=600`）仍會重出題、左右同解**：原因是 60 次試抽失敗後的備援直接放入未檢查的一對。採用：
  - `quadDeck()` 改成三段：60 次（嚴格）→ 400 次（嚴格，所有同重點題型）→ 400 次（只放寬「整局不重複」，左右仍不同題、不同解）。備援不再放未檢查的題。
  - 測試時長上限由 600 秒改成 180 秒（＝正式最長局），`test=1&time=600` 會回到預設 120。
  - 回歸測試：4 重點 × 7 個 seed（含 18260、0）各 400 對整局不重複（180 秒每邊最多約 260 題）；`seed=18260/formula` 900 對左右皆不同題、不同解、每題恰好一個正解。

### 應修（已修）
- **鍵盤作答後焦點復原落空**：作答當下（click detail＝0）記下 `kbSide`，換題時若焦點仍在 body 或該側，送回該側第一個選項；暫停時焦點移到「繼續」，繼續後回到「暫停」鈕。
- **背景更新可能打斷操作**：在「解一元二次方程式對戰」類別時，背景資料更新不重繪遊戲區（此卡內容與後端資料無關）。`renderGamesStage(preserve)` 的時長保留邏輯仍保留，作為日後若改成會重繪時的保險；切換類別（preserve＝false）重建時會回到 120 秒，這是既有十字交乘卡相同的行為。

### 另案處理（已知限制）
- 截止三個邊界、`/games/quad-duel-extra` 的自動化測試：邏輯已由 Codex 用模擬時鐘確認，e2e 未加（瀏覽器內很難精準控制到毫秒）。
- 單元測試改用「根的個數與數值」而非標籤比對 `one`：目前生成器不會產生與重根等價的 `one` 選項，另案改寫。
- 鍵盤 Tab／Enter／空白鍵的完整 e2e：目標裝置是觸控大屏，另案補。
- 實體觸控大屏雙人同時點擊、窄視窗長分數排版。

### 修後驗證
- `npm run check`：263 通過、0 失敗。
- `node --test tests/quad-duel.test.mjs`：10／10。
- `MCK_PORT=8831 PW_CHANNEL=msedge npx playwright test tests/e2e/quad-duel.spec.ts tests/e2e/games.spec.ts tests/e2e/cross-duel.spec.ts`：22／22。（8787／8797 被本機其他 worktree 的開發伺服器佔用，`reuseExistingServer` 會誤用它們，所以改 8831。）

## Codex 審核處理（第 3 輪確認，docs/CODEX-REREVIEW2-2026-12-09-quad-duel.md）

Codex 確認第 2 輪的三段備援、時長上限、kbSide 焦點、暫停焦點、背景不重繪都已修好；以判別式與韋達定理枚舉 6,839 組生成輸入，每題恰好一個正確選項。

- **阻擋：測試掛勾 `freeze=0` 可在 180 秒內超過 400 對而重出題**（只有 `test=1` 才到得了，正式局凍結 3 秒、答對 0.7 秒換題）。採用：測試用 `freeze` 下限改為答對換題間隔 700 ms，所以任何設定下 180 秒每邊最多 258 題，在已驗證「整局不重複」的 400 對以內；單元測試加上這個上界斷言。另以 2,000 個 seed × 4 重點 × 260 對做模糊測試：0 重複、0 左右同解。
- **應修：交接檔對跨類別時長的描述不正確** — 已更正（切換類別會回到 120 秒，與十字交乘卡相同）。
- **建議**（鍵盤／背景回應的瀏覽器回歸、單元測試直接比對解集合）— 列入另案處理。
- 依協調指示審核以 2 輪為上限，本輪為額外確認；此阻擋修正後未再送 Codex 第 4 輪，修正內容僅限測試參數下限與一條斷言。

### 最終驗證
- `npm run check`：263 通過、0 失敗。
- `node --test tests/quad-duel.test.mjs`：10／10。
- `MCK_PORT=8831 PW_CHANNEL=msedge npx playwright test tests/e2e/quad-duel.spec.ts tests/e2e/games.spec.ts tests/e2e/cross-duel.spec.ts`：22／22。
