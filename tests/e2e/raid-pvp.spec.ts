// 紅藍魔王對決：老師在 2-2(4) 的魔王戰頁切到「紅藍對決」開戰，4 位同學（各自的瀏覽器）分兩隊選角色、選招作答，
// 隊長下號令（隊友的按鈕發光）、署名顯示在大螢幕；老師提早發動突發事件（全員只做記憶題、每人 2 題、做完立刻結算補血）；
// 大螢幕與結算各有三種角色排行榜（守護、突擊、術者）。
// 截圖：PVP_SHOTS（預設 artifacts/screenshots/raid-pvp）。
import { test, expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openAllCourses } from './helpers';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const shots = resolve(process.env.PVP_SHOTS || 'artifacts/screenshots/raid-pvp');
const contexts: BrowserContext[] = [];
const cleanup: { context: BrowserContext; id: string }[] = [];

async function surface(browser: Browser, width: number, height: number, touch = false) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, deviceScaleFactor: 2 });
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
async function view(page: Page, sessionId: string) {
  return (await page.request.get(`/api/sessions/${sessionId}`)).json();
}
/** 依學生畫面上的題目找出正確／錯誤選項的位置。 */
async function pick(page: Page, sessionId: string, answers: Map<string, string>, right: boolean) {
  const v = await view(page, sessionId);
  const q = v.pvp.mine.question as { id: string; options: string[] };
  const k = q.options.indexOf(answers.get(q.id)!);
  expect(k).toBeGreaterThanOrEqual(0);
  return right ? k : (k + 1) % q.options.length;
}
async function move(page: Page, sessionId: string, answers: Map<string, string>, kind: string, right = true) {
  await page.getByTestId(`pvp-move-${kind}`).click();
  await expect(page.getByTestId('pvp-option-0')).toBeVisible();
  await page.getByTestId(`pvp-option-${await pick(page, sessionId, answers, right)}`).click();
  await expect(page.getByTestId('pvp-flash')).toContainText(right ? '答對' : '答錯');
}

test('raid pvp: two teams answer together, captain orders and signs, a surge event heals both castles, three role leaderboards', async ({ browser }) => {
  test.setTimeout(240_000);
  await mkdir(shots, { recursive: true });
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

  // 4 位同學：兩台 iPad、兩支手機
  const students: Page[] = [];
  for (const [seat, w, h] of [
    [21, 1080, 810],
    [22, 1080, 810],
    [23, 390, 844],
    [24, 390, 844],
  ] as const) {
    const s = await surface(browser, w, h, true);
    await s.page.goto('/#/student');
    await s.page.getByLabel('座號').fill(String(seat));
    await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
    await expect(s.page.getByTestId('session-slide')).toBeVisible();
    students.push(s.page);
  }

  // 魔王戰頁：切到「紅藍對決」→ 5 分鐘開戰
  await tp.locator('.slide-dots button').last().click();
  await expect(tp.getByTestId('raid-mode-pvp')).toBeVisible();
  await tp.getByTestId('raid-mode-pvp').click();
  await expect(tp.getByTestId('pvp-start')).toBeVisible();
  await tp.locator('#pvp-seconds').selectOption('300');
  await tp.getByTestId('pvp-start').click();
  await expect(tp.getByTestId('pvp-board')).toBeVisible();
  const v0 = await view(tp, sessionId);
  const teams = v0.pvp.run.teams as Record<string, 'red' | 'blue'>;
  expect(Object.keys(teams).sort()).toEqual(['21', '22', '23', '24']);
  expect(v0.pvp.size).toEqual({ red: 2, blue: 2 });
  const bySeat = new Map(students.map((p, i) => [21 + i, p]));
  const red = [...bySeat].filter(([seat]) => teams[String(seat)] === 'red').map(([, p]) => p);
  const blue = [...bySeat].filter(([seat]) => teams[String(seat)] === 'blue').map(([, p]) => p);

  // 選角色（倒數中就可以選）：兩隊的角色名字不同
  const roles = ['guard', 'archer', 'caster', 'archer'];
  for (const [i, s] of students.entries()) {
    const tab = s.locator('.phone-tabs [data-tab="answer"]');
    if (await tab.isVisible()) await tab.click();
    await expect(s.getByTestId('pvp-card')).toBeVisible();
    await s.getByTestId(`pvp-role-${roles[i]}`).click();
  }
  await expect(red[0].getByTestId('pvp-card')).toContainText('烈焰軍團');
  await expect(blue[0].getByTestId('pvp-card')).toContainText('寒霜軍團');
  await expect(students[0].getByTestId('pvp-move-attack')).toBeVisible({ timeout: 8000 });

  // 兩隊一起作答：紅隊存護盾、藍隊普攻（被護盾擋）、兩隊都蓄大招
  await move(red[0], sessionId, answers, 'shield');
  await move(blue[0], sessionId, answers, 'attack');
  await move(red[1], sessionId, answers, 'ultimate');
  await move(blue[1], sessionId, answers, 'ultimate');
  await move(blue[1], sessionId, answers, 'attack', false);
  await expect(blue[1].getByTestId('pvp-lock')).toBeVisible();
  await expect(tp.getByTestId('pvp-log')).toContainText('護盾');
  await expect(tp.getByTestId('pvp-rank-guard')).toContainText('號');
  await expect(tp.getByTestId('pvp-rank-caster')).toContainText('號');

  // 隊長：紅隊隊長下號令「集火攻擊」→ 紅隊隊友的普攻鈕發光；署名顯示在大螢幕
  const cap = (await view(tp, sessionId)).pvp.captain.red as number;
  const capPage = bySeat.get(cap)!;
  const mate = red.find((p) => p !== capPage)!;
  await expect(capPage.getByTestId('pvp-captain')).toBeVisible();
  await capPage.getByTestId('pvp-sign-input').fill('<b>小火龍隊長大大</b>');
  await capPage.getByTestId('pvp-sign-save').click();
  await expect(tp.getByTestId('pvp-sign-red')).toContainText('「b小火龍隊長大大」');
  await capPage.getByTestId('pvp-order-attack').click();
  await expect(mate.getByTestId('pvp-move-attack')).toHaveClass(/ordered/);
  await expect(mate.getByTestId('pvp-move-attack')).toContainText('隊長號令');
  await expect(tp.getByTestId('pvp-log')).toContainText('集火攻擊');
  await mate.screenshot({ path: resolve(shots, 'student-normal.png') });
  await capPage.screenshot({ path: resolve(shots, 'student-captain.png') });
  await move(mate, sessionId, answers, 'attack');
  await tp.screenshot({ path: resolve(shots, 'board.png') });

  // 突發事件：老師提早發動 → 10 秒預告 → 全員只做記憶題、每人 2 題
  const dbg = async (label: string) => process.env.PVP_DEBUG && console.log(label, Date.now(), JSON.stringify(((await view(tp, sessionId)).pvp.state.surge)));
  await dbg('before-click');
  await tp.getByTestId('pvp-surge-btn').click();
  await dbg('after-click');
  await expect(tp.getByTestId('pvp-surge-soon')).toBeVisible();
  await expect(students[0].locator('#pvp-mini')).toContainText('突發事件');
  await expect(tp.getByTestId('pvp-surge')).toBeVisible({ timeout: 15_000 });
  await expect(red[0].getByTestId('pvp-surge-banner')).toBeVisible();
  await expect(red[0].getByTestId('pvp-move-shield')).toBeDisabled();
  await red[0].screenshot({ path: resolve(shots, 'student-alert-surge.png') });
  await expect(blue[1].getByTestId('pvp-move-attack')).toBeVisible({ timeout: 8000 });
  await dbg('surge-visible');
  for (const [i, s] of students.entries()) {
    await move(s, sessionId, answers, 'attack', true);
    await dbg(`answered-${i}`);
    if (i === 0) await tp.screenshot({ path: resolve(shots, 'board-surge.png') });
    await move(s, sessionId, answers, 'attack', i !== 3);
    if (i === 0) {
      // 先做完 2 題：已計分，可以繼續做加分題賺星星；看得到兩隊即時完成人數與答對率
      await expect(s.getByTestId('pvp-surge-done')).toContainText('2 題已計分');
      await expect(s.getByTestId('pvp-surge-progress')).toContainText('完成 1／2 人');
      await expect(s.getByTestId('pvp-move-attack')).toBeEnabled();
      await s.screenshot({ path: resolve(shots, 'student-surge-bonus.png') });
      await move(s, sessionId, answers, 'attack', true);
      await expect(s.getByTestId('pvp-surge-done')).toContainText('已賺 ✨×1');
    }
  }
  await expect(students[0].getByTestId('pvp-move-attack')).toBeVisible();
  // 全員做完：立刻結算，大螢幕顯示兩隊答對率與補血
  await expect(tp.getByTestId('pvp-surge-result')).toBeVisible({ timeout: 8000 });
  await tp.screenshot({ path: resolve(shots, 'board-surge-result.png') });
  const after = await view(tp, sessionId);
  if (process.env.PVP_DEBUG) console.log(JSON.stringify({ surge: after.pvp.state.surge, t: after.pvp.state.t, log: after.pvp.state.log.map((e: { t: number; k: string; seat?: number }) => [e.t, e.k, e.seat]) }));
  expect(after.pvp.state.surge.done.length).toBe(1);
  expect(after.pvp.state.surge.cur).toBeNull();
  // 2 題全對的同學在排行榜名字旁有星星
  await expect(tp.locator('[data-testid="pvp-ranks"] .pvp-stars').first()).toBeVisible();
  await tp.getByTestId('pvp-ranks').screenshot({ path: resolve(shots, 'leaderboards.png') });

  // 學生只看得到自己的成績；看不到答案
  const sv = await view(students[2], sessionId);
  expect(Object.keys(sv.pvp.state.stats)).toEqual(['23']);
  expect(JSON.stringify(sv.pvp).includes('"answer"')).toBe(false);

  // 結束：大螢幕結算畫面有三個排行榜並排；學生看到自己的結果
  await tp.getByTestId('pvp-end').click();
  await expect(tp.getByTestId('pvp-result')).toBeVisible();
  await expect(tp.locator('[data-testid="pvp-result"] .pvp-rank')).toHaveCount(3);
  await expect(tp.getByTestId('pvp-result')).toContainText('守護榜');
  await expect(tp.getByTestId('pvp-result')).toContainText('突擊榜');
  await expect(tp.getByTestId('pvp-result')).toContainText('術者榜');
  await tp.screenshot({ path: resolve(shots, 'result.png') });
  // 老師 12/11 試玩：「全部成績」按開後會被每 0.25 秒的重畫收起來 → 展開後等幾秒仍然打開、看得到每一位
  const all = tp.locator('[data-testid="pvp-result"] details.pvp-table-wrap');
  await all.locator('summary').click();
  await tp.waitForTimeout(3000);
  await expect(all).toHaveJSProperty('open', true);
  await expect(all.locator('tbody tr').last()).toBeVisible();
  await all.locator('tbody tr').last().scrollIntoViewIfNeeded();
  await expect(all.locator('tbody tr').last()).toBeInViewport();
  // 排行榜：座號完整（不被截斷），座號欄和右邊的數字不重疊
  const rows = await tp.locator('[data-testid="pvp-result"] .pvp-rank li:not(.pvp-empty)').evaluateAll((els) =>
    els.map((li) => {
      const who = li.querySelector('.pvp-who')!.getBoundingClientRect(),
        val = li.querySelector('.pvp-val')!.getBoundingClientRect(),
        seat = li.querySelector('.pvp-who b') as HTMLElement;
      return { text: li.textContent, overlap: who.right > val.left + 0.5, cut: seat.scrollWidth > seat.clientWidth + 0.5 || seat.getBoundingClientRect().right > who.right + 0.5 };
    }),
  );
  expect(rows.length).toBeGreaterThan(0);
  for (const r of rows) expect(r, r.text || '').toMatchObject({ overlap: false, cut: false });
  await tp.screenshot({ path: resolve(shots, 'result-all-open.png') });
  await expect(students[0].getByTestId('pvp-my-result')).toBeVisible();
  await students[0].screenshot({ path: resolve(shots, 'student-result.png') });
  await expect(tp.getByTestId('pvp-again')).toBeVisible();
});

test('raid pvp: the games area card starts a red-blue battle', async ({ browser }) => {
  const teacher = await surface(browser, 1280, 800);
  const tp = teacher.page;
  await tp.goto('/');
  await tp.getByLabel('帳號').fill('teacher');
  await tp.getByLabel('密碼').fill('11235813');
  await tp.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await openAllCourses(tp);
  await tp.goto('/#/games');
  await tp.getByTestId('game-category-raid').click();
  const card = tp.getByTestId('game-raid-g8-2-2');
  await card.locator('[data-raid-class]').selectOption('demo-class');
  await card.getByTestId('game-raid-mode').selectOption('pvp');
  await card.locator('[data-raid-seconds]').selectOption('480');
  await card.getByTestId('game-raid-start').click();
  const ok = tp.getByTestId('game-raid-confirm');
  await expect(tp.getByTestId('raid-lobby-board').or(ok)).toBeVisible({ timeout: 15_000 });
  if (await ok.isVisible()) await ok.click();
  // 等待大廳（老師 12/11）：大螢幕有 QR、紅藍預定分隊；按「開始」才開戰
  await expect(tp.getByTestId('raid-lobby-board')).toBeVisible({ timeout: 15_000 });
  await expect(tp.getByTestId('lobby-team-red')).toBeVisible();
  await expect(tp.getByTestId('lobby-team-blue')).toBeVisible();
  await expect(tp.getByTestId('raid-lobby-panel')).toBeVisible();
  // 學生陸續加入：大螢幕名單、分隊即時更新；手機直接看到等待卡
  const waiting: Page[] = [];
  for (const [seat, w, h] of [[27, 390, 844], [28, 1080, 810], [29, 1080, 810], [30, 390, 844]] as const) {
    const s = await surface(browser, w, h, true);
    await s.page.goto('/#/student');
    await s.page.getByLabel('座號').fill(String(seat));
    await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
    await expect(s.page.getByTestId('raid-lobby-wait')).toBeVisible();
    waiting.push(s.page);
  }
  await expect(tp.getByTestId('lobby-count')).toHaveText('4', { timeout: 15_000 });
  await expect(tp.getByTestId('lobby-team-red').locator('.lobby-seat')).toHaveCount(2);
  await expect(tp.getByTestId('lobby-team-blue').locator('.lobby-seat')).toHaveCount(2);
  await mkdir(shots, { recursive: true });
  await waiting[0].screenshot({ path: resolve(shots, 'student-lobby-wait.png') });
  await tp.screenshot({ path: resolve(shots, 'lobby-pvp.png') });
  await tp.getByTestId('lobby-go').click();
  await expect(tp.getByTestId('pvp-board')).toBeVisible({ timeout: 15_000 });
  // 開戰：手機也直接到作答區選角色
  await expect(waiting[0].getByTestId('pvp-card')).toBeVisible({ timeout: 15_000 });
  const sessionId = tp.url().split('/session/')[1];
  cleanup.push({ context: teacher.context, id: sessionId });
  const v = await view(tp, sessionId);
  expect(v.pvp.run.seconds).toBe(480);
  await expect(tp.getByTestId('pvp-panel')).toBeVisible();
});
