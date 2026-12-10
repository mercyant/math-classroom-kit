-- 個人化線上精熟評量：為既有 0004 資料庫無損補上單交易原子鎖定欄位 claim_token
ALTER TABLE mastery_deliveries ADD COLUMN claim_token TEXT NOT NULL DEFAULT '';
ALTER TABLE mastery_states ADD COLUMN claim_token TEXT NOT NULL DEFAULT '';
