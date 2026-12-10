// 解一元二次方程式・雙人大屏對戰（#/games/quad-duel）：
// 遊戲區 → 「解一元二次方程式對戰」類別 → 卡片；開始 → 倒數 → 對戰；
// 左邊點對的選項（data-correct）加分並自動換題；右邊點錯的選項看到正確答案＋凍結倒數，凍結後換下一題、分數不變；
// 時間到出現結算；整段沒有 console error。
import { test, expect, type Page } from '@playwright/test';
import { expectTeacherHome } from './helpers';

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expectTeacherHome(page);
}
/** 在選項按鈕上送 pointerdown（遊戲用 pointerdown 作答） */
async function tap(page: Page, side: 'L' | 'R', opt: number) {
  await page.getByTestId(`qd-opt-${side}-${opt}`).dispatchEvent('pointerdown', { pointerId: side === 'L' ? 1 : 2, isPrimary: true, bubbles: true });
}

test('quad duel: open from the games area, right answer scores and advances, wrong answer freezes then advances, time-up shows result, no console errors', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await login(page);

  // 遊戲區：第一層有新的類別卡，進去看到對戰卡
  await page.goto('/#/games');
  await expect(page.getByRole('heading', { name: '遊戲區' })).toBeVisible();
  await expect(page.getByTestId('game-category-raid')).toBeVisible();
  await expect(page.getByTestId('game-category-cross')).toBeVisible();
  await page.getByTestId('game-category-quad').click();
  const unit = page.getByTestId('game-unit-g8-4');
  await expect(unit.getByTestId('game-quad-duel')).toBeVisible();
  await expect(unit.getByTestId('open-quad-mix')).toBeVisible();
  // 返回類別再進來也正常
  await page.getByTestId('game-back-root').click();
  await expect(page.getByTestId('game-category-quad')).toBeVisible();

  // 用測試參數開：10 秒、凍結 1.5 秒、固定 seed
  await page.goto('/#/games/quad-duel?focus=mix&time=10&seed=5&test=1&freeze=1500');
  const duel = page.getByTestId('quad-duel');
  await expect(duel).toBeVisible();
  await expect(duel).toHaveAttribute('data-phase', 'setup');
  await page.getByTestId('qd-start').click();
  await expect(duel).toHaveAttribute('data-phase', 'countdown');
  await expect(duel).toHaveAttribute('data-phase', 'play', { timeout: 6000 });

  const L = page.getByTestId('qd-side-L');
  const R = page.getByTestId('qd-side-R');
  // 左邊答對：加 1 分、顯示答對、之後換第 2 題
  const lEq = await page.getByTestId('qd-eq-L').innerHTML();
  const lCorrect = Number(await L.getAttribute('data-correct'));
  expect(lCorrect).toBeGreaterThanOrEqual(0);
  expect(lCorrect).toBeLessThan(4);
  await tap(page, 'L', lCorrect);
  await expect(page.getByTestId('qd-score-L')).toHaveText('1');
  await expect(page.getByTestId('qd-feedback-L')).toContainText('答對了');
  await expect(L).toHaveAttribute('data-index', '1');
  expect(await page.getByTestId('qd-eq-L').innerHTML()).not.toBe(lEq);
  await expect(page.getByTestId('qd-score-R')).toHaveText('0');

  // 右邊答錯：看到正確答案與凍結倒數，凍結中點選無效；凍結後換題、分數仍 0
  const rCorrect = Number(await R.getAttribute('data-correct'));
  const rWrong = (rCorrect + 1) % 4;
  await tap(page, 'R', rWrong);
  await expect(page.getByTestId('qd-feedback-R')).toContainText('答錯了');
  await expect(page.getByTestId('qd-wait-R')).toBeVisible();
  await expect(page.getByTestId(`qd-opt-R-${rCorrect}`)).toHaveClass(/reveal/);
  await tap(page, 'R', rCorrect);
  await expect(page.getByTestId('qd-score-R')).toHaveText('0');
  await expect(R).toHaveAttribute('data-index', '0');
  await expect(R).toHaveAttribute('data-index', '1', { timeout: 4000 });
  await expect(page.getByTestId('qd-wait-R')).toHaveCount(0);
  await expect(page.getByTestId('qd-score-R')).toHaveText('0');
  // 換題後右邊可以再作答
  await tap(page, 'R', Number(await R.getAttribute('data-correct')));
  await expect(page.getByTestId('qd-score-R')).toHaveText('1');

  // 時間到：出現結算，分數一致
  await expect(page.getByTestId('qd-result')).toBeVisible({ timeout: 12_000 });
  await expect(duel).toHaveAttribute('data-phase', 'over');
  await expect(page.getByTestId('qd-final-L')).toHaveText('1');
  await expect(page.getByTestId('qd-final-R')).toHaveText('1');
  await expect(page.getByTestId('qd-result-title')).not.toBeEmpty();

  expect(errors).toEqual([]);
});

test('quad duel: right-click does not answer; pausing right after a correct answer holds the next question until 繼續; the card time and focus carry into setup', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  await login(page);
  // 從卡片進場：選 60 秒、混合，設定畫面帶入
  await page.goto('/#/games');
  await page.getByTestId('game-category-quad').click();
  await page.locator('input[name="qd-card-time"][value="60"]').check({ force: true });
  await expect(page.getByTestId('open-quad-mix')).toHaveAttribute('href', /focus=mix&time=60/);
  await page.getByTestId('open-quad-mix').click();
  const duel = page.getByTestId('quad-duel');
  await expect(duel).toHaveAttribute('data-phase', 'setup');
  await expect(page.getByTestId('qd-focus-mix')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('input[name="qd-time"][value="60"]')).toBeChecked();

  await page.goto('/#/games/quad-duel?focus=factor&time=30&seed=7&test=1&freeze=1500');
  await page.getByTestId('qd-start').click();
  await expect(duel).toHaveAttribute('data-phase', 'play', { timeout: 6000 });
  const L = page.getByTestId('qd-side-L');
  const c = Number(await L.getAttribute('data-correct'));
  // 右鍵不算作答
  await page.getByTestId(`qd-opt-L-${c}`).dispatchEvent('pointerdown', { pointerType: 'mouse', button: 2, bubbles: true });
  await expect(page.getByTestId('qd-score-L')).toHaveText('0');
  await expect(page.getByTestId(`qd-opt-L-${c}`)).toBeEnabled();
  // 答對後立刻暫停：暫停中不換題，繼續後才換
  await page.getByTestId(`qd-opt-L-${c}`).dispatchEvent('pointerdown', { pointerType: 'mouse', button: 0, bubbles: true });
  await page.getByTestId('qd-pause').click();
  await expect(duel).toHaveAttribute('data-phase', 'paused');
  await expect(page.getByTestId('qd-score-L')).toHaveText('1');
  await page.waitForTimeout(1200);
  await expect(L).toHaveAttribute('data-index', '0');
  await page.getByTestId('qd-resume').click();
  await expect(duel).toHaveAttribute('data-phase', 'play');
  await expect(L).toHaveAttribute('data-index', '1', { timeout: 3000 });
  await page.getByTestId('qd-end').click();
  await expect(page.getByTestId('qd-result')).toBeVisible();
  expect(errors).toEqual([]);
});
