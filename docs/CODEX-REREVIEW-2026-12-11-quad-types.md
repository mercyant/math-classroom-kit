# Codex 第 1 次複審（gpt-6.2-sol，reasoning high，唯讀）：解一元二次方程式對戰・題型複選

## 上一輪逐條確認

- **阻擋｜原案例已修，問題仍存在。** 單選乘法公式、`seed=11` 時，前 86 對皆無重複。`pickPair` 會在左題找不到搭檔時換下一個左題，但右題仍只有 400 次嘗試。單選提公因式有可重現的反例，見下方阻擋項目。現有回歸只測提公因式的 `seed=5`、`11`，且只測到第 112 對。[shared/quad-duel.ts:607](<shared/quad-duel.ts:607>)、[tests/quad-types.test.mjs:127](<tests/quad-types.test.mjs:127>)
- **應修｜公式解的 7 分鐘題量已修正。** 測試改用 4 個 seed、每個 150 對找動作最少的題，公式解更新為每題 6.2 秒、7 分鐘 68 對，交接檔也標明是情境估計。31 種組合各跑 4 個 seed 的指定題量，皆無重複。[tests/quad-types.test.mjs:46](<tests/quad-types.test.mjs:46>)、[tests/quad-types.test.mjs:111](<tests/quad-types.test.mjs:111>)、[docs/REVIEW-2026-12-11-quad-types.md:63](<docs/REVIEW-2026-12-11-quad-types.md:63>)
- **應修｜1024 px 題型摘要已補。** 方程式對戰的窄版 CSS 覆寫了共用的隱藏規則。e2e 已加入可見性與上方列水平溢出的斷言，案例選了配方法與公式解。本輪依程式碼確認，未重跑瀏覽器 e2e。[src/quad.css:483](<src/quad.css:483>)、[tests/e2e/quad-duel.spec.ts:456](<tests/e2e/quad-duel.spec.ts:456>)

## 阻擋（合併前必修）

- **仍有合法新題時，抽樣上限會讓程式提前重出舊題。** 單選提公因式、`seed=14`，前 112 對共用了 224 道題。第 113 對仍可配 \(5x^2=-6x\) 和 \(6x^2=-7x\)。兩題同式型、同 `methodsKey`，解集合不同，也都沒出過。右側最早在 `attempt=425` 才抽到其中一道（從 0 起算），超出 `0–399` 的搜尋範圍，實際重出了 \(x^2=-17x\) 和 \(x^2=22x\)。放寬前應確定目前題型已無合法新配對，並加上 `seed=14` 第 113 對的回歸測試。這是上一輪阻擋的新反例，未發現其他阻擋。[shared/quad-duel.ts:607](<shared/quad-duel.ts:607>)、[shared/quad-duel.ts:621](<shared/quad-duel.ts:621>)、[docs/REVIEW-2026-12-11-quad-types.md:32](<docs/REVIEW-2026-12-11-quad-types.md:32>)

## 應修

- **題池耗盡後，每對仍重跑兩輪嚴格搜尋。** 兩個式型都沒有新左題時，每對仍先呼叫 `makeItem` \(2\times(60+400)=920\) 次，才進入允許重複的搜尋。實測單選提公因式、`seed=5`，第 126–280 對每對呼叫 922–941 次。接近耗盡時，每個可用左題也會重新生成同一串右側候選。可在同一輪搜尋重用右側候選，並在確定某題型已無合法新配對後記住結果。已用題只會增加，之後排到該題型即可跳過嚴格搜尋。[shared/quad-duel.ts:593](<shared/quad-duel.ts:593>)、[shared/quad-duel.ts:607](<shared/quad-duel.ts:607>)
- **題量說明仍有過度保證。** 20 萬次與 40 萬次抽樣得到相同題數，只能確認這兩次抽樣結果一致。交接檔的「已經抽齊」和原始碼仍保留的「不重複保證到 400 對」應一併修正，清楚標明抽樣題數、指定 seed 的測試範圍和情境估計。[docs/REVIEW-2026-12-11-quad-types.md:45](<docs/REVIEW-2026-12-11-quad-types.md:45>)、[tests/quad-types.test.mjs:66](<tests/quad-types.test.mjs:66>)、[shared/quad-duel.ts:649](<shared/quad-duel.ts:649>)、[shared/quad-duel.ts:677](<shared/quad-duel.ts:677>)

## 建議

- **保留可重現性與公平性的回歸檢查。** 同 seed 下，反轉題型順序、傳入重複代號，或先讀右側較後面的題目，前 150 對的題目及選項都一致。另抽查 5,600 對，左右維持同題型、同式型、同 `methodsKey`、不同題及不同解，雙方皆無解的既定例外照常。每個可行方法的步驟與填格數也一致。改搜尋策略時可沿用這些檢查。[shared/quad-duel.ts:589](<shared/quad-duel.ts:589>)、[shared/quad-duel.ts:635](<shared/quad-duel.ts:635>)、[tests/quad-steps.test.mjs:278](<tests/quad-steps.test.mjs:278>)
- **補鍵盤、讀屏與全選窄版驗證。** 平方差兩個負數欄位都已啟用括號，判分測試通過。鍵盤與讀屏仍可補測 `Tab`、空白鍵、`Enter`，以及讀屏聚焦時能否取得「含開平方、無解」等題型說明。1024 px 也可加測五種全選的摘要。[shared/quad-steps.ts:204](<shared/quad-steps.ts:204>)、[src/quad-duel.ts:88](<src/quad-duel.ts:88>)、[src/quad-duel.ts:172](<src/quad-duel.ts:172>)、[tests/e2e/quad-duel.spec.ts:456](<tests/e2e/quad-duel.spec.ts:456>)
- **提交時排除暫存輸出。** `git status` 仍列出 `.tmp-pool/` 的探查腳本、建置輸出和兩份審核任務文字。專案已有排除代理任務暫存檔的條目，但目前的檔名未命中。[.gitignore:24](<.gitignore:24>)、[.tmp-pool/check.txt:2](<.tmp-pool/check.txt:2>)、[docs/codex-rereview-task-quad-types.txt:1](<docs/codex-rereview-task-quad-types.txt:1>)

唯讀驗證中，TypeScript 型別檢查通過。原單元測試啟動程序需要寫入暫存目錄，因此改用記憶體載入，保留測試本體執行，對戰相關 23 項全數通過。未修改檔案。
