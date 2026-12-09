# Codex 審核（第 1 輪）：解一元二次方程式雙人大屏對戰

- 日期：2026-12-09；模型 gpt-6.2-sol、reasoning high、唯讀；任務檔 docs/codex-task-quad-duel.txt

## 阻擋（合併前必修）

- **同一局會重出原題，左右也可能拿到同解的方程式。** `focus=sqrt&seed=18260` 時，右側第 20 題和左側第 53 題都是 `4x²＝196`。抽滿 60 次仍撞題時，程式會直接採用最後一題。`seed=0` 的左右第 9 題則是 `x²＝81` 和 `6x²＝486`，兩人可以直接沿用對方的答案。建議用移項並約去公因數後的係數做去重。當指定題型湊不出兩題時，讓雙方一起換到同一個可用題型，並加入這兩個種子的回歸測試。 [shared/quad-duel.ts:524](shared/quad-duel.ts:524)、[shared/quad-duel.ts:555](shared/quad-duel.ts:555)
- **截止瞬間按暫停，可能卡在 `0:00` 而未結算。** 暫停流程先用 `inTime()` 讀一次時間，再用另一次 `now()` 暫停計時器。我用模擬時鐘讓第一次讀值在截止前、第二次在截止後，畫面停在 `paused`、時鐘顯示 `0:00`，且未結算。建議用同一個時間戳判斷截止並執行暫停，並測試截止前、恰好截止、截止後三個案例。 [src/quad-duel.ts:107](src/quad-duel.ts:107)、[src/quad-duel.ts:308](src/quad-duel.ts:308)

## 應修

- **階段切換缺少鍵盤焦點管理。** 設定、倒數和暫停的遮罩只負責畫面覆蓋，底下的題區仍可進入 Tab 順序。鍵盤選答案後，程式會停用目前有焦點的按鈕，換題時也沒有把焦點送回該側。建議在遊戲暫停或尚未開始時以 `inert` 管理題區，把焦點送到當前可操作的控制項，換題後則移到該側題幹或首個選項。 [src/quad-duel.ts:132](src/quad-duel.ts:132)、[src/quad-duel.ts:160](src/quad-duel.ts:160)、[src/quad-duel.ts:243](src/quad-duel.ts:243)
- **答案在按下時立即提交，右鍵也會計分。** 我用 `button=2` 觸發作答，確認左側分數增加。觸控使用者碰錯選項後也無法滑開取消。建議滑鼠只接受主鍵，觸控分別追蹤每個 `pointerId`，在同一選項放開時才提交，並在滑出、`pointercancel` 或題號已變更時取消。這仍可保留雙人同時作答。 [src/quad-duel.ts:333](src/quad-duel.ts:333)
- **暫停期間，答對的一側仍會換題。** 我用模擬時鐘確認，答對後立即暫停，700 毫秒後該側題號仍會增加。答錯的凍結則會保留剩餘時間。建議答對後的延遲也在暫停時保存剩餘毫秒數，並讓 `nextQuestion()` 只在 `play` 階段執行。 [src/quad-duel.ts:229](src/quad-duel.ts:229)、[src/quad-duel.ts:252](src/quad-duel.ts:252)、[src/quad-duel.ts:308](src/quad-duel.ts:308)
- **遊戲區背景更新會重設新卡片的時長。** 遊戲區先用快取呈現，背景載入若發現資料有變，就重建卡片。既有十字交乘卡會保留時長，新卡片則回到預設 120 秒，連同入口網址一併重設。建議比照既有做法保留 `qd-card-time`，重建後同步更新連結，並測試選 60 秒後遇到背景更新的情況。 [src/main.ts:483](src/main.ts:483)、[src/main.ts:3445](src/main.ts:3445)、[src/quad-duel.ts:59](src/quad-duel.ts:59)

## 建議

- **用解集合比較選項，保留「重根」作為顯示資訊。** `one(3, 1, 4, 1)` 和 `double(rat(5))` 都表示 `{5}`，卻有不同的 `answerKey`，測試也直接排除 `one` 成為正解的可能。建議讓有理單值共用去重鍵，測試則獨立依根的個數與數值判定，再由畫面決定是否加註「重根」。 [shared/quad-duel.ts:99](shared/quad-duel.ts:99)、[tests/quad-duel.test.mjs:19](tests/quad-duel.test.mjs:19)
- **精確比對新路由，並測試實際點卡片進場。** `/games/quad-duel` 與既有十字交乘路由沒有直接衝突，但目前也會接收 `/games/quad-duel-extra`。建議分離查詢字串後精確比對路徑，並讓端對端測試點進卡片，核對所選時長和重點有帶入設定畫面。 [src/main.ts:3401](src/main.ts:3401)、[tests/e2e/quad-duel.spec.ts:31](tests/e2e/quad-duel.spec.ts:31)
- **用長分數選項驗證窄視窗與放大版面。** 答案禁止換行，外層會裁切，長分數在窄欄可能超出按鈕。建議允許在「或」處換行，窄欄切成單列，並保留現有的 64px 選項高度。 [src/quad.css:11](src/quad.css:11)、[src/quad.css:48](src/quad.css:48)、[src/quad.css:96](src/quad.css:96)

本次唯讀審查通過 TypeScript 檢查，8 項單元測試以記憶體打包執行後全數通過。另從顯示方程式獨立核算 320,800 道生成題，每題皆有四個不同的解集合且恰好一個正解。未重跑瀏覽器端對端測試，也未操作實體觸控大屏。
