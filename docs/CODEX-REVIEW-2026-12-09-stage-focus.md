# Codex 審核：老師端「專注」簡報模式（2026-12-09，第 1 輪）

> 模型 gpt-6.2-sol、reasoning high、read-only。以下為 Codex 最終回覆原文。

# 老師端「專注」簡報模式唯讀審核

**合併判定：有 3 項阻擋。** 已核對 `AGENTS.md`、審核交接、兩個來源檔相對於 `HEAD` 的差異，以及新增的 Playwright 測試。我以唯讀模擬重現全螢幕狀態錯置，並依 CSS 尺寸推導窄螢幕問題。瀏覽器實機與完整 E2E 未重跑。受唯讀權限限制，審核結果交付於此。

## 【阻擋（合併前必修）】

1. **全螢幕操作完成時，可能套用已過期的專注意圖。** 「專注」送出 `requestFullscreen()` 後，若使用者先按「離開」或返回課程列表，關閉流程會因全螢幕尚未成立而跳過 `exitFullscreen()`。原請求稍後成功，畫面仍會進入全螢幕。反過來，離開專注後立即重開，會讀到尚未退出的 `fullscreenElement` 而略過進入請求，最後只剩專注版面。兩條路徑均已用可控制 Promise 完成順序的模擬重現。進入時的 `fullscreenchange` 本身會看到有效的 `fullscreenElement`，現有監聽器會略過該次事件。建議讓既有全螢幕按鈕與專注模式共用轉換流程，並在每次非同步操作完成後依最新意圖與實際狀態收尾。 [專注狀態](C:/Users/User/mck-stage-focus/src/main.ts:2693) · [既有全螢幕按鈕](C:/Users/User/mck-stage-focus/src/main.ts:4085) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api)

2. **路由切換期間，舊課堂的按鈕仍可重新開啟專注。** `renderRoute()` 先清除專注狀態，接著等待白板存檔與路由載入。舊課堂畫面在等待期間仍可操作，而 `stage-focus` 動作只要求 `view` 存在。此時按下剛恢復顯示的「專注」，就能在返回課程列表的途中重新開啟全螢幕，並把專注狀態帶到下一堂課。直接從課堂 A 切到課堂 B 也會沿用狀態，因為清理只檢查路由前綴。建議將專注綁到目前教師及課堂 ID，阻止舊畫面啟動專注，並在同一堂課切換一般／大屏時保留狀態。 [路由清理與白板存檔](C:/Users/User/mck-stage-focus/src/main.ts:3354) · [專注動作](C:/Users/User/mck-stage-focus/src/main.ts:4076)

3. **窄螢幕會讓頁碼點失去可操作空間。** 以 550 px 視窗推算，專注翻頁列寬約 542 px。扣除前後頁、專注工具與間距後，白板工具列和頁碼點合計最多剩 261 px，連白板按鈕的自然寬度下限也容納不下。白板工具列會縮小並內部捲動，`flex: 1` 的頁碼點區則會縮到 0，老師只能逐頁翻。頁數多時原有的橫向捲動可以防止按鈕互相蓋住，但前提是頁碼區有可用寬度。建議窄版改成兩列，或為頁碼區保留可操作的最小寬度。 [翻頁列與頁碼點](C:/Users/User/mck-stage-focus/src/styles.css:1838) · [專注工具寬度](C:/Users/User/mck-stage-focus/src/styles.css:6156)

## 【應修／建議（可另案處理）】

- **釐清既有全螢幕和 Esc 的行為。** 先按既有「全螢幕」、再進專注，按「離開專注」會正確保留原來的全螢幕。但若由瀏覽器先退出，監聽器會因 `stageFocusFullscreen` 為 `false` 而留下專注版面，和交接文件描述的「一併離開」有落差。網頁收到 `keydown` 時，仍依序處理對話框、輸入元件、放大截圖、專注，左右方向鍵分支也照舊。實際全螢幕時，瀏覽器可以先接手 Esc。建議明訂這兩種退出行為，並在有視窗的 Edge 驗證 Esc、F11 與對話框／放大截圖同時存在的情況。 [全螢幕監聽](C:/Users/User/mck-stage-focus/src/main.ts:2710) · [鍵盤處理](C:/Users/User/mck-stage-focus/src/main.ts:5243) · [Fullscreen API 的瀏覽器退出行為](https://fullscreen.spec.whatwg.org/#ui) · [Edge 鍵盤快速鍵](https://support.microsoft.com/en-us/edge/keyboard-shortcuts-in-microsoft-edge)

- **補上伺服器推送、學生端與長課程的驗證。** `renderSession()` 每次都從模組狀態重建教師端的 `stage-focus` class，收到推送後即使整頁重畫，也會沿用當下模式。學生端沒有專注 class 或工具，新增 CSS 也以該 class 為主。一般教師版面則多一顆頂列按鈕，窄版課名可用寬度會縮小。建議用第二個教師 context 觸發會整頁重畫的推送，另用獨立學生 context 驗證同堂課的翻頁與作答，再補 `/screen/`、21 頁以上及窄視窗。 [課堂渲染](C:/Users/User/mck-stage-focus/src/main.ts:1440) · [推送處理](C:/Users/User/mck-stage-focus/src/main.ts:3155) · [獨立 context 規範](C:/Users/User/mck-stage-focus/AGENTS.md:42)

- **讓測試檢查控制項是否真的可用。** 現有兩案使用同一堂 10 頁課，在 1366 與 1024 px 檢查版面、翻頁、畫筆存檔、離開與 Esc。它們沒有斷言 `document.fullscreenElement`，也沒有固定重現「請求未完成就離開」與「退出未完成就重開」。版面斷言只比對按鈕座標與視窗邊界，可能漏掉父容器把按鈕裁掉的情況，也可能把正常的內部橫向捲動判成溢位。建議直接驗證頁碼點可捲到並點擊，以及進出專注後筆跡仍對準原本標記的內容。交接文件提到完整 E2E 結果，但檔內缺少該段紀錄。 [現有版面斷言](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:40) · [現有功能測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:71) · [白板座標](C:/Users/User/mck-stage-focus/src/board.ts:84) · [審核交接](C:/Users/User/mck-stage-focus/docs/REVIEW-2026-12-09-stage-focus.md:30)
tokens used
93,691
# 老師端「專注」簡報模式唯讀審核

**合併判定：有 3 項阻擋。** 已核對 `AGENTS.md`、審核交接、兩個來源檔相對於 `HEAD` 的差異，以及新增的 Playwright 測試。我以唯讀模擬重現全螢幕狀態錯置，並依 CSS 尺寸推導窄螢幕問題。瀏覽器實機與完整 E2E 未重跑。受唯讀權限限制，審核結果交付於此。

## 【阻擋（合併前必修）】

1. **全螢幕操作完成時，可能套用已過期的專注意圖。** 「專注」送出 `requestFullscreen()` 後，若使用者先按「離開」或返回課程列表，關閉流程會因全螢幕尚未成立而跳過 `exitFullscreen()`。原請求稍後成功，畫面仍會進入全螢幕。反過來，離開專注後立即重開，會讀到尚未退出的 `fullscreenElement` 而略過進入請求，最後只剩專注版面。兩條路徑均已用可控制 Promise 完成順序的模擬重現。進入時的 `fullscreenchange` 本身會看到有效的 `fullscreenElement`，現有監聽器會略過該次事件。建議讓既有全螢幕按鈕與專注模式共用轉換流程，並在每次非同步操作完成後依最新意圖與實際狀態收尾。 [專注狀態](C:/Users/User/mck-stage-focus/src/main.ts:2693) · [既有全螢幕按鈕](C:/Users/User/mck-stage-focus/src/main.ts:4085) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api)

2. **路由切換期間，舊課堂的按鈕仍可重新開啟專注。** `renderRoute()` 先清除專注狀態，接著等待白板存檔與路由載入。舊課堂畫面在等待期間仍可操作，而 `stage-focus` 動作只要求 `view` 存在。此時按下剛恢復顯示的「專注」，就能在返回課程列表的途中重新開啟全螢幕，並把專注狀態帶到下一堂課。直接從課堂 A 切到課堂 B 也會沿用狀態，因為清理只檢查路由前綴。建議將專注綁到目前教師及課堂 ID，阻止舊畫面啟動專注，並在同一堂課切換一般／大屏時保留狀態。 [路由清理與白板存檔](C:/Users/User/mck-stage-focus/src/main.ts:3354) · [專注動作](C:/Users/User/mck-stage-focus/src/main.ts:4076)

3. **窄螢幕會讓頁碼點失去可操作空間。** 以 550 px 視窗推算，專注翻頁列寬約 542 px。扣除前後頁、專注工具與間距後，白板工具列和頁碼點合計最多剩 261 px，連白板按鈕的自然寬度下限也容納不下。白板工具列會縮小並內部捲動，`flex: 1` 的頁碼點區則會縮到 0，老師只能逐頁翻。頁數多時原有的橫向捲動可以防止按鈕互相蓋住，但前提是頁碼區有可用寬度。建議窄版改成兩列，或為頁碼區保留可操作的最小寬度。 [翻頁列與頁碼點](C:/Users/User/mck-stage-focus/src/styles.css:1838) · [專注工具寬度](C:/Users/User/mck-stage-focus/src/styles.css:6156)

## 【應修／建議（可另案處理）】

- **釐清既有全螢幕和 Esc 的行為。** 先按既有「全螢幕」、再進專注，按「離開專注」會正確保留原來的全螢幕。但若由瀏覽器先退出，監聽器會因 `stageFocusFullscreen` 為 `false` 而留下專注版面，和交接文件描述的「一併離開」有落差。網頁收到 `keydown` 時，仍依序處理對話框、輸入元件、放大截圖、專注，左右方向鍵分支也照舊。實際全螢幕時，瀏覽器可以先接手 Esc。建議明訂這兩種退出行為，並在有視窗的 Edge 驗證 Esc、F11 與對話框／放大截圖同時存在的情況。 [全螢幕監聽](C:/Users/User/mck-stage-focus/src/main.ts:2710) · [鍵盤處理](C:/Users/User/mck-stage-focus/src/main.ts:5243) · [Fullscreen API 的瀏覽器退出行為](https://fullscreen.spec.whatwg.org/#ui) · [Edge 鍵盤快速鍵](https://support.microsoft.com/en-us/edge/keyboard-shortcuts-in-microsoft-edge)

- **補上伺服器推送、學生端與長課程的驗證。** `renderSession()` 每次都從模組狀態重建教師端的 `stage-focus` class，收到推送後即使整頁重畫，也會沿用當下模式。學生端沒有專注 class 或工具，新增 CSS 也以該 class 為主。一般教師版面則多一顆頂列按鈕，窄版課名可用寬度會縮小。建議用第二個教師 context 觸發會整頁重畫的推送，另用獨立學生 context 驗證同堂課的翻頁與作答，再補 `/screen/`、21 頁以上及窄視窗。 [課堂渲染](C:/Users/User/mck-stage-focus/src/main.ts:1440) · [推送處理](C:/Users/User/mck-stage-focus/src/main.ts:3155) · [獨立 context 規範](C:/Users/User/mck-stage-focus/AGENTS.md:42)

- **讓測試檢查控制項是否真的可用。** 現有兩案使用同一堂 10 頁課，在 1366 與 1024 px 檢查版面、翻頁、畫筆存檔、離開與 Esc。它們沒有斷言 `document.fullscreenElement`，也沒有固定重現「請求未完成就離開」與「退出未完成就重開」。版面斷言只比對按鈕座標與視窗邊界，可能漏掉父容器把按鈕裁掉的情況，也可能把正常的內部橫向捲動判成溢位。建議直接驗證頁碼點可捲到並點擊，以及進出專注後筆跡仍對準原本標記的內容。交接文件提到完整 E2E 結果，但檔內缺少該段紀錄。 [現有版面斷言](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:40) · [現有功能測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:71) · [白板座標](C:/Users/User/mck-stage-focus/src/board.ts:84) · [審核交接](C:/Users/User/mck-stage-focus/docs/REVIEW-2026-12-09-stage-focus.md:30)

---

# 第 2 輪複審（Codex 最終回覆原文）

第 2 輪複審判定**暫緩合併**。第 1 輪的課堂路由與窄版頁碼問題已修正。全螢幕切換仍有兩條可重現的競態。

## 【阻擋（合併前必修）】

1. **進入全螢幕尚未完成就離開，瀏覽器仍會留在全螢幕。** 按「專注」後立刻按「離開」或返回課程列表，會先把 `stageFocus` 設為 `false`。等 `requestFullscreen()` 成功，原本那一步先把 `stageFocusFullscreen` 設為 `true`，隨即在函式末尾清成 `false`。排在後面的收尾因此跳過 `exitFullscreen()`。模擬確認最終專注版面已關、`fullscreenElement` 仍有值，而且退出 API 從未呼叫。應保留全螢幕歸屬，直到確認該次全螢幕已退出。 [src/main.ts](C:/Users/User/mck-stage-focus/src/main.ts:2708)

2. **退出全螢幕尚未完成就重開專注，舊退出事件會關掉這次專注。** `exitFullscreen()` 完成時，如果老師已重新按「專注」，舊的 `stageFocusFullscreen` 仍是 `true`。上一輪退出的 `fullscreenchange` 若在新請求生效前送達，監聽器看到 `fullscreenElement` 為空，就會清掉新意圖。模擬確認即使第二次請求有有效手勢並成功，最後仍可能只剩全螢幕、專注版面已關。修正時應區分程式發起的退出與使用者按 Esc 退出，並保護最新的切換意圖。空閒佇列的 `.then()` 本身不會使手勢立即失效，但等待前一個 Promise 期間，暫時性使用者啟用可能過期，這時應保留專注版面。 [src/main.ts](C:/Users/User/mck-stage-focus/src/main.ts:2700) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api) · [HTML 使用者啟用規範](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation)

## 【應修／建議（可另案處理）】

- **第 1 輪路由阻擋已修正。** 一般與大屏以同一個課堂 ID 比對。換課或返回列表會在等待白板存檔前清除專注，舊畫面的按鈕也會因 ID 不符而停止。建議統一路由解析，避免 `routeSessionId()` 和既有 `roomId()` 對非標準路由取出不同 ID。測試可等 `big-screen` class 出現，並明確確認存檔等待期間確實按到舊按鈕。目前 `session-slide` 可能仍是舊畫面，選用鏈結 `?.click()` 也可能沒有執行。 [路由清理](C:/Users/User/mck-stage-focus/src/main.ts:3362) · [既有課堂 ID 解析](C:/Users/User/mck-stage-focus/src/main.ts:4642) · [路由測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:145)
- **第 1 輪窄版頁碼阻擋已修正。** 900 px 以下，頁碼點獨佔一列並保留橫向捲動。更窄時專注工具也可能換行，讓翻頁區多占一列。建議用 21 頁課程實際捲到最後一個頁碼並點擊，另外確認抽籤、搶答和離開可操作。現有 600 px 測試只點到第 3 頁。 [窄版 CSS](C:/Users/User/mck-stage-focus/src/styles.css:6172) · [窄版測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:134)

本輪以工作樹原始碼做唯讀 Promise 模擬，並通過 TypeScript `--noEmit` 檢查。完整 E2E、有視窗 Edge 的原生全螢幕與 iPad Safari 實機尚未重驗。複審結果交付於此，工作樹未寫入。
tokens used
88,824
第 2 輪複審判定**暫緩合併**。第 1 輪的課堂路由與窄版頁碼問題已修正。全螢幕切換仍有兩條可重現的競態。

## 【阻擋（合併前必修）】

1. **進入全螢幕尚未完成就離開，瀏覽器仍會留在全螢幕。** 按「專注」後立刻按「離開」或返回課程列表，會先把 `stageFocus` 設為 `false`。等 `requestFullscreen()` 成功，原本那一步先把 `stageFocusFullscreen` 設為 `true`，隨即在函式末尾清成 `false`。排在後面的收尾因此跳過 `exitFullscreen()`。模擬確認最終專注版面已關、`fullscreenElement` 仍有值，而且退出 API 從未呼叫。應保留全螢幕歸屬，直到確認該次全螢幕已退出。 [src/main.ts](C:/Users/User/mck-stage-focus/src/main.ts:2708)

2. **退出全螢幕尚未完成就重開專注，舊退出事件會關掉這次專注。** `exitFullscreen()` 完成時，如果老師已重新按「專注」，舊的 `stageFocusFullscreen` 仍是 `true`。上一輪退出的 `fullscreenchange` 若在新請求生效前送達，監聽器看到 `fullscreenElement` 為空，就會清掉新意圖。模擬確認即使第二次請求有有效手勢並成功，最後仍可能只剩全螢幕、專注版面已關。修正時應區分程式發起的退出與使用者按 Esc 退出，並保護最新的切換意圖。空閒佇列的 `.then()` 本身不會使手勢立即失效，但等待前一個 Promise 期間，暫時性使用者啟用可能過期，這時應保留專注版面。 [src/main.ts](C:/Users/User/mck-stage-focus/src/main.ts:2700) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api) · [HTML 使用者啟用規範](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation)

## 【應修／建議（可另案處理）】

- **第 1 輪路由阻擋已修正。** 一般與大屏以同一個課堂 ID 比對。換課或返回列表會在等待白板存檔前清除專注，舊畫面的按鈕也會因 ID 不符而停止。建議統一路由解析，避免 `routeSessionId()` 和既有 `roomId()` 對非標準路由取出不同 ID。測試可等 `big-screen` class 出現，並明確確認存檔等待期間確實按到舊按鈕。目前 `session-slide` 可能仍是舊畫面，選用鏈結 `?.click()` 也可能沒有執行。 [路由清理](C:/Users/User/mck-stage-focus/src/main.ts:3362) · [既有課堂 ID 解析](C:/Users/User/mck-stage-focus/src/main.ts:4642) · [路由測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:145)
- **第 1 輪窄版頁碼阻擋已修正。** 900 px 以下，頁碼點獨佔一列並保留橫向捲動。更窄時專注工具也可能換行，讓翻頁區多占一列。建議用 21 頁課程實際捲到最後一個頁碼並點擊，另外確認抽籤、搶答和離開可操作。現有 600 px 測試只點到第 3 頁。 [窄版 CSS](C:/Users/User/mck-stage-focus/src/styles.css:6172) · [窄版測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:134)

本輪以工作樹原始碼做唯讀 Promise 模擬，並通過 TypeScript `--noEmit` 檢查。完整 E2E、有視窗 Edge 的原生全螢幕與 iPad Safari 實機尚未重驗。複審結果交付於此，工作樹未寫入。

---

# 第 3 輪複審（Codex 最終回覆原文）

第 3 輪唯讀複審判定 **暫緩合併，共 2 項阻擋**。第 1 輪的課堂路由與窄版頁碼問題已修正。第 2 輪的全螢幕歸屬修正已生效，但 `stageFocusExiting` 仍有事件順序問題，原有「全螢幕」按鈕也仍可和「專注」互相干擾。

## 【阻擋（合併前必修）】

1. **舊的退出事件晚到時，下一次按 Esc 可能只退出全螢幕，留下專注版面。** 按「離開」後立即重開專注，若 `exitFullscreen()` 的 Promise 先完成，且新一輪全螢幕在舊 `fullscreenchange` 送達前已成立，監聽器會因 `fullscreenElement` 有值而留下 `stageFocusExiting = true`。下一次真正按 Esc，監聽器就會把這次退出誤判成上一輪的程式退出。已用目前工作樹的程式碼唯讀重現。建議把旗標的生命週期綁到該次退出操作，並新增「舊事件在重新進入後才送達」的測試。現有假 API 固定先送事件再完成 Promise。 [退出流程](C:/Users/User/mck-stage-focus/src/main.ts:2715) · [事件監聽](C:/Users/User/mck-stage-focus/src/main.ts:2732) · [測試替身](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:183) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api)

2. **原有「全螢幕」按鈕仍可讓專注模式誤認全螢幕歸屬。** 先按「全螢幕」，在請求完成前再按「專注」，兩條流程都可能對同一個 `documentElement` 發出請求。即使第一個請求已先開啟全螢幕，第二個請求仍可成功，專注流程便會把歸屬設為自己。之後按「離開專注」會一併關掉老師先開的全螢幕。已用兩個實際程式分支唯讀重現。建議讓兩個入口共用全螢幕轉換與歸屬判斷，並補上這個操作順序的測試。 [專注請求](C:/Users/User/mck-stage-focus/src/main.ts:2710) · [原有全螢幕按鈕](C:/Users/User/mck-stage-focus/src/main.ts:4114) · [Chromium 對同一元素的請求處理](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/fullscreen/fullscreen.cc#L929-L958)

## 【應修／建議（可另案處理）】

- **全螢幕歸屬修正已確認。** 「進入尚未完成就離開」時，請求成功後會保留歸屬，佇列下一步會呼叫一次 `exitFullscreen()`，等 `fullscreenElement` 清空才釋放歸屬。空閒佇列的 `.then()` 本身不會讓使用者手勢失效。若等待前一個操作太久而逾期，模擬確認仍會保留可操作的專注版面。 [佇列與同步流程](C:/Users/User/mck-stage-focus/src/main.ts:2702) · [HTML 使用者啟用規範](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation)
- **課堂路由修正已確認。** 同堂課在一般與大屏間切換會保留專注，換課或返回列表會在等待白板存檔前清除專注，舊畫面的按鈕也會因課堂 ID 不符而停止。建議統一 `routeSessionId()` 與 `roomId()`，並讓測試明確等到 `big-screen` class 出現，再確認載入期間確實點到舊按鈕。 [路由清理](C:/Users/User/mck-stage-focus/src/main.ts:3376) · [課堂 ID 比對](C:/Users/User/mck-stage-focus/src/main.ts:4110) · [路由測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:145)
- **窄版頁碼修正已確認。** 900 px 以下，頁碼點獨佔一列並保留橫向捲動。600 px 測試會實際點到第 3 頁。建議再用 21 頁課程驗證可捲到並點擊最後一頁，同時確認抽籤、搶答與離開可操作。 [窄版 CSS](C:/Users/User/mck-stage-focus/src/styles.css:6173) · [600 px 測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:134)

`tsc --noEmit` 與 `git diff --check` 均通過。兩項阻擋以唯讀模擬重現，完整 Playwright 測試、有視窗 Edge 的原生全螢幕及 iPad Safari 本輪未重驗。審核結果交付於此，工作樹未寫入。
tokens used
95,619
第 3 輪唯讀複審判定 **暫緩合併，共 2 項阻擋**。第 1 輪的課堂路由與窄版頁碼問題已修正。第 2 輪的全螢幕歸屬修正已生效，但 `stageFocusExiting` 仍有事件順序問題，原有「全螢幕」按鈕也仍可和「專注」互相干擾。

## 【阻擋（合併前必修）】

1. **舊的退出事件晚到時，下一次按 Esc 可能只退出全螢幕，留下專注版面。** 按「離開」後立即重開專注，若 `exitFullscreen()` 的 Promise 先完成，且新一輪全螢幕在舊 `fullscreenchange` 送達前已成立，監聽器會因 `fullscreenElement` 有值而留下 `stageFocusExiting = true`。下一次真正按 Esc，監聽器就會把這次退出誤判成上一輪的程式退出。已用目前工作樹的程式碼唯讀重現。建議把旗標的生命週期綁到該次退出操作，並新增「舊事件在重新進入後才送達」的測試。現有假 API 固定先送事件再完成 Promise。 [退出流程](C:/Users/User/mck-stage-focus/src/main.ts:2715) · [事件監聽](C:/Users/User/mck-stage-focus/src/main.ts:2732) · [測試替身](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:183) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api)

2. **原有「全螢幕」按鈕仍可讓專注模式誤認全螢幕歸屬。** 先按「全螢幕」，在請求完成前再按「專注」，兩條流程都可能對同一個 `documentElement` 發出請求。即使第一個請求已先開啟全螢幕，第二個請求仍可成功，專注流程便會把歸屬設為自己。之後按「離開專注」會一併關掉老師先開的全螢幕。已用兩個實際程式分支唯讀重現。建議讓兩個入口共用全螢幕轉換與歸屬判斷，並補上這個操作順序的測試。 [專注請求](C:/Users/User/mck-stage-focus/src/main.ts:2710) · [原有全螢幕按鈕](C:/Users/User/mck-stage-focus/src/main.ts:4114) · [Chromium 對同一元素的請求處理](https://github.com/chromium/chromium/blob/main/third_party/blink/renderer/core/fullscreen/fullscreen.cc#L929-L958)

## 【應修／建議（可另案處理）】

- **全螢幕歸屬修正已確認。** 「進入尚未完成就離開」時，請求成功後會保留歸屬，佇列下一步會呼叫一次 `exitFullscreen()`，等 `fullscreenElement` 清空才釋放歸屬。空閒佇列的 `.then()` 本身不會讓使用者手勢失效。若等待前一個操作太久而逾期，模擬確認仍會保留可操作的專注版面。 [佇列與同步流程](C:/Users/User/mck-stage-focus/src/main.ts:2702) · [HTML 使用者啟用規範](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation)
- **課堂路由修正已確認。** 同堂課在一般與大屏間切換會保留專注，換課或返回列表會在等待白板存檔前清除專注，舊畫面的按鈕也會因課堂 ID 不符而停止。建議統一 `routeSessionId()` 與 `roomId()`，並讓測試明確等到 `big-screen` class 出現，再確認載入期間確實點到舊按鈕。 [路由清理](C:/Users/User/mck-stage-focus/src/main.ts:3376) · [課堂 ID 比對](C:/Users/User/mck-stage-focus/src/main.ts:4110) · [路由測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:145)
- **窄版頁碼修正已確認。** 900 px 以下，頁碼點獨佔一列並保留橫向捲動。600 px 測試會實際點到第 3 頁。建議再用 21 頁課程驗證可捲到並點擊最後一頁，同時確認抽籤、搶答與離開可操作。 [窄版 CSS](C:/Users/User/mck-stage-focus/src/styles.css:6173) · [600 px 測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:134)

`tsc --noEmit` 與 `git diff --check` 均通過。兩項阻擋以唯讀模擬重現，完整 Playwright 測試、有視窗 Edge 的原生全螢幕及 iPad Safari 本輪未重驗。審核結果交付於此，工作樹未寫入。

---

# 第 4 輪複審（Codex 最終回覆原文）

## 【阻擋（合併前必修）】

無。第 4 輪唯讀複審確認，第 3 輪兩項阻擋已修正，第 1、2 輪的修正仍成立。

- **全螢幕事件順序。** `stageFocusBusy` 隨佇列步驟開始與結束增減。唯讀模擬確認，舊退出事件在 Promise 完成前、新請求等待中、或重新進入全螢幕後送達，都會保留這次專注。下一次瀏覽器退出全螢幕時，專注會一起關閉。進入尚未完成就離開的情境也通過，佇列會補做一次退出。 [全螢幕同步與事件監聽](C:/Users/User/mck-stage-focus/src/main.ts:2714) · [競態測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:207)
- **頂列全螢幕與使用者手勢。** 兩個入口共用 `queueFullscreen()`。先按頂列「全螢幕」、請求未完成就按「專注」時，模擬只發出一次進入請求，離開專注後保留老師原先開啟的全螢幕。依規範，空閒佇列的 `.then()` 本身不會使使用者啟用失效。若等待前一步期間啟用已逾期，模擬確認專注版面仍可操作。 [佇列](C:/Users/User/mck-stage-focus/src/main.ts:1715) · [頂列全螢幕](C:/Users/User/mck-stage-focus/src/main.ts:4111) · [HTML 使用者啟用規範](https://html.spec.whatwg.org/multipage/interaction.html#transient-activation) · [Fullscreen API 規範](https://fullscreen.spec.whatwg.org/#api)
- **課堂路由與窄版頁碼。** 同一課堂在一般與大屏間切換時會保留專注，換課或返回列表會在等待白板存檔前清除，舊課堂按鈕也會被 ID 比對擋下。900 px 以下，頁碼點獨佔一列並保留橫向捲動，首輪頁碼區被擠到零寬的問題已處理。 [路由清理](C:/Users/User/mck-stage-focus/src/main.ts:3377) · [按鈕的課堂 ID 比對](C:/Users/User/mck-stage-focus/src/main.ts:4107) · [窄版 CSS](C:/Users/User/mck-stage-focus/src/styles.css:6173)

## 【應修／建議（可另案處理）】

- 頂列「全螢幕」目前將所有失敗提示為「瀏覽器不支援全螢幕」。共用佇列後，等待期間手勢逾期也可能觸發同一提示，建議改成涵蓋請求失敗並可重新點按的文案。 [錯誤提示](C:/Users/User/mck-stage-focus/src/main.ts:4115)
- 建議統一 `routeSessionId()`、`roomId()` 與路由載入的 ID 解析。現有路由測試可補上等待 `big-screen` class、確認舊按鈕確實被點擊，以及直接從課堂 A 切到課堂 B 的斷言。 [課堂 ID 解析](C:/Users/User/mck-stage-focus/src/main.ts:1720) · [既有 `roomId()`](C:/Users/User/mck-stage-focus/src/main.ts:4659) · [路由測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:145)
- 600 px 測試會點到第 3 頁。可再用 21 頁以上課程驗證能捲到並點擊最後一頁，同時確認抽籤、搶答與離開可用。 [窄版測試](C:/Users/User/mck-stage-focus/tests/e2e/stage-focus.spec.ts:134)

本輪通過 `git diff --check`、專案及新增測試檔的唯讀 TypeScript 型別檢查，以及 7 個記憶體內模擬情境。Playwright、有視窗 Edge 的原生全螢幕與 iPad Safari 本輪未重跑。審核結果交付於此，工作樹未寫入。
