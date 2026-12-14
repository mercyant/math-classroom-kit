# Codex 審核：雷射筆一開就一直顯示的修正（2026-12-09，第 1 輪）

> 模型 gpt-6.2-sol、reasoning high、read-only。以下為 Codex 最終回覆原文。

**審核結論：目前有 4 項阻擋，建議修正後再合併。** 本次比對工作區與 `HEAD`，並以記憶體中的事件模擬執行 `Whiteboard`。`git diff --check HEAD` 通過。全程唯讀，未重跑會產生檔案的 Playwright E2E 或 `npm run check`，也未使用實體觸控裝置驗證。

## 【阻擋（合併前必修）】

1. **漏掉結束事件時，紅點、游標與動畫可能卡住。** 若白板未收到 `pointerup`、`pointercancel` 或 `lostpointercapture`，失焦也沒有收尾。模擬放開後再過 3 秒，軌跡已淡完，紅點仍在、游標仍是 `none`，`requestAnimationFrame` 也持續排程。此時下一次觸控若拿到新的 `pointerId`，會被當成第二指拒絕。若指標捕捉失敗後收到 `pointerleave`，則只會清紅點，仍會留下舊的 `pointerId` 和 `none`。需讓這些中斷路徑進入同一個收尾流程。 [src/board.ts](/C:/Users/User/mck-stage-focus/src/board.ts:47) · [觸控 ID 與捕捉處理](/C:/Users/User/mck-stage-focus/src/board.ts:90)
2. **第二指抬起會清掉第一指的紅點。** 第一指按住不動、第二指在同一畫布點一下時，`up()` 會忽略第二指，但後續 `pointerleave` 沒有比對 `pointerId`，會直接清掉共用的 `tip`。模擬確認第一指仍按住時紅點已消失，游標狀態仍是 `none`，要等第一指再移動才會畫回來。 [src/board.ts](/C:/Users/User/mck-stage-focus/src/board.ts:52) · [W3C `pointerleave` 規範](https://www.w3.org/TR/pointerevents3/#the-pointerleave-event)
3. **滑鼠與觸控筆先畫了軌跡，才檢查是否已放開。** 漏掉抬筆後，第一個 `buttons === 0` 的懸停事件會先被寫進軌跡，再呼叫 `finish()`，因此可能從最後接觸點畫一段線到懸停位置。滑鼠同時按左右鍵再放開左鍵時，`buttons` 仍是 `2`，紅點也會繼續顯示。觸控筆抬起筆尖但仍按著側鍵有同樣問題。應在記錄軌跡前檢查 `buttons & 1`。 [src/board.ts](/C:/Users/User/mck-stage-focus/src/board.ts:125) · [W3C `buttons` 規範](https://www.w3.org/TR/pointerevents3/#the-buttons-property)
4. **既有 `radicals.spec.ts` 仍要求懸停留下軌跡。** 課本截圖放大的測試選取雷射後只呼叫 `mouse.move()`，接著要求 1.5 秒後仍有軌跡。依新版邏輯，該斷言會失敗。應改成按下、拖曳、放開，再驗證軌跡仍可見且最後清空。 [radicals.spec.ts](/C:/Users/User/mck-stage-focus/tests/e2e/radicals.spec.ts:261)

## 【應修／建議（可另案處理）】

- **工具切換仍沿用上一個工具的按住狀態。** 按住時重選雷射，下一次移動會讓紅點和 `crosshair` 同時出現。若改選橡皮擦，模擬確認原本的觸控移動可以擦除筆跡，且未建立復原快照。這是既有的跨工具狀態問題。一般操作下，畫筆、橡皮擦及聚光的分支未見本次差異造成的回歸。 [工具切換](/C:/Users/User/mck-stage-focus/src/board.ts:60) · [橡皮擦分支](/C:/Users/User/mck-stage-focus/src/board.ts:156)
- **補上逐幀斷言與瀏覽器原生觸控流程。** 新測試能抓到懸停誤畫和最後的殘影，但滑鼠測試等軌跡淡完才放開，觸控測試則只檢查最後全透明。兩者都無法驗證放開後第一幀已無紅點、軌跡仍可見，以及游標確實從 `none` 恢復為 `crosshair`。合成觸控也未走瀏覽器的指標捕捉流程。補測時可一併涵蓋取消、失去捕捉、多指與按住時重建白板。 [滑鼠測試](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:69) · [觸控測試](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:110)

正常收到同一指標的 `pointerup`、`pointercancel` 或 `lostpointercapture` 時，模擬確認下一幀會移除紅點並恢復十字游標，軌跡到期後會先清畫布再停止排程。白板銷毀時也會取消待執行的動畫幀並移除雷射畫布。 [收尾與重畫](/C:/Users/User/mck-stage-focus/src/board.ts:163) · [白板銷毀](/C:/Users/User/mck-stage-focus/src/board.ts:368)

---

# 第 2 輪複審（Codex 最終回覆原文）

## 【阻擋（合併前必修）】

1. **首輪第 1 項仍有缺口。觸控完全漏送結束事件後，下一次有效觸控也無法解卡。** `window` 的 `pointerup`、`pointercancel`、`blur` 已補上畫布收不到事件的情況。但若原觸控的結束事件全未送達，下一個帶有新 `pointerId` 的主要觸點仍會被當成第二指忽略。記憶體模擬確認，舊紅點持續顯示、游標維持 `none`，`requestAnimationFrame` 也持續排程。應利用可判定舊觸控已結束的訊號，例如新的主要觸點，先收尾再接受新的一筆，同時保留忽略第二指的行為。 [觸控接手邏輯](/C:/Users/User/mck-stage-focus/src/board.ts:99) · [W3C 主要指標規範](https://www.w3.org/TR/pointerevents3/#the-primary-pointer)

2. **滑鼠左鍵或觸控筆筆尖在側鍵已按住時，無法啟動或重新啟動雷射。** 首輪第 3 項的放開方向已修好。`buttons & 1` 在寫入軌跡前檢查，先放開主鍵時也會收尾。反方向仍有缺口。先按右鍵再按左鍵，或先按觸控筆側鍵再落筆時，主鍵狀態改變可透過 `pointermove` 回報。此時 `move()` 需要既有的 `pointerId` 才會畫，模擬確認紅點不會出現。應讓雷射辨識這類主鍵按下的轉換。 [雷射啟動與移動](/C:/Users/User/mck-stage-focus/src/board.ts:106) · [W3C 多鍵操作規範](https://www.w3.org/TR/pointerevents3/#chorded-button-interactions)

## 【應修／建議（可另案處理）】

- **聚光在漏收抬起事件時會少更新一次位置。** 同一指標送來第一個 `buttons === 0` 的移動事件時，新版先收尾並返回，聚光會停在舊位置，直到下一次移動。比對 `HEAD` 的模擬確認，舊版會用該事件更新聚光位置再收尾。 [移動事件處理](/C:/Users/User/mck-stage-focus/src/board.ts:134)
- **補上結束事件與工具切換的瀏覽器回歸測試。** 現有測試涵蓋一般滑鼠、翻頁重建、專注模式、合成觸控、第二指、畫布外收到 `pointerup`，以及左鍵先放開。建議補測 `blur`、`pointercancel`、`lostpointercapture`、按住時切工具後的筆跡存檔，以及在同一次拖曳中驗證「放開後下一幀紅點消失、軌跡仍在、到期後畫布全透明」。目前畫布外的測試仍會把 `pointerup` 送到 `document.body`，尚未涵蓋阻擋第 1 項的完全漏送。 [雷射邊界測試](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:158) · [截圖放大測試](/C:/Users/User/mck-stage-focus/tests/e2e/radicals.spec.ts:261)

首輪第 2 項已修好，第二指離開不會清除第一指的紅點。第 4 項也已修好，`radicals.spec.ts` 已改為按下、拖曳、放開，再檢查 1.5 秒後仍可見的軌跡。對於有進入 `finish()` 的路徑，模擬確認游標恢復為 `crosshair`，下一幀移除紅點，軌跡到期後先清空畫布再停止排程。`destroy()` 的三個 `window` 監聽均以相同函式與捕獲設定移除，也會取消待執行的動畫幀。 [收尾與淡出](/C:/Users/User/mck-stage-focus/src/board.ts:171) · [白板銷毀](/C:/Users/User/mck-stage-focus/src/board.ts:377)

`setTool()` 先以原工具執行 `commit()`，畫筆與橡皮擦仍走既有的延遲存檔。模擬確認切換前的筆跡與擦除結果會各自存檔，復原仍有效，新工具也不會接續上一個手勢。 [工具切換](/C:/Users/User/mck-stage-focus/src/board.ts:68) · [白板存檔](/C:/Users/User/mck-stage-focus/src/board.ts:250)

本輪完成唯讀差異檢查、TypeScript 型別檢查與記憶體事件模擬。Playwright E2E、完整 `npm run check` 與實體觸控裝置測試未在本輪重跑。

---

# 第 3 輪複審（Codex 最終回覆原文）

第 3 輪唯讀複審發現 **2 項阻擋，建議修正後再合併**。前兩輪列出的原始情境已有對應修正，但第 2 輪的兩項修法各引入一個回歸。

## 【阻擋（合併前必修）】

1. **第一根手指會搶走正在使用的觸控筆。** `isPrimary` 是按裝置類型判定，觸控筆與第一根手指可以同時是主要指標。新版收到主要觸點就結束目前操作，連仍在書寫或擦除的觸控筆都會被中斷。與 `HEAD` 比對的事件模擬中，筆跡被截斷並多出一個手指落點，橡皮擦也會誤刪手指碰到的筆跡。請把主要觸點接手限於上一個指標也是觸控的情況。 [接手邏輯](/C:/Users/User/mck-stage-focus/src/board.ts:99) · [W3C 主要指標規範](https://www.w3.org/TR/pointerevents3/#the-primary-pointer)
2. **失焦或切換工具後，原本按住的動作會重新啟動雷射。** 模擬中，筆尖保持接觸時從畫筆切到雷射，舊筆跡正確送存，但下一個普通 `pointermove`（`button = -1`、`buttons = 1`）就會畫出紅點並把游標改回 `none`。視窗失焦收尾後也能重現。請讓 `pointermove` 只在主鍵確實由放開轉為按下時啟動雷射，例如同時檢查 `button === 0` 與 `buttons & 1`，保留先按右鍵或側鍵、再按主鍵的操作。 [雷射啟動條件](/C:/Users/User/mck-stage-focus/src/board.ts:140) · [W3C 多鍵操作規範](https://www.w3.org/TR/pointerevents3/#chorded-button-interactions)

## 【應修／建議（可另案處理）】

- **讓測試事件符合瀏覽器實際送出的資料。** 多鍵測試把所有 `pointermove` 都設成 `button = -1`，會把第 2 項的誤啟動當成正常行為。建議明確設定主鍵轉換事件的 `button = 0`，並分別指定第一指、第二指與下一次觸控的 `isPrimary`，避免用 `pointerId` 推定。 [測試事件產生器](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:144)
- **補上完整的收尾回歸測試。** 現有測試涵蓋一般版面、翻頁、專注模式、合成多指觸控、畫布外收到 `pointerup`，以及下一個主要觸點接手。建議補測 `blur`、`pointercancel`、`lostpointercapture`、按住時切工具後的筆跡存檔，以及同一次拖曳放開後的三個狀態：下一幀紅點消失、軌跡仍可見、到期後畫布全透明。 [雷射測試](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:158) · [根式課堂測試](/C:/Users/User/mck-stage-focus/tests/e2e/radicals.spec.ts:261)

**前兩輪複核結果。** 首輪四項皆有對應修正：收尾事件可傳到 `window`、第二指離開會保留第一指的紅點、主鍵放開會在記錄軌跡前判定、根式測試已改為按下拖曳後放開。第 2 輪兩項的原始情境也通過事件模擬：同類型的新主要觸點可接手，滑鼠及觸控筆可透過多鍵 `pointermove` 啟動雷射。若所有結束訊號都漏送，仍須等下一個可判定的事件才能收尾。

**收尾與存檔。** 模擬確認進入 `finish()` 時會恢復 `crosshair`，下一幀移除紅點，軌跡到期後先清畫布再停止 `requestAnimationFrame`。`destroy()` 以相同函式與捕獲設定移除三個 `window` 監聽，並取消待執行的動畫幀。`setTool()` 先 `commit()` 會讓畫筆與橡皮擦照常進入延遲存檔，模擬中各只送存一次，復原也正常。聚光會在漏收抬起事件時先更新位置再收尾。 [收尾與淡出](/C:/Users/User/mck-stage-focus/src/board.ts:181) · [白板銷毀](/C:/Users/User/mck-stage-focus/src/board.ts:387)

`git diff --check HEAD` 與 TypeScript `--noEmit` 檢查通過。本輪以唯讀差異檢查和記憶體事件模擬驗證，未修改檔案，未重跑 Playwright E2E 或完整 `npm run check`，也未使用實體觸控裝置。

---

# 第 4 輪複審（Codex 最終回覆原文）

## 【阻擋（合併前必修）】

**無。** 第 4 輪唯讀複審確認，前三輪共 8 項阻擋的重現路徑均已修正。

- **第 1 輪 4 項**。畫布外送達的 `pointerup`／`pointercancel`、視窗失焦，以及捕捉失敗後離開畫布，都會收尾。第二指抬起或離開時，第一指的紅點會保留。滑鼠或觸控筆會先檢查主鍵是否仍按住，再記錄軌跡。根式課堂測試已改為按下、拖曳、放開，再檢查 1.5 秒後仍看得到軌跡。 [事件收尾](/C:/Users/User/mck-stage-focus/src/board.ts:48) · [主鍵檢查](/C:/Users/User/mck-stage-focus/src/board.ts:138) · [根式課堂測試](/C:/Users/User/mck-stage-focus/tests/e2e/radicals.spec.ts:261)
- **第 2 輪 2 項、第 3 輪 2 項**。舊手指漏送結束事件後，新的主要觸點可以接手。`pointerKind` 把這條接手機制限於手指接手手指，觸控筆按住時仍由筆控制。滑鼠或觸控筆先按右鍵或側鍵，再按主鍵，可以透過 `button === 0` 且 `buttons & 1` 的 `pointermove` 啟動。失焦或換工具後，普通拖曳的 `button === -1` 不會重啟雷射。 [觸點接手與雷射啟動](/C:/Users/User/mck-stage-focus/src/board.ts:100) · [W3C 主要指標規範](https://www.w3.org/TR/pointerevents3/#the-primary-pointer) · [W3C 多鍵操作規範](https://www.w3.org/TR/pointerevents3/#chorded-button-interactions)

`finish()` 會恢復 `crosshair`，下一次重繪移除紅點，剩餘軌跡繼續淡出。最後一幀會先清畫布，再停止排程。`window` 與畫布若依序收到同一事件，第一次收尾就會清掉 `pointerId`，因此只收尾一次。`destroy()` 用相同的回呼與捕獲設定移除三個 `window` 監聽，也會取消排定的動畫幀。若所有結束訊號都漏送，則要等下一個可判定的事件才能收尾，期間紅點仍會保留。 [收尾與動畫](/C:/Users/User/mck-stage-focus/src/board.ts:186) · [白板銷毀](/C:/Users/User/mck-stage-focus/src/board.ts:392)

`setTool()` 先用原工具 `commit()`。事件模擬確認，畫筆筆跡與橡皮擦結果都會排入存檔，可正常送出及復原。聚光仍隨滑鼠移動更新，閒置時離開畫布會清掉效果。 [工具切換](/C:/Users/User/mck-stage-focus/src/board.ts:69) · [存檔與復原](/C:/Users/User/mck-stage-focus/src/board.ts:265)

## 【應修／建議（可另案處理）】

- **補上事件收尾與存檔的 E2E 斷言。** 現有測試涵蓋滑鼠、翻頁、專注模式、合成觸控、多點觸控、畫布外放開與多鍵操作。建議補測 `blur`、`pointercancel`、`lostpointercapture`，以及畫筆按住時換工具後，伺服器確實存到該筆。拖曳後也可在同一案例依序驗證「下一幀紅點消失、軌跡仍可見、淡完後全透明」。目前快速點按案例只檢查最後全透明，抓不到短暫的跨筆連線。 [雷射測試](/C:/Users/User/mck-stage-focus/tests/e2e/laser.spec.ts:110)
- **不同裝置的非主鍵仍能中斷目前操作。** 模擬確認，觸控筆按住畫雷射時，另一支滑鼠在畫布上按右鍵，會先結束筆的操作，才被 `button !== 0` 擋下。`HEAD` 已有相同的判斷順序。可另案在接手前先排除其他指標的非主鍵按下。 [按下事件處理](/C:/Users/User/mck-stage-focus/src/board.ts:100)

本輪全程唯讀。TypeScript `--noEmit`、Git 差異空白檢查及記憶體內事件模擬均通過。本輪未重跑 Playwright E2E 或完整 `npm run check`，也未實測觸控螢幕與觸控筆。`laser.spec.ts` 目前仍是未追蹤的新檔。
