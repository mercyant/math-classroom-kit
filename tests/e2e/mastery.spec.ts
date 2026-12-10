// 個人化線上精熟評量端對端測試（tests/e2e/mastery.spec.ts）：
// 預設以合成資料（MCK_MASTERY_SEED=fixture）獨立運行：
// 教師登入 → 進 #/mastery → 重發 E2EM801-01 個人 QR → 學生免登入直訪 /m/<token>（驗證 KaTeX/JS/CSS 200）
// → 實測任務包內「數值填空題 + 數學符號鍵盤 + 逐步提示」→ 點「換人／離開」→ 教師確認並作廢舊卡。
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { expectTeacherHome } from './helpers';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8791}`;
const contexts: BrowserContext[] = [];

test.afterEach(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

async function teacherLogin(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expectTeacherHome(page);
}

test('個人精熟評量：教師戰情室、免登入 /m/<token> 直達、數值填空鍵盤與提示、作廢舊卡', async ({ browser }) => {
  test.setTimeout(120_000);

  // 1. 教師登入並進入「精熟館」
  const teacherCtx = await browser.newContext({ baseURL, viewport: { width: 1440, height: 900 }, acceptDownloads: true });
  contexts.push(teacherCtx);
  const tp = await teacherCtx.newPage();
  await teacherLogin(tp);
  await tp.goto('/#/mastery');

  await expect(tp.getByTestId('ms-matrix')).toBeVisible();
  // 寫入前明確斷言目標班級就是合成測試班級 E2EM801，絕不碰真實班級名冊
  const selectedTab = tp.locator('.ws-tab.selected');
  await expect(selectedTab).toContainText('E2EM801');
  const row01 = tp.locator('[data-testid="ms-stu-row"][data-student-key="115-E2EM801-01"]');
  await expect(row01).toBeVisible();
  await row01.locator('.ms-stu-link').click();
  await expect(tp.getByTestId('ms-stu-modal')).toBeVisible();

  const rotRes = tp.waitForResponse((r) => r.url().includes('/rotate') && r.request().method() === 'POST');
  await tp.getByTestId('ms-rotate-token').click();
  const rotJson = await (await rotRes).json();
  expect(rotJson.path).toMatch(/^\/m\/[0-9a-f]+$/);
  await expect(tp.getByTestId('ms-rotated-box')).toBeVisible();
  await tp.getByRole('button', { name: '關閉對話框' }).click();

  // 2. 學生使用全新獨立瀏覽器免登入直接打開 /m/<token>（非 hash 路徑！）
  const studentCtx = await browser.newContext({ baseURL, viewport: { width: 820, height: 1180 } });
  contexts.push(studentCtx);
  const sp = await studentCtx.newPage();

  const failedAssets: string[] = [];
  sp.on('response', (res) => {
    const u = res.url();
    if ((u.includes('/assets/') || u.endsWith('.woff2')) && res.status() >= 400) {
      failedAssets.push(`${res.status()} ${u}`);
    }
  });

  await sp.goto(rotJson.path);
  await expect(sp.getByTestId('ms-identity')).toContainText('01 號');
  await expect(sp.getByTestId('ms-summary-lights')).toBeVisible();
  await expect(sp.getByTestId('ms-mistakes')).toBeVisible();
  expect(failedAssets, '直接造訪 /m/<token> 時靜態資源與 KaTeX 字型應全數載入成功').toEqual([]);

  // 3. 點進專屬任務包（合成模式固定放 fix-rad-1: 化簡 √12 = 2√3）完整實測提示 + 未化簡提示 + 正答 + 進度即時更新
  const packCard = sp.locator('.ms-pack-card').first();
  await expect(packCard).toContainText('0 / 2');
  await sp.getByTestId('ms-open-pack').first().click();
  await expect(sp.getByTestId('ms-practice')).toBeVisible();
  await expect(sp.getByTestId('ms-intervention')).toBeVisible();
  // 交卷前救急站不得偷洩口訣正文
  await expect(sp.locator('.ms-tip-body')).toHaveCount(0);

  await expect(sp.getByTestId('ms-hint')).toBeVisible();
  await sp.getByTestId('ms-hint').click();
  await expect(sp.getByTestId('ms-hint-step')).toBeVisible();

  await expect(sp.getByTestId('ms-num-input')).toBeVisible();
  // 先輸未化簡的 √12 → 提醒「還沒化成最簡根式」且可修改重送
  await sp.getByTestId('ms-key-√').click();
  await sp.getByTestId('ms-num-input').type('12');
  await sp.getByTestId('ms-submit-num').click();
  await expect(sp.getByTestId('ms-feedback')).toContainText('最簡根式');

  // 清空改輸正解 2√3 → 答對，但因看過提示，連對維持 0
  await sp.getByTestId('ms-num-input').fill('');
  await sp.getByTestId('ms-num-input').type('2');
  await sp.getByTestId('ms-key-√').click();
  await sp.getByTestId('ms-num-input').type('3');
  await sp.getByTestId('ms-submit-num').click();
  await expect(sp.getByTestId('ms-feedback')).toContainText('答對了');
  await expect(sp.getByTestId('ms-q-state')).toContainText('連對 0');

  // 4. 回技能地圖：應重新拉取總覽並顯示任務包進度 1/2，再點「換人 / 離開」
  await sp.getByTestId('ms-feedback').getByRole('button', { name: '回技能地圖' }).click();
  await expect(sp.getByTestId('ms-skill-G8-2-2-01')).toBeVisible();
  await expect(sp.locator('.ms-pack-card').first()).toContainText('1 / 2');
  await sp.getByTestId('ms-leave').click();
  await expect(sp.locator('#login-form')).toBeVisible();

  // 5. 教師重發全班護照卡 PDF 並驗證舊個人網址立即失效
  await tp.getByTestId('ms-export-pdf').click();
  const dlPromise = tp.waitForEvent('download');
  await tp.getByRole('button', { name: '確認重發並下載 PDF' }).click();
  const dl = await dlPromise;
  expect(dl.suggestedFilename()).toContain('個人精熟護照卡_零姓名.pdf');

  await sp.goto(rotJson.path);
  await expect(sp.getByTestId('ms-error')).toBeVisible();
});
