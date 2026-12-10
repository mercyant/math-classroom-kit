# Codex 複審（gpt-6.2-sol，reasoning high，唯讀）：解一元二次方程式・選方法＋拖拉計算過程（第 2 輪）

## 上一輪逐條確認

我以 `git status`、`git diff HEAD` 和兩個未追蹤檔案的 diff 核對了指定的九個檔案。兩組單元測試以唯讀方式執行，14 項全過，TypeScript `--noEmit` 也通過。Playwright 受唯讀環境限制，無法建立暫存目錄。瀏覽器版面、全螢幕與實機多點觸控仍待驗證。

| 上一輪項目 | 複審結果 |
|---|---|
| 阻擋 1．同側指標互搶 | **部分修好。** 一般數字磚已在按下時同時檢查點選與拖曳，新增測試涵蓋「先按格、再拖磚」。十字交乘的內嵌作答區仍接受兩個並行操作。 [src/quad-duel.ts:653](<src/quad-duel.ts:653>)、[src/cross-pad.ts:582](<src/cross-pad.ts:582>)、[tests/e2e/quad-duel.spec.ts:326](<tests/e2e/quad-duel.spec.ts:326>) |
| 阻擋 2．十字交乘的 600 毫秒轉場 | **暫停、手動結束與離頁已修好。** 暫停會保留剩餘延遲，結算和離頁會清除回呼。自然到期仍有轉場先於結算的空窗，詳見「應修」。 [src/quad-duel.ts:208](<src/quad-duel.ts:208>)、[src/quad-duel.ts:345](<src/quad-duel.ts:345>)、[src/quad-duel.ts:575](<src/quad-duel.ts:575>) |
| 阻擋 3．公式解誤判等價答案 | **已修好。** 實際重跑 `factor&seed=0` 第 2 題，\(\frac{-8\pm4}{-4}\) 已通過。公式解與開平方的最後一步都依解集合判定。 [shared/quad-steps.ts:317](<shared/quad-steps.ts:317>)、[shared/quad-steps.ts:350](<shared/quad-steps.ts:350>) |
| 阻擋 4．全螢幕拖曳影子消失 | **程式結構已修好。** 影子掛在全螢幕根元素內，並退出 Tab 順序。影子的字級仍有版面問題，見「建議」。 [src/quad-duel.ts:686](<src/quad-duel.ts:686>)、[src/quad-duel.ts:773](<src/quad-duel.ts:773>) |
| 應修 1．同題型、同最佳做法的作答量 | **部分修好。** 已配對化簡後首項係數是否為 1，解掉原先乘法公式和十字交乘的兩格對四格問題。公式解仍有同為唯一最佳做法、必填 11 格對 8 格的題對。 [shared/quad-duel.ts:668](<shared/quad-duel.ts:668>)、[shared/quad-steps.ts:306](<shared/quad-steps.ts:306>) |
| 應修 2．十字交乘罰時與錯次 | **部分修好。** 罰時已改為 2.5 秒，結算錯次仍會漏計。 [src/quad-duel.ts:337](<src/quad-duel.ts:337>)、[src/cross-pad.ts:432](<src/cross-pad.ts:432>) |
| 應修 3．公式代入判準 | **部分修好。** 實測 \(5x^2=6x\) 的平方格填 \(6\) 已通過。乘積等價的判準仍有缺口，負判別式題也仍先呈現含負數平方根的 `x=…`。 [shared/quad-steps.ts:269](<shared/quad-steps.ts:269>) |
| 應修 4．鍵盤焦點與讀屏 | **部分修好。** 已新增格號、目前值、錯誤狀態及磚的 `aria-pressed`。同一步重繪仍跳回第一張磚，公式格也仍只報序號。 [src/quad-duel.ts:226](<src/quad-duel.ts:226>)、[src/quad-duel.ts:276](<src/quad-duel.ts:276>) |

## 阻擋（合併前必修）

1. **十字交乘的第二根手指仍能吃掉第一根手指的作答。** 先點選卡 A，第一指按住空格，第二指把卡 B 拖到另一格並先放開。十字交乘只檢查是否已有拖曳，第二指可以開始操作。放入 B 時會清掉共用的 `st.selected`，第一指放開時便放不進 A。外層數字磚的鎖定會略過十字交乘區。應在內嵌作答區也套用同側單指標規則，補測「格子先按、第二指先放」的順序。 [src/quad-duel.ts:653](<src/quad-duel.ts:653>)、[src/cross-pad.ts:488](<src/cross-pad.ts:488>)、[src/cross-pad.ts:582](<src/cross-pad.ts:582>)

2. **兩側都選唯一最佳做法，仍可能相差整一步與三次放磚。** 已用出題器重現 `focus=formula&seed=0` 第 2 題。左側 \(x^2+3x-9=0\) 要化簡 \(\sqrt{45}=3\sqrt5\)，公式解共填 11 格。右側 \(x^2+3x+1=0\) 直接用 \(\sqrt5\)，只填 8 格。兩邊的唯一最佳做法都是公式解，限時賽先比答對題數，這個差異會直接影響得分機會。配對時應檢查最佳做法的實際步數與必填格數。 [shared/quad-duel.ts:556](<shared/quad-duel.ts:556>)、[shared/quad-steps.ts:306](<shared/quad-steps.ts:306>)、[src/quad-duel.ts:109](<src/quad-duel.ts:109>)

## 應修

- **十字交乘應在判錯當下記一次錯。** `place()` 先呼叫 `update()`，才設置 `penalty=true`。凍結開始和解除都沒有通知 `onUpdate`，所以填錯一次、自動解凍、再填對的正常流程會漏計。暫停時反而可能透過 `freeze()` 觸發更新，讓相同作答得到不同錯次。應從判錯事件直接回報，並驗證結算顯示「錯 1 次」。 [src/cross-pad.ts:432](<src/cross-pad.ts:432>)、[src/cross-pad.ts:510](<src/cross-pad.ts:510>)、[src/cross-pad.ts:790](<src/cross-pad.ts:790>)、[src/quad-duel.ts:337](<src/quad-duel.ts:337>)
- **十字交乘轉場應再查一次實際截止時間。** `armAdvance()` 只檢查 `phase`，所以截止後、100 毫秒計時輪詢結算前，仍可能切到答案卡。答案送出與計分已有截止檢查，這個空窗會改變畫面。 [src/quad-duel.ts:345](<src/quad-duel.ts:345>)、[src/quad-duel.ts:484](<src/quad-duel.ts:484>)、[src/quad-duel.ts:538](<src/quad-duel.ts:538>)
- **公式代入的題意與判定應一致。** 實測 \(x^2-4x+3=0\) 可用現有磚填出 \((-1)(-3)=1\cdot3\)，目前會標兩格錯。如果要評量係數辨識，請標明每格的係數角色並一致判定。如果要評量代入後算式，請依平方和乘積判定。負判別式題可先做 \(b^2-4ac\)，再寫「無實數解」。 [shared/quad-steps.ts:272](<shared/quad-steps.ts:272>)、[tests/quad-steps.test.mjs:92](<tests/quad-steps.test.mjs:92>)
- **保留鍵盤操作位置。** 同一步選磚或改格後，應把焦點還給原控制項。進入十字交乘應聚焦第一個可操作項目，因為目前的查詢會先命中格子，首項為 1 時可能命中固定格。公式格可再補上「分母」「判別式中的一次項係數」等用途。 [src/quad-duel.ts:231](<src/quad-duel.ts:231>)、[src/quad-duel.ts:276](<src/quad-duel.ts:276>)、[src/quad-duel.ts:355](<src/quad-duel.ts:355>)

## 建議

- **版面測試量實際命中區與拖曳字級。** 1024×1366 的公式格依 CSS 約為 41×38 px。現行測試比對外層 `.qd-pad` 邊界，可能漏掉 `.qd-body` 的裁切。另有一個可由程式確認的字級問題：影子移到根元素後，原磚的 `--qd-font` 仍定義在 `.qd-body`，因此影子會繼承外層字級。可在複製時帶入原磚的計算後字級，並以全螢幕、較寬的填入值及答案卡驗證實際命中。 [src/quad.css:48](<src/quad.css:48>)、[src/quad.css:361](<src/quad.css:361>)、[src/quad-duel.ts:686](<src/quad-duel.ts:686>)、[tests/e2e/quad-duel.spec.ts:397](<tests/e2e/quad-duel.spec.ts:397>)
- **把整局去重寫成正式規則。** 本輪用三種模式各 40 個種子檢查前 350 對，未發現重題。出題器仍允許嚴格配對失敗後放寬去重。若整局去重是正式賽規，應明確處理題池耗盡。 [shared/quad-duel.ts:556](<shared/quad-duel.ts:556>)
