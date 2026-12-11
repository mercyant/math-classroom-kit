# Codex 複審（第 3 輪，聚焦）2026-12-11 quad-fit

## 必須修（blocker）

- **高度壓縮用盡後，答案卡仍可能被裁掉，導致無法作答。** `fitHeight()` 在最後一級縮放後直接結束，即使面板仍溢出。依 CSS 最小尺寸推算，橫式作答中若把 `.qd-body` 縮到 120px 高，下排答案卡會整排落在裁切區。正解在下排時，滑鼠和觸控都無法選取。建議在壓縮用盡後提供可操作的備援版面，並驗證下排正解能實際點選。 [src/quad-duel.ts:422](<src/quad-duel.ts:422>)、[src/quad.css:48](<src/quad.css:48>)、[src/quad.css:270](<src/quad.css:270>)

## 建議修（should-fix）

- **收合狀態會殘留到答對畫面與下一題。** `renderSide()` 只替換 `.qd-body` 的內容。答對或進入十字交乘時沒有 `.qd-tpl`，`fitStep()` 會提前返回，保留上一畫面的 `qd-short1`／`qd-short2`。如果上一畫面用了 `qd-short2`，答對後的解題算式與下一題十字交乘的前置算式都會被隱藏，放大視窗也不會清除。建議在切換畫面時先重設收合狀態。 [src/quad-duel.ts:358](<src/quad-duel.ts:358>)、[src/quad-duel.ts:387](<src/quad-duel.ts:387>)、[src/quad.css:275](<src/quad.css:275>)
- **兩段縮放都跳過預定下限。** 浮點數逐次減 `0.05`，實測最後只到 `0.70` 和 `0.45`。第一段因此可能提早收起算式與標題。建議用整數百分比或固定倍率清單，確保會試到 `0.65` 和 `0.40`。 [src/quad-duel.ts:430](<src/quad-duel.ts:430>)
- **補揭曉測試可能跳過本輪新增的斷言。** CI 若在讀取前已換題，`if` 會略過回饋檢查，刪掉補揭曉仍可能通過。建議用 Playwright 時鐘控制 1.2 秒換題，固定左方停在第一題答對畫面，再斷言右方鎖定後出現題型、最佳做法和 `＋1 ★`。 [tests/e2e/quad-duel.spec.ts:696](<tests/e2e/quad-duel.spec.ts:696>)
- **resize 測試仍可讀到前一個尺寸的 `data-k`，也沒測到答案卡的高度重算。** `fitCheck()` 可能在 `requestAnimationFrame` 重算前就通過，而整組倍率只要求有兩個不同值。建議對確定需要改變倍率的尺寸等待 `data-k` 更新，再檢查命中。另外在 `ans` 步驟只改高度，驗證下排卡片可命中並完成作答。 [src/quad-duel.ts:436](<src/quad-duel.ts:436>)、[tests/e2e/quad-duel.spec.ts:713](<tests/e2e/quad-duel.spec.ts:713>)

## 可以不修（nit）

無。

以 `485b64a` 為基準完成唯讀複審。TypeScript 檢查通過，並以記憶體模擬核對補揭曉條件、換題後的回饋、收合狀態與縮放序列。本輪未重跑瀏覽器 e2e，裁切的 blocker 依 CSS 最小尺寸判定。
