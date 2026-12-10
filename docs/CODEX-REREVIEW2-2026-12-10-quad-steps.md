# Codex 第 2 次複審（gpt-6.2-sol，reasoning high，唯讀）：解一元二次方程式・選方法＋拖拉計算過程（第 3 輪，最後一輪）

## 上一輪逐條確認

1. **阻擋｜十字交乘同側多指：部分修好。** 第一指仍按住格子時，捕獲階段會擋下第二指，修掉原本第二指先放、清掉第一指選卡的路徑。新的指標鎖有清理缺口，見下節。 [src/quad-duel.ts:645](<src/quad-duel.ts:645>)
2. **阻擋｜左右最佳做法的作答量：已修好。** `focus=formula&seed=0` 第 2 題現在左右皆為公式解 4 步、11 格。另用三種模式各 40 個種子、每局前 350 對，比對實際步驟與各步必填格數，42,000 對皆一致，涵蓋所有可行方法。 [shared/quad-duel.ts:556](<shared/quad-duel.ts:556>)、[shared/quad-duel.ts:668](<shared/quad-duel.ts:668>)
3. **應修｜十字交乘錯次：已修好。** `penalize()` 每次判錯直接呼叫一次 `onWrong`，該側立即加一次錯。暫停與解凍不會重複計數。獨立十字交乘未傳入這個選用回呼。 [src/cross-pad.ts:434](<src/cross-pad.ts:434>)、[src/quad-duel.ts:338](<src/quad-duel.ts:338>)
4. **應修｜截止後仍轉場：已修好。** 十字交乘轉答案卡與答對後換題均經過 `armAdvance()`。回呼執行前會查 `inTime()`，到期即結算。 [src/quad-duel.ts:345](<src/quad-duel.ts:345>)、[src/quad-duel.ts:485](<src/quad-duel.ts:485>)
5. **應修｜公式代入：判定與流程已修好。** 實際重跑 \(x^2-4x+3=0\)，平方格填 \(4\)、乘積兩格填 \((-1)(-3)\) 可以通過，分子的 \(-b\) 與分母的 \(2a\) 仍各自核對。負判別式題先代入並算出 \(b^2-4ac\)，再判斷解的情形。 [shared/quad-steps.ts:269](<shared/quad-steps.ts:269>)
6. **應修｜鍵盤焦點：部分修好。** 同一步重繪會找回原本的磚或格子，進入十字交乘會先聚焦可用卡片。公式格仍只讀格號，延遲換題也可能搶走另一側焦點。 [src/quad-duel.ts:231](<src/quad-duel.ts:231>)、[src/quad-duel.ts:276](<src/quad-duel.ts:276>)、[src/quad-duel.ts:355](<src/quad-duel.ts:355>)

## 阻擋（合併前必修）

- **十字交乘的指標鎖可能跨題卡住，讓一側無法再用觸控作答。** 外層對作答區內任何 `pointerdown` 都先記錄 `crossPointer`，但只在同一側收到結束事件才清除。用滑鼠按住交乘結果區等未擷取指標的位置，再移到另一側放開，原側就收不到 `pointerup`。觸控也有同一個清理缺口。若在答對後的 600 毫秒轉場期間按住作答區，內層會拒絕作答，外層卻已上鎖。作答板拆除後，`lostpointercapture` 可送到 `document`，殘留的 ID 便會擋住後續新手指。以現行監聽器重播這兩種事件路徑，後續指標均被擋下。建議只在作答板接受操作時上鎖，並在取消、暫停及作答板拆除時清鎖。 [src/quad-duel.ts:285](<src/quad-duel.ts:285>)、[src/quad-duel.ts:649](<src/quad-duel.ts:649>)、[src/cross-pad.ts:585](<src/cross-pad.ts:585>)、[W3C Pointer Events §9.5](https://www.w3.org/TR/pointerevents3/#implicit-release-of-pointer-capture)

## 應修

- **補公式格的用途。** 公式代入有兩個 \(b\) 格與兩個 \(a\) 格，各自的判定條件不同。讀屏標籤宜說出「分子中的一次項係數」「判別式中的一次項係數」「分母中的二次項係數」等用途。負判別式的結論可明寫「無實數解」。 [src/quad-duel.ts:231](<src/quad-duel.ts:231>)、[shared/quad-steps.ts:286](<shared/quad-steps.ts:286>)、[shared/quad-steps.ts:300](<shared/quad-steps.ts:300>)
- **延遲換題應尊重目前的焦點。** 左側用鍵盤答對後，若操作者在換題前已把焦點移到右側，左側保留的 `kb` 狀態仍會把焦點拉回左側第一張方法卡。只有在焦點仍屬於換題側時才應主動移動。 [src/quad-duel.ts:276](<src/quad-duel.ts:276>)、[src/quad-duel.ts:292](<src/quad-duel.ts:292>)

## 建議

- **補兩個回歸斷言。** 多指測試先選卡 A，再確認第二指先放後，第一指仍能把 A 放入原格。配對測試直接比較 `quadPlan()` 的各步格數，現有的 `methodsKey` 字串相等斷言無法抓到步驟模板日後改動造成的差異。 [tests/e2e/quad-duel.spec.ts:383](<tests/e2e/quad-duel.spec.ts:383>)、[tests/quad-steps.test.mjs:199](<tests/quad-steps.test.mjs:199>)

本輪維持唯讀。`git diff --check` 與 TypeScript `--noEmit` 通過，三份相關單元測試以記憶體編譯執行，29 項全過。Playwright 因唯讀環境無法建立暫存目錄，本輪未重跑 E2E，也未驗證實體觸控大屏。
