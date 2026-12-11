# Codex 審查（第 1 輪）2026-12-11 quad-fit

## 必須修（blocker）

1. **一邊答對時，會公布另一邊尚未選方法的題目的最佳做法。** 全題型混合、`seed=2` 的第一對題，左右的唯一最佳做法都是十字交乘。左邊先答對時，右邊即使還停在選方法畫面，也能從共用大屏的揭曉區看到「題型：十字交乘　最佳做法 ★：十字交乘」，讀屏也會收到這段訊息。建議即時顯示「答對了」與答對題數，等另一邊也鎖定同題號的方法後，再公布題型、最佳做法與該題的 ★。若先答的一方已換題，可留到賽後回顧。新增正式模式 e2e，讓右邊停在選方法，左邊先答對，再查整個對戰畫面的文字與 live region。 [src/quad-duel.ts:172](<src/quad-duel.ts:172>) · [src/quad-duel.ts:546](<src/quad-duel.ts:546>) · [shared/quad-duel.ts:634](<shared/quad-duel.ts:634>) · [tests/e2e/quad-duel.spec.ts:640](<tests/e2e/quad-duel.spec.ts:640>)

2. **配方法會把負的根號化簡干擾磚判對。** 已重現 `types=complete&seed=203` 左側首題 \((x-5)^2=25\)。第二步放入 \(5\) 與 \(-5\)，`judgeStep()` 回傳正確。`equiv` 只比較整組解，會接受 \(5\pm(-5)\)，但這一格要練的是 \(\sqrt{25}=5\)。建議讓根式格驗證所要求的主平方根，並保留符合規則的等價寫法。既有單測的 `rt2` 判準也只比較解集合，新增單測則只驗第一步的干擾磚，兩者都會放過這個案例。 [shared/quad-steps.ts:348](<shared/quad-steps.ts:348>) · [tests/quad-steps.test.mjs:119](<tests/quad-steps.test.mjs:119>) · [tests/quad-steps.test.mjs:286](<tests/quad-steps.test.mjs:286>)

## 建議修（should-fix）

1. **字型載入完成與元素重新可見時，應再量一次。** `clientWidth` 扣掉左右內距的算法合理，但 KaTeX 若在 `fitStep()` 之後才載入，字寬可以改變而沒有 `resize`。若量測時祖先是 `display:none`，可用寬度會是負值，程式會留下 `k=0.25` 和 `qd-tight`，顯示時也未必有事件重算。目前凍結只改透明度與指標事件，暫停和倒數用覆蓋層與 `inert`，這三種狀態本身仍可安全量測。建議跳過零寬量測，在模板插入後用 `document.fonts.ready` 排程重算，並在容器恢復尺寸時再量。一般 hash 換頁已有移除兩個監聽與取消 rAF 的路徑。建議在 rAF 回呼再驗證 `alive()`，發現根節點已卸載時統一走 `teardown()`。 [src/quad-duel.ts:223](<src/quad-duel.ts:223>) · [src/quad-duel.ts:241](<src/quad-duel.ts:241>) · [src/quad-duel.ts:356](<src/quad-duel.ts:356>) · [src/quad.css:317](<src/quad.css:317>)

2. **縮到下限後，仍可能有格子被截。** 375px 視窗下，扣掉分隔線後每半邊至多 184.5px。負判別式的 `qf1` 是平排，光三個 44px 格子、11 個 4px 間距與 12px 模板內距就要 188px，還沒算數學符號。`qd-tight` 只讓分子和根號內換行，這一步沒有這兩個容器，第二次量測失敗也沒有後續處理。建議讓平排公式在運算子處分行，括號與格子留在同一組，最後以實際裁切容器的邊界確認可見範圍。格子的 CSS 下限確實是 44×44px，但被裁切時，可觸區會小於這個尺寸。 [src/cross.css:743](<src/cross.css:743>) · [shared/quad-steps.ts:274](<shared/quad-steps.ts:274>) · [src/quad.css:141](<src/quad.css:141>) · [src/quad.css:193](<src/quad.css:193>) · [src/quad-duel.ts:378](<src/quad-duel.ts:378>)

3. **\(x^2=b\) 還會要求兩邊同除以 1。** `types=complete&seed=9` 的右側首題是 \(x^2=26\)，選配方法後先填回 \(x^2=26\)，左側的 \(2x^2=4\) 才需要同除。建議 `a===1` 時直接進開平方，並同步讓 `methodsKey` 區分原式是否需要同除，避免改完後同一對題的操作量不同。現行兩法的 `best`、`valid`、★ 與配對一致，平方右側為負時也走 `rt9` 判無解。唯讀重算的 `FASTEST` 與現有斷言一致，若移除同除步驟，再重跑題量估計。 [shared/quad-steps.ts:329](<shared/quad-steps.ts:329>) · [shared/quad-duel.ts:784](<shared/quad-duel.ts:784>) · [tests/quad-types.test.mjs:46](<tests/quad-types.test.mjs:46>)

4. **新 e2e 能抓原本的 `c` 格截斷，但有幾個會誤過的情境。** `fitCheck()` 量的是外層 `.qd-pad`，格子或磚落在面板內、卻被內層 `.qd-body` 裁掉時，矩形檢查仍可通過。尺寸又都在開局前設定，移除 resize 或 fullscreen 監聽，測試仍可能全綠。1920×1080 的案例確實走滑鼠拖放，點選也走指標流程，但沒有驗觸控或鍵盤。建議拿正在填的 `qf1` 改變視窗尺寸，分別量空模板與半填模板，檢查 `.qd-body` 內的可見範圍與 `elementFromPoint()` 命中，再用 Tab、Enter 驗證重畫後的焦點。另在正式模式檢查方法按鈕的樣式及 ARIA 屬性，目前整組 `.qd-methods` 被移除後才掃描，會漏掉誤加在按鈕上的最佳做法標記。 [src/quad.css:48](<src/quad.css:48>) · [src/quad-duel.ts:341](<src/quad-duel.ts:341>) · [src/quad-duel.ts:794](<src/quad-duel.ts:794>) · [tests/e2e/quad-duel.spec.ts:547](<tests/e2e/quad-duel.spec.ts:547>) · [tests/e2e/quad-duel.spec.ts:654](<tests/e2e/quad-duel.spec.ts:654>)

## 可以不修（nit）

1. **頂部「題型」可改為「本局範圍」。** 它列的是教師勾選的集合，單選時名稱自然與當題題型相同。選法前的 `data-index` 只表示題序，側邊 `data-method` 為空，`.qd-lines` 尚未出現。改頂部用語即可讓教師設定與答對後揭曉的「題型」更容易區分。 [src/quad-duel.ts:310](<src/quad-duel.ts:310>) · [src/quad-duel.ts:407](<src/quad-duel.ts:407>) · [src/quad-duel.ts:635](<src/quad-duel.ts:635>)

以 `485b64a` 為基準完成唯讀審查。TypeScript 檢查通過，三份二次方程式單測在記憶體中執行共 24 項通過。未重跑瀏覽器 e2e，也未在實機大屏驗證。
