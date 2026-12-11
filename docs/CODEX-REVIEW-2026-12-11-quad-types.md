# Codex 審查（gpt-6.2-sol，reasoning high，唯讀）：解一元二次方程式對戰・題型複選（第 1 輪）

有 **1 項阻擋**。單選乘法公式時，題池還有符合左右配對規則的新題，程式就會重出舊題。唯讀重跑對戰相關單元測試 22 項及 TypeScript 型別檢查，全部通過。介面與讀屏部分依程式碼判讀。

## 阻擋（合併前必修）

- **還有新題可配對，就放寬成允許重複。** 單選乘法公式、`seed=11`，第 85 對重出了先前的 \(16x^2-121=0\) 和 \(9x^2-256=0\)。嚴格搜尋固定採用第一道未出過的左題 \(x^2-36=0\)，找不到同為首項係數 1 的新右題後，就放棄這個式型。當時 \(36x^2-25=0\) 和 \(9x^2-361=0\) 都沒出過，兩題解不同，`methodsKey` 相同，而且兩道都抽得到。放寬前應繼續嘗試其他左題，或用剩餘題目確定已無合法配對。這組 seed 可直接加入回歸測試。[shared/quad-duel.ts:599](<shared/quad-duel.ts:599>)、[docs/REVIEW-2026-12-11-quad-types.md:32](<docs/REVIEW-2026-12-11-quad-types.md:32>)

## 應修

- **7 分鐘題量是情境估計，公式解的估計還漏了較快題目。** 單選公式解、`seed=8`，左側第 9 題是 \(x^2+5=0\)。配方法同列最佳做法，選方法、填兩格、放答案共 4 個動作。沿用交接檔的假設是每題 6.2 秒，因此用同一算法應測到 68 對，原測試只測 46 對。看題及每動作各 1 秒也只是估算，遊戲沒有強制這兩段時間。現有測試證實 31 種組合在各 4 個 seed 的指定前綴內無重複。若要宣稱正式 7 分鐘保證不重複，需要由出題規則保證。[tests/quad-types.test.mjs:46](<tests/quad-types.test.mjs:46>)、[tests/quad-types.test.mjs:110](<tests/quad-types.test.mjs:110>)、[docs/REVIEW-2026-12-11-quad-types.md:55](<docs/REVIEW-2026-12-11-quad-types.md:55>)
- **1024 px 寬的對戰畫面看不到已選題型。** 新摘要沿用 `.xd-focus-tag`，而共用 CSS 在 1100 px 以下會隱藏整個標籤。交接檔列出的 1024×1366 也會發生。可為雙人方程式對戰加上窄版摘要。[src/quad-duel.ts:568](<src/quad-duel.ts:568>)、[src/cross.css:738](<src/cross.css:738>)

## 建議

- **題池數量與實際可配對數分開報。** 這次重算得到 226、174、1256、2173、1328 題。19 個式型皆有合格題，全體抽樣通過率約 43%～100%，未見特別難通過 `fits` 的式型。十字交乘、配方法、公式解各用 4 個 seed 另查到 300 對無重複。兩次抽樣得到相同題數只能支持題池估計，要確認已抽齊，可枚舉有限係數，再按式型和 `methodsKey` 統計配對容量。[shared/quad-duel.ts:229](<shared/quad-duel.ts:229>)、[shared/quad-duel.ts:733](<shared/quad-duel.ts:733>)
- **平方差判分正確，畫面應替負數補括號。** `alt` 只接受兩格同填 \(-m\)，等同交換兩個因式。一正一負仍判錯。目前兩格未啟用負數括號，填到一半可能顯示 `+−` 或 `−−`。放寬的係數仍在國二解法範圍內，抽樣未見正解磚缺失。可用 \(9x^2-400=0\) 和 \(25x^2-120x+144=0\) 補驗大數字的觸控版面。[shared/quad-steps.ts:202](<shared/quad-steps.ts:202>)、[src/quad-duel.ts:259](<src/quad-duel.ts:259>)
- **補上鍵盤與讀屏回歸。** 卡片使用原生核取方塊，設定頁使用帶 `aria-pressed` 的按鈕。全取消會移除卡片連結的 `href`、停用設定頁開始鈕，並由開始事件再檢查一次。現有 e2e 走點擊路徑。可補 `Tab`、空白鍵及 `Enter`，並用 `aria-describedby` 讓讀屏使用者聚焦時也能聽到「配方法含開平方」等說明。舊 `focus` 網址映射正常，未見遺留的單選行為，`.qd-unit` 樣式已無使用者。[src/quad-duel.ts:88](<src/quad-duel.ts:88>)、[src/quad-duel.ts:831](<src/quad-duel.ts:831>)、[tests/e2e/quad-duel.spec.ts:483](<tests/e2e/quad-duel.spec.ts:483>)、[shared/quad-duel.ts:655](<shared/quad-duel.ts:655>)、[src/quad.css:2](<src/quad.css:2>)

出題歸類與輪替符合設計。平方差等雙最佳做法的題，只要其中一種屬於所選題型就能出現。放寬後仍維持同題型、同式型、同方法組，左右不同題且不同解，雙方皆無解是既定例外。抽查同 seed 並交換選項順序，仍重現相同題目與選項。[shared/quad-duel.ts:262](<shared/quad-duel.ts:262>)、[shared/quad-duel.ts:559](<shared/quad-duel.ts:559>)
