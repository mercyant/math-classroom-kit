import { test, expect, type Page } from '@playwright/test';
import { expectTeacherHome } from './helpers';

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expectTeacherHome(page);
}

test('大屏對戰（方程式＆十字交乘）：三班程度分類配對、難度推薦與換下一組對手無錯誤', async ({ page }) => {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));

  await login(page);

  // 1. 解一元二次方程式大屏對戰：選 815 班 -> 自動配對 -> 開戰結束 -> 換下一組
  await page.setViewportSize({ width: 1366, height: 768 });
  await page.goto('/#/games/quad-duel?test=1&time=2');
  await expect(page.getByTestId('quad-duel')).toHaveAttribute('data-phase', 'setup');

  await page.getByTestId('qd-match-class-815').click();
  await expect(page.getByTestId('qd-match-status')).toContainText('已配對 815-');
  const firstL = await page.getByTestId('qd-side-label-L').textContent();
  const firstR = await page.getByTestId('qd-side-label-R').textContent();
  expect(firstL).toMatch(/^紅方・815-\d+（[SABC] /);
  expect(firstR).toMatch(/^藍方・815-\d+（[SABC] /);
  expect(firstL).not.toBe(firstR);

  // 水平不溢出
  const overflowQ = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowQ).toBe(false);

  await page.getByTestId('qd-start').scrollIntoViewIfNeeded();
  await page.getByTestId('qd-start').click();
  await expect(page.getByTestId('quad-duel')).toHaveAttribute('data-phase', 'play', { timeout: 6000 });
  await expect(page.getByTestId('quad-duel')).toHaveAttribute('data-phase', 'over', { timeout: 6000 });

  await expect(page.getByTestId('qd-next-pair')).toBeVisible();
  await page.getByTestId('qd-next-pair').click();
  await expect(page.getByTestId('quad-duel')).toHaveAttribute('data-phase', 'countdown');
  const nextL = await page.getByTestId('qd-side-label-L').textContent();
  expect(nextL).toMatch(/^紅方・815-\d+/);

  // 2. 十字交乘大屏對戰：選 909 班 + B 級 -> 確認兩邊皆為 B 級且自動推薦「x² 係數不為 1」
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto('/#/games/cross-duel?test=1&time=2');
  await expect(page.getByTestId('cross-duel')).toHaveAttribute('data-phase', 'setup');

  await page.getByTestId('xd-match-class-909').click();
  await page.getByTestId('xd-match-tier-B').click();
  await expect(page.getByTestId('xd-side-label-L')).toContainText('909-');
  await expect(page.getByTestId('xd-side-label-L')).toContainText('B 中段');
  await expect(page.getByTestId('xd-side-label-R')).toContainText('B 中段');
  await expect(page.getByTestId('xd-focus-a-not-1')).toHaveAttribute('aria-pressed', 'true');

  const overflowX = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth);
  expect(overflowX).toBe(false);

  await page.getByTestId('xd-start').scrollIntoViewIfNeeded();
  await page.getByTestId('xd-start').click();
  await expect(page.getByTestId('cross-duel')).toHaveAttribute('data-phase', 'play', { timeout: 6000 });

  expect(errors).toEqual([]);
});
