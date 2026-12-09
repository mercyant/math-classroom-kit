# 審核交接：老師端「專注」簡報模式（2026-12-09）

## 需求（老師原話）

> 數感課堂幫我加一個按鈕是放大全螢幕簡報畫面，上課工具要保留，這個情境就是我要完全專注在課堂畫面上的。

## 改了哪些檔

- `src/main.ts`
  - 新增狀態 `stageFocus`、`stageFocusFullscreen`。
  - `renderSession()`：老師端 `app.className` 加 `stage-focus`；頂列加「專注」按鈕（`data-action="stage-focus"`、`data-testid="stage-focus"`）；翻頁列尾端加 `focusTools(index, total)`（頁碼、抽籤 `draw`、搶答 `buzz-open`、離開 `data-testid="stage-focus-exit"`）。
  - `setStageFocus(on)`：切換 class、嘗試 `requestFullscreen()`；只有「由專注模式自己開的全螢幕」才在離開時 `exitFullscreen()`。失敗（headless、部分 iPad）就 catch，只隱藏頂列與面板。
  - `fullscreenchange`：使用者用 Esc／系統手勢離開全螢幕，一併離開專注模式。
  - `action` 新增 `case 'stage-focus'`（切換）。
  - `renderRoute()`：路由離開 `/session/`、`/screen/` 就關閉專注模式。
  - `keydown`：在 modal、輸入框、放大截圖（figZoom）之後，`Escape` 且 `stageFocus` 就離開。
- `src/styles.css`（檔尾）：`.focus-tools` 預設隱藏；`.stage-focus` 隱藏 `.room-bar`、`.panel-col`，`.room-main` 改單欄、縮小內距，標題與內文字級放大；`.stage-focus .focus-tools` 顯示。
- `tests/e2e/stage-focus.spec.ts`（新）：
  1. 1366×768：按「專注」→ 頂列、面板隱藏；畫筆、下一頁可見可按；簡報變寬；翻頁列按鈕都在畫面內、互不重疊；翻頁後仍在專注模式；畫筆畫一筆、伺服器收到；按「離開」恢復；再進入後按 Esc 也能離開。
  2. 1024×768：專注模式翻頁列不超出畫面、按鈕不重疊。
- 截圖：`artifacts/stage-focus-normal.png`、`artifacts/stage-focus-on.png`、`artifacts/stage-focus-1024.png`。

## 設計重點

- 只對老師端生效（`teacher && stageFocus`）；學生端不受影響。
- 狀態放在模組變數，`renderSession()` 每次重畫都從變數算 class，伺服器推送重畫不會掉回一般版面。
- 和既有「大屏」（`/screen/`）可並用：CSS 同時覆寫 `.stage-focus.big-screen .room-main`。
- 抽籤、搶答在專注模式下仍可從翻頁列叫出（`buzz-root` 在 `.room-main` 外，不會被隱藏）。

## 已驗證

- `npm run check`（lessons、tsc、node 單元測試、vite build）通過。
- `tests/e2e/stage-focus.spec.ts` 2 個測試通過（Edge）。
- 完整 e2e：見本檔下方「測試結果」。
- 截圖目視：1366 與 1024 寬，白板工具列、頁碼點、下一頁、頁碼、抽籤、搶答、離開都在一列，沒有重疊。

## 沒驗證

- 真正的瀏覽器全螢幕（headless 下 `requestFullscreen` 可能失敗，測試不依賴）。實機上 Esc 會先被瀏覽器拿去離開全螢幕，靠 `fullscreenchange` 離開專注模式。
- iPad Safari 實機（不支援 `documentElement.requestFullscreen` 時應退化成只隱藏頂列與面板）。
- 專注模式中開啟需要右側面板的活動（例如開放作答、看收件）：面板被隱藏，老師要先離開專注模式才看得到。

## 要特別審的地方

1. `setStageFocus` 與 `fullscreenchange` 的競態：進入時 `fullscreenchange` 會在 `stageFocusFullscreen = true` 之前或之後觸發？離開時的順序是否會誤關。
2. 原本頂列的「全螢幕」按鈕和專注模式並用時（先按全螢幕、再按專注；或專注中按 F11）是否會互相干擾。
3. Esc 的優先順序（modal → 輸入框 → 放大截圖 → 專注）。
4. 窄螢幕（1024 以下）與頁數多的課（21 頁）翻頁列是否擠爆。

## Codex 第 1 輪審核與處理（`docs/CODEX-REVIEW-2026-12-09-stage-focus.md`）

阻擋 3 項，全部採用並修正：

1. **全螢幕非同步競態**：`setStageFocus` 只改「意圖」（`stageFocus`、`stageFocusSession`），實際的 `requestFullscreen`／`exitFullscreen` 交給 `syncStageFullscreen()`，用 `stageFocusChain` 排成一列；每一步執行時才讀最新意圖。請求未完成就按離開 → 請求完成後下一步立刻退出；離開未完成就重開 → 退出完成後下一步重新請求。
2. **綁定課堂、擋住舊畫面**：新增 `stageFocusSession` 與 `routeSessionId()`。class 只在 `stageFocusSession === s.id` 時加上；`renderRoute()` 在路由的課堂 ID 不同時關閉（同一堂課一般／大屏切換保留）；`case 'stage-focus'` 先檢查 `routeSessionId() === s.id`，返回途中舊畫面的按鈕無效。
3. **窄螢幕頁碼點**：`@media (max-width: 900px)` 下 `.stage-focus .slide-nav` 換行，頁碼點獨佔一列（`flex: 1 0 100%`）。

新增測試：600×800 頁碼點寬度 > 200px 且可點；同堂課切大屏保留、換路由關閉、路由已切走時舊畫面按鈕打不開。

應修／建議的處理：
- 「使用者自己先開全螢幕、再由瀏覽器退出」時保留專注版面：刻意如此（全螢幕不是專注模式開的），老師按翻頁列尾端 ✕ 或 Esc 離開。另案不改。
- 伺服器推送整頁重畫、學生端獨立 context、21 頁以上的課、有視窗 Edge 的真全螢幕：列入「沒驗證／另案」。

## 已知限制／另案處理

- 真全螢幕、iPad Safari 實機未驗證。
- 專注模式隱藏右側面板：開放作答、看收件要先離開專注。

## Codex 第 2 輪複審與處理

阻擋 2 項，全部採用並修正：

1. **進入未完成就離開，全螢幕殘留**：`syncStageFullscreen()` 末尾改成「全螢幕真的結束（`!document.fullscreenElement`）才放掉 `stageFocusFullscreen`」；還在全螢幕就保留歸屬，排在後面的一步會替老師退出。
2. **退出未完成就重開，舊的 fullscreenchange 關掉新意圖**：新增 `stageFocusExiting`，專注模式自己發起退出時設為 true，由該次退出產生的 `fullscreenchange` 清掉並略過（不論事件比 Promise 早或晚到）；退出失敗才在 catch 清掉。

新增測試（假 Fullscreen API，可手動控制完成時機）：
- 請求未完成就按離開 → 最後不在全螢幕、`exitFullscreen` 呼叫 1 次、專注已關。
- 退出未完成就重開 → 最後在全螢幕、專注仍開、請求 2 次退出 1 次；之後模擬瀏覽器 Esc 退出 → 專注一併關閉。

應修／建議：`routeSessionId()` 與既有 `roomId()` 可統一、21 頁課捲到最後一頁的測試 → 另案。

## Codex 第 3 輪複審與處理

阻擋 2 項，全部採用並修正（改用更簡單的設計，拿掉 `stageFocusExiting` 旗標）：

1. **舊的退出事件晚到，吞掉下一次 Esc**：改成計數器 `stageFocusBusy`，只在佇列步驟執行期間 > 0。監聽器條件：`!fullscreenElement && stageFocus && stageFocusFullscreen && !stageFocusBusy`。晚到的舊事件若遇到已重新進入全螢幕（`fullscreenElement` 有值）直接略過，沒有會殘留的旗標；退出步驟結束時全螢幕已不在，歸屬也同時清掉。
2. **頂列「全螢幕」按鈕和專注搶同一個請求**：新增 `queueFullscreen(step)`，`case 'fullscreen'` 也排進同一個佇列（並一樣計入 `stageFocusBusy`、結束時沒有全螢幕就清掉歸屬）。專注步驟執行時已看得到老師自己開的全螢幕，不會把歸屬設成自己，離開專注也不會關掉它。

新增測試：
- 退出 Promise 先完成、`fullscreenchange` 在重新進入後才送達 → 專注保持；之後模擬 Esc → 專注關閉。
- 先按頂列「全螢幕」（請求未完成）再按專注 → 請求只有 1 次；離開專注後仍在全螢幕、`exitFullscreen` 0 次。

`stage-focus.spec.ts` 8 項全部通過；`npm run check` 通過。

## 完整 e2e

- 第 1 輪修正後的版本跑完整 274 項（跑到第 273 項時被中斷，最後 1 項 raid-layout 未完成）：除了下列以外全部通過。
  - `course-filter.spec.ts`「my courses…」失敗：單獨重跑通過。它依字母序排在 `stage-focus`／`laser` 之前執行，不可能受這兩個新測試影響，判定為既有的測試順序相依（前面測試記住的課程分類）。
  - `laser.spec.ts` 2 項失敗：那次版本還沒套雷射筆修正，屬預期（雷射筆另一個 commit 處理）。
- 第 2 輪修正（只動全螢幕處理）後：`stage-focus.spec.ts` 6 項＋`course-filter.spec.ts` 通過。

## Codex 第 4 輪複審：無阻擋（停止條件達成）

剩下的應修／建議列為另案：頂列「全螢幕」失敗提示文案（手勢逾期也會顯示「不支援」）、統一 `routeSessionId()`／`roomId()`、課堂 A 直接切到課堂 B 的測試、21 頁以上課程捲到最後一頁的測試。
