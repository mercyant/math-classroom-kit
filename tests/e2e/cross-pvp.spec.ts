// 十字交乘紅藍對決（取代拔河）：老師在十字交乘對戰頁勾「紅藍對決」開戰；4 位同學選角色、選一招（L1＝普攻、L2＝護盾、L3＝大招）拿那一級的題目，
// 在十字圖作答，答對就出招；隊長下號令；老師提早發動突發事件（全員只做 L1、每人 2 題）；大螢幕有兩座城堡與三種角色排行榜。
// 截圖：PVP_SHOTS（預設 artifacts/screenshots/raid-pvp）。
import { test, expect, type Page, type Browser, type BrowserContext } from '@playwright/test';
import { openAllCourses } from './helpers';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { crossJudge, factoredTex, gcd, type CrossFill } from '../../shared/cross';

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

async function teacherLogin(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await openAllCourses(page);
  const cl = (await (await page.request.get('/api/dashboard')).json()).classes.find((c: { code: string }) => c.code === 'DEMO801');
  await page.request.patch(`/api/classes/${cl.id}`, { headers: { Origin: baseURL }, data: { requireCode: false } });
}
/** 老師翻到這一課的十字交乘對戰頁：右邊出現開戰面板。 */
async function openCrossPage(page: Page) {
  const id = page.url().split('/session/')[1];
  const slides = (await (await page.request.get(`/api/sessions/${id}`)).json()).lesson.slides;
  await page.locator('.slide-dots button').nth(slides.findIndex((x: { crossPage?: unknown }) => x.crossPage)).click();
  await expect(page.getByTestId('xl-panel')).toBeVisible();
}
async function startSession(page: Page, context: BrowserContext) {
  // 十字交乘對戰只在八上 3-2 的十字交乘對戰頁（老師 2026-11-27：右方工具列不再有十字交乘對戰）
  await page.getByTestId('lesson-card').filter({ hasText: '3-2 利用十字交乘法因式分解（1）' }).getByRole('button', { name: '開始上課' }).click();
  await page.locator('#start-form select').selectOption('demo-class');
  await page.locator('#start-form').getByRole('button', { name: '開始上課' }).click();
  await expect(page.getByTestId('session-slide')).toBeVisible();
  const id = page.url().split('/session/')[1];
  cleanup.push({ context, id });
  return id;
}
/** 學生 iPad：記下收到的每一個 /api 回應與 WebSocket 訊息（檢查答案有沒有外洩）。 */
async function student(browser: Browser, seat: number) {
  const s = await surface(browser, 820, 1180, true);
  const seen: { at: number; text: string; url: string }[] = [];
  s.page.on('websocket', (ws) => ws.on('framereceived', (f) => seen.push({ at: Date.now(), text: String(f.payload), url: 'ws' })));
  s.page.on('response', async (r) => {
    if (!r.url().includes('/api/')) return;
    try {
      seen.push({ at: Date.now(), text: await r.text(), url: r.url() });
    } catch {}
  });
  await s.page.goto('/#/student');
  await s.page.getByLabel('座號').fill(String(seat));
  await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expect(s.page.getByTestId('session-slide')).toBeVisible();
  return { ...s, seat, seen };
}

type Card = { id: string; kind: 'lead' | 'const'; value: number };
/** 從畫面上的原式與卡片算答案：提出公因數（讓 x² 係數為正、三係數互質），列舉卡片擺法用 crossJudge 檢查。 */
async function solve(page: Page) {
  const poly = page.getByTestId('xl-poly');
  const [a, b, c] = await Promise.all(['a', 'b', 'c'].map(async (k) => Number(await poly.getAttribute(`data-${k}`))));
  const k = Math.sign(a) * gcd(gcd(a, b), c);
  const inner = { a: a / k, b: b / k, c: c / k };
  const leadLocked = inner.a === 1;
  // 先提公因式：選好公因數之前不產生卡片（也沒有 data-value），先選讓首項為正的 k
  if ((await page.getByTestId('xl-k').count()) && !(await page.locator('.xl-card-btn').count())) {
    await page.getByTestId(`xl-k-${k}`).tap();
    await expect(page.locator('.xl-card-btn').first()).toBeVisible();
  }
  const cards: Card[] = await page.locator('.xl-card-btn').evaluateAll((els) => els.map((e) => ({ id: (e as HTMLElement).dataset.card!, kind: (e as HTMLElement).dataset.kind as Card['kind'], value: Number((e as HTMLElement).dataset.value) })));
  const pairs = (l: Card[]) => l.flatMap((x) => l.filter((y) => y !== x).map((y) => [x, y] as const));
  const leads = leadLocked ? [[null, null] as const] : pairs(cards.filter((x) => x.kind === 'lead'));
  let right: Record<string, Card> | null = null,
    wrong: Record<string, Card> | null = null;
  for (const [p, r] of leads)
    for (const [q, s] of pairs(cards.filter((x) => x.kind === 'const'))) {
      const f: CrossFill = { lead0: p?.value, lead1: r?.value, const0: q.value, const1: s.value };
      const ok = crossJudge({ inner, leadLocked }, f).ok;
      const fill = { ...(p ? { lead0: p, lead1: r! } : {}), const0: q, const1: s };
      if (ok && !right) right = fill;
      if (!ok && !wrong) wrong = fill;
    }
  expect(right, `solvable ${a},${b},${c}`).not.toBeNull();
  const r = right!;
  const pp = r.lead0?.value ?? 1,
    rr = r.lead1?.value ?? 1;
  // 送出前不能出現的字：兩種順序的因式分解
  const forms = [factoredTex(k, pp, r.const0.value, rr, r.const1.value), factoredTex(k, rr, r.const1.value, pp, r.const0.value)];
  return { poly: { a, b, c }, k, right: r, wrong: wrong!, forms };
}
async function place(page: Page, fill: Record<string, Card>, k?: number) {
  if (k !== undefined && (await page.getByTestId('xl-k').count())) await page.getByTestId(`xl-k-${k}`).tap();
  for (const [slot, card] of Object.entries(fill)) {
    await page.getByTestId(`xl-card-${card.id}`).tap();
    await expect(page.getByTestId(`xl-card-${card.id}`)).toHaveAttribute('aria-pressed', 'true');
    await page.getByTestId(`xl-slot-${slot}`).tap();
    await expect(page.getByTestId(`xl-slot-${slot}`)).toHaveClass(/filled/);
  }
}

/** 選一招 → 十字圖作答（right：答對或答錯）→ 等判定。 */
async function move(page: Page, kind: string, right = true) {
  await page.getByTestId(`pvp-move-${kind}`).tap();
  await expect(page.getByTestId('xl-card')).toHaveAttribute('data-mode', 'item');
  await expect(page.getByTestId('xl-poly')).toBeVisible();
  const sol = await solve(page);
  await place(page, right ? sol.right : sol.wrong, sol.k);
  await page.getByTestId('xl-submit').tap();
  await expect(page.getByTestId('xl-flash')).toHaveAttribute('data-ok', String(right), { timeout: 8000 });
}

test('cross pvp: red-blue battle replaces the tug-of-war — roles, L1/L2/L3 moves, captain order, a surge event, three role leaderboards', async ({ browser }) => {
  test.setTimeout(240_000);
  await mkdir(shots, { recursive: true });
  const teacher = await surface(browser, 1440, 900);
  const tp = teacher.page;
  await teacherLogin(tp);
  const id = await startSession(tp, teacher.context);
  const kids = [];
  for (const seat of [35, 36, 37, 38]) kids.push(await student(browser, seat));
  await openCrossPage(tp);
  await tp.getByTestId('xl-team').check();
  await tp.getByTestId('xl-seconds').selectOption('300');
  await tp.getByTestId('xl-start').click();
  await expect(tp.getByTestId('pvp-board')).toBeVisible();
  const v0 = await (await tp.request.get(`/api/sessions/${id}`)).json();
  expect(v0.session.cross.pvp).toBeTruthy();
  const teams = v0.session.cross.teams as Record<string, string>;
  // 選角色（沒選之前沒有招可以選）
  const roles = ['guard', 'archer', 'caster', 'archer'];
  for (const [i, k] of kids.entries()) {
    await expect(k.page.getByTestId('pvp-role-guard')).toBeVisible();
    await k.page.getByTestId(`pvp-role-${roles[i]}`).tap();
    await expect(k.page.getByTestId('pvp-move-attack')).toBeVisible();
  }
  await expect(kids[0].page.getByTestId('xl-team')).toContainText(teams['35'] === 'red' ? '烈焰軍團' : '寒霜軍團');
  // L1＝普攻、L2＝護盾、L3＝大招：選的招決定題目等級
  await kids[0].page.getByTestId('pvp-move-shield').tap();
  await expect(kids[0].page.getByTestId('xl-item-focus')).toHaveAttribute('data-level', '2');
  const s0 = await solve(kids[0].page);
  await place(kids[0].page, s0.right, s0.k);
  await kids[0].page.getByTestId('xl-submit').tap();
  await expect(kids[0].page.getByTestId('xl-flash')).toHaveAttribute('data-ok', 'true', { timeout: 8000 });
  // 判定之後直接選下一招
  await expect(kids[0].page.getByTestId('pvp-move-attack')).toBeVisible();
  await move(kids[1].page, 'attack');
  await move(kids[2].page, 'ultimate');
  await move(kids[3].page, 'attack', false);
  await expect(kids[3].page.getByTestId('xl-cool')).toBeVisible();
  await expect(tp.getByTestId('pvp-log')).toContainText('普攻');
  await expect(tp.getByTestId('pvp-rank-guard')).toContainText('35');
  // 隊長號令：隊友的按鈕發光
  const v1 = await (await tp.request.get(`/api/sessions/${id}`)).json();
  const capSeat = v1.cross.pvp.captain.red as number;
  const cap = kids.find((k) => k.seat === capSeat)!;
  const mate = kids.find((k) => k.seat !== capSeat && teams[String(k.seat)] === 'red')!;
  await expect(cap.page.getByTestId('pvp-captain')).toBeVisible();
  await cap.page.getByTestId('pvp-order-shield').tap();
  await expect(mate.page.getByTestId('pvp-move-shield')).toHaveClass(/ordered/, { timeout: 8000 });
  await mate.page.screenshot({ path: resolve(shots, 'cross-student.png') });
  await tp.screenshot({ path: resolve(shots, 'cross-board.png') });
  // 突發事件：老師提早發動 → 10 秒預告 → 全員只做 L1、每人 2 題 → 做完立刻結算
  await tp.getByTestId('pvp-surge-btn').click();
  await expect(tp.getByTestId('pvp-surge-soon')).toBeVisible();
  await expect(tp.getByTestId('pvp-surge')).toBeVisible({ timeout: 15_000 });
  await expect(kids[1].page.getByTestId('pvp-surge-banner')).toBeVisible();
  await expect(kids[1].page.getByTestId('pvp-move-shield')).toBeDisabled();
  for (const [i, k] of kids.entries()) {
    await expect(k.page.getByTestId('pvp-move-attack')).toBeEnabled({ timeout: 8000 });
    await move(k.page, 'attack');
    if (i === 0) await tp.screenshot({ path: resolve(shots, 'cross-board-surge.png') });
    await expect(k.page.getByTestId('pvp-move-attack')).toBeEnabled({ timeout: 8000 });
    await move(k.page, 'attack');
    if (i === 0) {
      // 先做完 2 題：已計分，看得到兩隊完成人數；還能做加分題
      await expect(k.page.getByTestId('pvp-surge-done')).toContainText('2 題已計分');
      await expect(k.page.getByTestId('pvp-surge-progress')).toBeVisible();
      await expect(k.page.getByTestId('pvp-move-attack')).toBeEnabled({ timeout: 8000 });
      await k.page.screenshot({ path: resolve(shots, 'cross-student-surge-bonus.png') });
    }
  }
  await expect(tp.getByTestId('pvp-surge-result')).toBeVisible({ timeout: 8000 });
  await expect(tp.locator('[data-testid="pvp-ranks"] .pvp-stars').first()).toBeVisible();
  // 結束：大螢幕結算（三個排行榜）、學生看到自己的結果
  await tp.getByTestId('xl-end').click();
  await expect(tp.getByTestId('pvp-result')).toBeVisible();
  await expect(tp.locator('[data-testid="pvp-result"] .pvp-rank')).toHaveCount(3);
  await tp.screenshot({ path: resolve(shots, 'cross-result.png') });
  await expect(kids[0].page.getByTestId('xl-over')).toBeVisible();
  await expect(tp.getByTestId('xl-reset')).toBeVisible();
});
