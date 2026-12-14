# 審核交接：雷射筆「一開就一直顯示」修正（2026-12-09）

## 需求（老師原話）

> 雷射筆功能修一下。
> 雷射筆功能一開就一直顯示。

## 原因

`src/board.ts` 的 `move()` 不論有沒有按下（滑鼠、觸控筆懸停）都會推入軌跡並設定 `tip`；`drawTrail()` 在軌跡淡完後停止重畫，最後一格的紅點留在畫面上。只有 `pointerleave` 或換工具才清掉。沒按下時游標設成 `none`，畫面上就只剩一顆不會消失的紅點，看起來像「一直顯示」。合成觸控事件（沒有 `pointerleave`）放開後紅點也會殘留。

## 改了哪些檔

- `src/board.ts`
  - `move()`：雷射只在 `pointerId !== null`（按住：滑鼠左鍵、手指或筆尖接觸）時記錄軌跡、設定紅點；懸停不畫。
  - `down()`：雷射按下時把游標設成 `none`（只看紅點）。
  - `finish()`：雷射抬起時 `tip = null`、游標恢復 `crosshair`，並排一次重畫；紅點立刻消失，軌跡照原本 `LASER_TRAIL_MS`（2.5 秒）淡出。
  - `setTool()`：雷射沒按下時游標是 `crosshair`（原本 `none`，看不到游標）；換工具（包括重選雷射）都清掉軌跡與紅點。
  - `drawTrail()`：畫布大小改用雷射畫布自己的 `getBoundingClientRect()`（原本用投影片區 stage，含 1px 邊框，和座標換算用的白板畫布差 2px）；有軌跡或按住（`tip`）才繼續重畫，最後一格一定先 `clearRect`，不留殘影。
- `tests/e2e/laser.spec.ts`（新）
  1. 滑鼠，一般版面 → 翻頁（白板重建）後 → 專注模式，三種各跑一次：懸停移動雷射畫布全透明、游標不是 `none`；按住拖曳有紅色像素；按住不動 2.8 秒後只剩紅點，重心距游標 < 4px；放開後 5 秒內畫布全透明，之後懸停仍全透明。
  2. 觸控（`pointerType: 'touch'`）：手指按下拖曳有紅色像素；抬起後再快速點按三下，最後畫布全透明（不殘留、不卡住）。
- 截圖：`artifacts/laser-normal-held.png`、`artifacts/laser-after-slide-held.png`、`artifacts/laser-focus-held.png`（按住不動時，紅點在游標位置）。

## 已驗證

- 修正前的 `board.ts` 跑新測試：兩項都失敗（懸停會畫、觸控抬起後殘留），確認測試抓得到這個問題。
- 修正後 `laser.spec.ts` 2 項、`board.spec.ts`（畫筆）、`stage-focus.spec.ts` 8 項全部通過；`npm run check` 通過。

## 沒驗證

- 實體觸控大螢幕、觸控筆懸停（hover 的觸控筆在新版也不會顯示紅點，是刻意的）。
- 雷射在互動視覺化、自訂 HTML iframe、測驗／魔王大螢幕覆蓋層上的 z-index：本次沒改 CSS。依現有 CSS，白板畫布 z-index 5、雷射畫布 6，課本截圖放大（`.fig-focus`）是 4，所以截圖放大時照常可用；其他覆蓋層沒有逐一實測。

## 要特別審的地方

1. 按住時的游標隱藏與恢復：`pointercancel`、`lostpointercapture`、漏掉 `pointerup`（`buttons === 0` 走 `finish()`）時游標是否一定恢復。
2. `drawTrail()` 停止條件改成 `trail.length || tip` 之後，有沒有可能 `requestAnimationFrame` 永遠不停（例如 `tip` 沒被清）。
3. 白板 `destroy()`／重建（翻頁、伺服器推送）時雷射的狀態。

## Codex 第 1 輪審核與處理（`docs/CODEX-REVIEW-2026-12-09-laser.md`）

阻擋 4 項，全部採用並修正：

1. **漏掉結束事件時紅點、游標卡住**：`window` 層（capture）也聽 `pointerup`、`pointercancel`，送到別的元素的放開事件一樣收尾；視窗 `blur` 時收尾；按住中的指標 `pointerleave` 而且沒有捕捉（捕捉失敗）時收尾。`destroy()` 移除這些監聽。
2. **第二指抬起清掉第一指的紅點**：`pointerleave` 只處理按住中的那個 `pointerId`，其他手指離開不影響。
3. **先畫再檢查放開**：「已放開」的判斷移到記錄軌跡之前；雷射改看主鍵 `buttons & 1`（左鍵放開但右鍵或觸控筆側鍵還按著也算放開）。畫筆、橡皮擦維持原本 `buttons === 0`。
4. **`radicals.spec.ts` 依賴懸停軌跡**：改成按下、拖曳、放開後 1.5 秒仍看得到軌跡。

建議項也一併處理：`setTool()` 先 `commit()`，按住中換工具會用原本的工具收尾，不會讓新工具接著用上一個工具的按住狀態。另外拿掉「停超過 0.15 秒就算新的一筆」（只在按住時記錄後已不需要，按住停頓也不會讓軌跡斷開）。

新增測試 `laser edge cases`：
- 按住不動只剩紅點 → 放開後 100ms 畫布全透明、游標由 `none` 恢復 `crosshair`。
- 第一指按住、第二指點一下並 `pointerleave` → 第一指紅點保留；第一指的 `pointerup` 送到 `document.body`（捕捉失敗）→ 仍收尾。
- 滑鼠只放開左鍵（`buttons` 變 2）→ 視為放開、畫布全透明。

`laser.spec.ts` 3 項、`board.spec.ts`、`radicals.spec.ts` 4 項通過；`npm run check` 通過。

## Codex 第 2 輪複審與處理

阻擋 2 項，全部採用並修正：

1. **觸控結束事件完全漏送，下一根手指被當成第二指**：`down()` 收到新的「主要觸點」（`isPrimary`，代表畫面上沒有其他手指）時，先把舊的一筆收尾再接受；非主要的第二指仍然忽略。
2. **先按右鍵／側鍵再按主鍵無法啟動雷射**：瀏覽器這時只送 `pointermove`；`move()` 在雷射、沒有按住中、非觸控、`buttons & 1` 時開始一筆（設 `pointerId`、隱藏游標、指標捕捉）。

建議項：聚光的位置更新移到「已放開」判斷之前，漏收抬起事件時也會用該事件更新位置（和修改前一致）。

新增測試：第 1 根手指結束事件全漏 → 新的主要觸點能接手、只剩新手指的紅點、放開後清空；先 `buttons 2` 再 `buttons 3` 的 `pointermove` → 開始畫、游標隱藏；回到 `buttons 2` → 結束、清空、游標恢復。

`laser.spec.ts` 4 項、`board.spec.ts` 通過。

## Codex 第 3 輪複審與處理

阻擋 2 項（第 2 輪修法帶來的回歸），全部採用並修正：

1. **第一根手指搶走觸控筆**：新增 `pointerKind`（按住中的指標類型）。新的主要觸點只在上一個指標也是手指時才接手；觸控筆按住中，手指一律忽略。
2. **失焦或換工具後，一般拖曳事件重新啟動雷射**：`pointermove` 啟動雷射多加 `button === 0`（這個事件本身就是主鍵由放開變按下），一般拖曳的 `button` 是 -1，不會自己重新啟動；先按右鍵／側鍵再按主鍵的操作照常可用。

測試：事件產生器可指定 `button`、`isPrimary`；多鍵測試的主鍵轉換事件帶 `button: 0`。新增「觸控筆按住、主要手指碰一下 → 紅點仍跟著筆」與「筆尖沒抬起就換工具再換回雷射 → 一般拖曳不重新啟動、游標是 crosshair」。

`laser.spec.ts` 5 項、`board.spec.ts` 通過。

## Codex 第 4 輪複審：無阻擋（停止條件達成）

剩下的應修／建議列為另案：補 `blur`／`pointercancel`／`lostpointercapture` 與「畫筆按住時換工具後伺服器存到該筆」的 e2e；同一次拖曳內逐幀驗證；另一個裝置的非主鍵按下會先中斷目前操作（修改前就有的判斷順序）。
