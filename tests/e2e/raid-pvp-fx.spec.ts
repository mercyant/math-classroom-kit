// 紅藍魔王對決的攻擊動畫（src/raid-pvp-fx.ts）：同學答對普攻 → 大螢幕動畫層出現 .pvp-fx-atk；答對護盾 → 出現 .pvp-fx-shield。
// 動畫只有零點幾秒，所以在老師的頁面裝 MutationObserver 記下動畫層加過哪些效果，再檢查紀錄。
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openAllCourses } from './helpers';
import { readFile } from 'node:fs/promises';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const contexts: BrowserContext[] = [];
const cleanup: { context: BrowserContext; id: string }[] = [];

async function surface(browser: Browser, width: number, height: number, touch = false) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch });
  contexts.push(context);
  return { context, page: await context.newPage() };
}
test.afterEach(async () => {
  for (const r of cleanup.splice(0)) await r.context.request.delete(`/api/sessions/${r.id}`, { headers: { Origin: baseURL }, data: {} });
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

type Item = { id: string; options: string[]; answer: number };
async function bankAnswers() {
  const bank = JSON.parse(await readFile('content/raids/g8-2-2d.json', 'utf8')) as { pools: Record<string, Item[]> };
  return new Map(Object.values(bank.pools).flat().map((x) => [x.id, x.options[x.answer]]));
}
async function rightChoice(page: Page, sessionId: string, answers: Map<string, string>) {
  const v = await (await page.request.get(`/api/sessions/${sessionId}`)).json();
  const q = v.pvp.mine.question as { id: string; options: string[] };
  const k = q.options.indexOf(answers.get(q.id)!);
  expect(k).toBeGreaterThanOrEqual(0);
  return k;
}
async function move(page: Page, sessionId: string, answers: Map<string, string>, kind: string) {
  await page.getByTestId(`pvp-move-${kind}`).click();
  await expect(page.getByTestId('pvp-option-0')).toBeVisible();
  await page.getByTestId(`pvp-option-${await rightChoice(page, sessionId, answers)}`).click();
  await expect(page.getByTestId('pvp-flash')).toContainText('答對');
}
/** 老師頁面上，動畫層加過的效果 class（含已經播完移除的）。 */
const fxSeen = (tp: Page) => tp.evaluate(() => ((window as unknown as { __pvpFx?: string[] }).__pvpFx || []).join(' '));

test('raid pvp fx: correct attack and shield answers animate on the big screen', async ({ browser }) => {
  test.setTimeout(120_000);
  const answers = await bankAnswers();
  const teacher = await surface(browser, 1440, 900);
  const tp = teacher.page;
  await tp.goto('/');
  await tp.getByLabel('帳號').fill('teacher');
  await tp.getByLabel('密碼').fill('11235813');
  await tp.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await openAllCourses(tp);
  const cl = (await (await tp.request.get('/api/dashboard')).json()).classes.find((c: { code: string }) => c.code === 'DEMO801');
  await tp.request.patch(`/api/classes/${cl.id}`, { headers: { Origin: baseURL }, data: { requireCode: false } });
  await tp.getByTestId('lesson-card').filter({ hasText: '乘法公式與根式' }).getByRole('button', { name: '開始上課' }).click();
  await tp.locator('#start-form select').selectOption('demo-class');
  await tp.locator('#start-form').getByRole('button', { name: '開始上課' }).click();
  await expect(tp.getByTestId('session-slide')).toBeVisible();
  const sessionId = tp.url().split('/session/')[1];
  cleanup.push({ context: teacher.context, id: sessionId });

  const students: Page[] = [];
  for (const seat of [25, 26]) {
    const s = await surface(browser, 1080, 810, true);
    await s.page.goto('/#/student');
    await s.page.getByLabel('座號').fill(String(seat));
    await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
    await expect(s.page.getByTestId('session-slide')).toBeVisible();
    students.push(s.page);
  }

  await tp.locator('.slide-dots button').last().click();
  await tp.getByTestId('raid-mode-pvp').click();
  await tp.locator('#pvp-seconds').selectOption('300');
  await tp.getByTestId('pvp-start').click();
  await expect(tp.getByTestId('pvp-board')).toBeVisible();
  await expect(tp.getByTestId('pvp-fx-layer')).toBeAttached();
  // 記下動畫層加過的每個效果
  await tp.evaluate(() => {
    const w = window as unknown as { __pvpFx: string[] };
    w.__pvpFx = [];
    new MutationObserver((list) => {
      for (const m of list) for (const n of Array.from(m.addedNodes)) if (n instanceof HTMLElement && n.classList.contains('pvp-fx') && n.parentElement?.dataset.testid === 'pvp-fx-layer') w.__pvpFx.push(n.className);
    }).observe(document.body, { childList: true, subtree: true });
  });

  for (const [i, s] of students.entries()) {
    await s.getByTestId(`pvp-role-${i ? 'archer' : 'guard'}`).click();
  }
  await expect(students[0].getByTestId('pvp-move-shield')).toBeVisible({ timeout: 8000 });
  await expect(students[1].getByTestId('pvp-move-attack')).toBeVisible({ timeout: 8000 });

  // 護盾：自己的護盾罩亮起
  await move(students[0], sessionId, answers, 'shield');
  await expect.poll(() => fxSeen(tp), { timeout: 8000 }).toContain('pvp-fx-shield');
  // 普攻：火焰彈／冰晶飛向敵方城堡（被擋下也算普攻動畫）
  await move(students[1], sessionId, answers, 'attack');
  // 截圖：普攻飛行中的大螢幕
  await tp.waitForTimeout(250);
  await tp.screenshot({ path: test.info().outputPath('board-fx-attack.png') });
  await expect.poll(() => fxSeen(tp), { timeout: 8000 }).toContain('pvp-fx-atk');
  // 動畫層蓋在大螢幕上但不擋點擊
  await expect(tp.getByTestId('pvp-fx-layer')).toHaveCSS('pointer-events', 'none');
});
