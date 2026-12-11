# Codex 第 2 次複審（gpt-6.2-sol，reasoning high，唯讀）：解一元二次方程式對戰・題型複選（最後一輪）

## 上一輪逐條確認

- **提前重出舊題已修正。** 單選提公因式 `seed=14` 的前 113 對、單選乘法公式 `seed=11` 的前 86 對均無重複。逐一枚舉現有係數範圍後，19 個「題型 × 式型」的候選清單都與枚舉結果一致。另檢查 54,250 對，7,003 次放寬重複時，當輪題型都已找不到合法的新配對。[shared/quad-duel.ts:602](<shared/quad-duel.ts:602>)、[tests/quad-types.test.mjs:127](<tests/quad-types.test.mjs:127>)
- **耗盡後反覆搜尋已修正。** `exhausted` 在當輪題型的所有式型都找不到新配對後才記錄。已用題只會增加，因此後續可直接跳過嚴格搜尋。兩個原反例首次耗盡後，每對最多呼叫 `makeItem` 15 次與 22 次。[shared/quad-duel.ts:672](<shared/quad-duel.ts:672>)
- **題量說明部分修正。** 公式解已按每題 6.2 秒估算為 68 對，31 種組合各用 4 個 seed 驗證估計用量。舊有 400 對的註解已移除，仍有兩處文字需要收斂，見下方「應修」。[tests/quad-types.test.mjs:55](<tests/quad-types.test.mjs:55>)、[tests/quad-types.test.mjs:111](<tests/quad-types.test.mjs:111>)、[shared/quad-duel.ts:711](<shared/quad-duel.ts:711>)
- **1024 px 題型摘要已補。** 窄版樣式會顯示可換行的摘要，e2e 已檢查選兩種題型時摘要可見、上方列沒有水平溢出。本輪核對了程式與斷言，未重跑瀏覽器 e2e。[src/quad.css:483](<src/quad.css:483>)、[tests/e2e/quad-duel.spec.ts:456](<tests/e2e/quad-duel.spec.ts:456>)

## 阻擋（合併前必修）

**無阻擋。** 另核對 21,700 對，反轉題型順序、重複傳入代號、先讀右側第 350 題，均能重現相同題目與選項。耗盡後也只出所選題型，左右維持同式型、同方法組、同作答步驟與填格數，且不同題、不同解。雙方皆無解維持既定例外。TypeScript 型別檢查及 23 項對戰單元測試通過，測試本體以記憶體載入，工作區未修改。[shared/quad-duel.ts:622](<shared/quad-duel.ts:622>)、[shared/quad-duel.ts:659](<shared/quad-duel.ts:659>)

## 應修

- **讓題量說明與證據一致。** `quadTypePool` 註解仍說「抽 20 萬次就抽得齊」，交接檔與測試名稱仍說耗盡「只有測試到得了」。前者宜寫成抽樣估計。後者宜說明超過估計用量時仍可能耗盡，因為正式對戰只強制換題間隔，沒有強制看題與操作各花一秒。[shared/quad-duel.ts:800](<shared/quad-duel.ts:800>)、[docs/REVIEW-2026-12-11-quad-types.md:72](<docs/REVIEW-2026-12-11-quad-types.md:72>)、[tests/quad-types.test.mjs:149](<tests/quad-types.test.mjs:149>)

## 建議

- 把逐式型比對候選鍵集合的檢查納入回歸。現有斷言只比對提公因式、乘法公式合併去重後的題數。逐式型比對能在日後擴大係數範圍時抓到漏題。[tests/quad-types.test.mjs:127](<tests/quad-types.test.mjs:127>)
- 若要縮短接近耗盡時的單次出題延遲，可在同一對、同一式型內重用右側候選。現行 `pickPair` 換一個左題就會重新產生同一串右題，原反例首次建表的單對峰值在本機約 24–34 ms。[shared/quad-duel.ts:642](<shared/quad-duel.ts:642>)
