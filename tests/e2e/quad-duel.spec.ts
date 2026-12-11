// 解一元二次方程式・雙人大屏對戰（#/games/quad-duel）：選方法 → 拖拉計算過程 → 拖答案卡。
// - 遊戲區 → 類別 → 卡片 → 開始 → 倒數 → 對戰；兩邊同一個題型、同一組最佳做法。
// - 每一種方法（提公因式、乘法公式、十字交乘、配方法、公式解、開平方）各做完一題：一邊用拖曳、一邊用點選（點磚再點格子）。
// - 兩邊同時拖曳（不同 pointerId 交錯）各放各的；選錯方法凍結、步驟填錯標紅凍結、答案卡拖錯停用；★ 只給最佳做法；題數一樣比 ★。
// - 三種螢幕尺寸不溢出；整段沒有 console error。
// 測試參數（?test=1）：格子帶 data-ans（正解的磚 key），一邊帶 data-best／data-valid，十字交乘的作答區帶 data-cross-ans。
import { test, expect, type Page } from '@playwright/test';
import { expectTeacherHome } from './helpers';

type Side = 'L' | 'R';
type Mode = 'drag' | 'tap';
const METHODS = ['gcf', 'special', 'cross', 'complete', 'qf', 'root'] as const;
type Method = (typeof METHODS)[number];

async function login(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expectTeacherHome(page);
}
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
  page.on('pageerror', (e) => errors.push(String(e)));
  return errors;
}
const duel = (page: Page) => page.getByTestId('quad-duel');
const TYPES = ['gcf', 'special', 'cross', 'complete', 'qf'] as const;
const sideEl = (page: Page, s: Side) => page.getByTestId(`qd-side-${s}`);
async function openAndStart(page: Page, query: string) {
  await page.goto(`/#/games/quad-duel?${query}&test=1`);
  await expect(duel(page)).toHaveAttribute('data-phase', 'setup');
  await page.getByTestId('qd-start').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'countdown');
  await expect(duel(page)).toHaveAttribute('data-phase', 'play', { timeout: 6000 });
}
async function info(page: Page, s: Side) {
  return sideEl(page, s).evaluate((el) => {
    const d = (el as HTMLElement).dataset;
    return { stage: d.stage!, step: d.step!, method: d.method!, best: d.best!.split(','), valid: d.valid!.split(','), shape: d.shape!, type: d.type!, index: Number(d.index) };
  });
}
async function center(page: Page, sel: string) {
  const b = (await page.locator(sel).first().boundingBox())!;
  return { x: b.x + b.width / 2, y: b.y + b.height / 2 };
}
const tileSel = (s: Side, key: string) => `[data-testid="qd-side-${s}"] .qd-tray .qd-tile[data-tile="${key}"]`;
const slotSel = (s: Side, slot: string) => `[data-testid="qd-slot-${s}-${slot}"]`;

/** 用滑鼠拖一塊磚到格子（真的指標事件，中途經過多個點） */
async function drag(page: Page, s: Side, key: string, slot: string) {
  const a = await center(page, tileSel(s, key));
  const b = await center(page, slotSel(s, slot));
  await page.mouse.move(a.x, a.y);
  await page.mouse.down();
  await page.mouse.move(a.x + 12, a.y + 12, { steps: 3 });
  await page.mouse.move(b.x, b.y, { steps: 8 });
  await page.mouse.up();
}
/** 點磚再點格子 */
async function tapPlace(page: Page, s: Side, key: string, slot: string) {
  await page.locator(tileSel(s, key)).click();
  await expect(page.locator(tileSel(s, key))).toHaveClass(/selected/);
  await page.locator(slotSel(s, slot)).click();
}
/** 目前這一步：每一格的正解 */
async function stepSlots(page: Page, s: Side) {
  return page.locator(`[data-testid="qd-step-${s}"] [data-slot]`).evaluateAll((els) => els.map((e) => ({ slot: (e as HTMLElement).dataset.slot!, ans: (e as HTMLElement).dataset.ans! })));
}
/** 把目前這一步填對 */
async function fillStep(page: Page, s: Side, mode: Mode) {
  const slots = await stepSlots(page, s);
  for (const { slot, ans } of slots) {
    if (mode === 'drag') await drag(page, s, ans, slot);
    else await tapPlace(page, s, ans, slot);
  }
}
/** 一直填到這一題答對（含最後的答案卡） */
async function solveWork(page: Page, s: Side, mode: Mode) {
  for (let guard = 0; guard < 10; guard++) {
    const i = await info(page, s);
    if (i.stage === 'done') return;
    expect(i.stage).toBe('work');
    await fillStep(page, s, mode);
    await expect.poll(async () => { const j = await info(page, s); return j.stage === 'done' || j.step !== i.step; }).toBe(true);
  }
  throw new Error('too many steps');
}
/** 十字交乘：把正解的常數卡（首項不是 1 時連 x 係數卡）放進十字圖 */
async function solveCross(page: Page, s: Side, mode: Mode, wait = true) {
  const host = page.getByTestId(`qd-cross-${s}`);
  const ans = Object.fromEntries(((await host.getAttribute('data-cross-ans')) || '').split(',').map((x) => x.split(':')).map(([k, v]) => [k, Number(v)]));
  for (const slot of ['lead0', 'lead1', 'const0', 'const1']) {
    const slotLoc = page.getByTestId(`qc${s}-slot-${slot}`);
    const kind = slot.startsWith('lead') ? 'lead' : 'const';
    // 首項 1：x 係數格固定是 x，沒有 x 係數卡
    if (kind === 'lead' && !(await host.locator('.cx-card[data-kind="lead"]').count())) continue;
    const card = host.locator(`.cx-tray .cx-card[data-kind="${kind}"][data-value="${ans[slot]}"]`).first();
    if (mode === 'tap') {
      await card.click();
      await slotLoc.click();
    } else {
      const a = (await card.boundingBox())!;
      const b = (await slotLoc.boundingBox())!;
      await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
      await page.mouse.down();
      await page.mouse.move(a.x + a.width / 2 + 12, a.y + a.height / 2 + 12, { steps: 3 });
      await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 8 });
      await page.mouse.up();
    }
  }
  if (!wait) return;
  await expect(sideEl(page, s)).toHaveAttribute('data-stage', 'work', { timeout: 4000 });
  await expect(sideEl(page, s)).toHaveAttribute('data-step', 'ans');
}
/** 選方法、做完整題；回傳有沒有拿到 ★ */
async function solveWith(page: Page, s: Side, m: Method, mode: Mode) {
  const before = Number(await page.getByTestId(`qd-score-${s}`).textContent());
  const starsBefore = Number(await page.getByTestId(`qd-stars-${s}`).textContent());
  const i = await info(page, s);
  await page.getByTestId(`qd-method-${s}-${m}`).click();
  if (m === 'cross') await solveCross(page, s, mode);
  await solveWork(page, s, mode);
  await expect(page.getByTestId(`qd-score-${s}`)).toHaveText(String(before + 1));
  await expect(page.getByTestId(`qd-feedback-${s}`)).toContainText('答對了');
  await expect(page.getByTestId(`qd-best-${s}`)).toContainText('最佳做法');
  const star = i.best.includes(m);
  await expect(page.getByTestId(`qd-stars-${s}`)).toHaveText(String(starsBefore + (star ? 1 : 0)));
  // 自動換下一題
  await expect(sideEl(page, s)).toHaveAttribute('data-index', String(i.index + 1), { timeout: 4000 });
  await expect(sideEl(page, s)).toHaveAttribute('data-stage', 'method');
  return star;
}

test('quad duel: opens from the games area; both sides get the same shape and best methods', async ({ page }) => {
  test.setTimeout(90_000);
  const errors = watchErrors(page);
  await login(page);
  await page.goto('/#/games');
  await page.getByTestId('game-category-quad').click();
  const unit = page.getByTestId('game-unit-g8-4');
  await expect(unit.getByTestId('game-quad-duel')).toContainText('拖拉');
  await expect(unit.getByTestId('qd-card-time-420')).toBeAttached();
  await unit.getByTestId('qd-card-time-180').check();
  await expect(unit.getByTestId('open-quad-duel')).toHaveAttribute('href', /types=gcf,special,cross,complete,qf&time=180/);
  for (const focus of ['factor', 'formula', 'mix']) {
    await openAndStart(page, `focus=${focus}&time=420&seed=3&freeze=1200`);
    for (let q = 0; q < 3; q++) {
      const [l, r] = [await info(page, 'L'), await info(page, 'R')];
      expect(l.shape).toBe(r.shape);
      expect(l.best).toEqual(r.best);
      expect(l.valid).toEqual(r.valid);
      if (focus === 'factor') expect(l.best.every((m) => ['gcf', 'special', 'cross'].includes(m))).toBe(true);
      // 方法卡：五個基本方法都在（開平方只在題目是平方形式時出現）
      for (const m of ['gcf', 'special', 'cross', 'complete', 'qf']) await expect(page.getByTestId(`qd-method-L-${m}`)).toBeVisible();
      // 換下一題：用最佳做法把兩邊做完
      await solveWith(page, 'L', l.best[0] as Method, 'tap');
      await solveWith(page, 'R', r.best[0] as Method, 'tap');
    }
  }
  expect(errors).toEqual([]);
});

test('quad duel: every method once, by drag on the left and by tap on the right', async ({ page }) => {
  test.setTimeout(240_000);
  const errors = watchErrors(page);
  await login(page);
  const need = new Set<Method>(METHODS);
  const done: Record<Mode, Set<Method>> = { drag: new Set(), tap: new Set() };
  for (const [focus, seed] of [['factor', 21], ['formula', 22], ['mix', 23]] as const) {
    if (!METHODS.some((m) => !done.drag.has(m) || !done.tap.has(m))) break;
    await openAndStart(page, `focus=${focus}&time=420&seed=${seed}&freeze=1200`);
    for (let q = 0; q < 16; q++) {
      for (const [s, mode] of [['L', 'drag'], ['R', 'tap']] as const) {
        const i = await info(page, s);
        const pick = (i.valid as Method[]).find((m) => !done[mode].has(m)) || (i.best[0] as Method);
        await solveWith(page, s, pick, mode);
        done[mode].add(pick);
      }
      if (METHODS.every((m) => done.drag.has(m) && done.tap.has(m))) break;
    }
  }
  for (const m of need) {
    expect(done.drag.has(m), `drag ${m}`).toBe(true);
    expect(done.tap.has(m), `tap ${m}`).toBe(true);
  }
  expect(errors).toEqual([]);
});

test('quad duel: two simultaneous drags (interleaved pointer ids) land on their own sides', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=formula&time=420&seed=31&freeze=1200');
  await page.getByTestId('qd-method-L-qf').click();
  await page.getByTestId('qd-method-R-qf').click();
  const [ls, rs] = [(await stepSlots(page, 'L'))[0], (await stepSlots(page, 'R'))[0]];
  const pt = async (s: Side, sel: string) => ({ ...(await center(page, sel)), s });
  const a = { L: await pt('L', tileSel('L', ls.ans)), R: await pt('R', tileSel('R', rs.ans)) };
  const b = { L: await pt('L', slotSel('L', ls.slot)), R: await pt('R', slotSel('R', rs.slot)) };
  const fire = (s: Side, sel: string, type: string, x: number, y: number) =>
    page.locator(sel).dispatchEvent(type, { pointerId: s === 'L' ? 11 : 12, pointerType: 'touch', isPrimary: s === 'L', clientX: x, clientY: y, bubbles: true, button: 0 });
  await fire('L', tileSel('L', ls.ans), 'pointerdown', a.L.x, a.L.y);
  await fire('R', tileSel('R', rs.ans), 'pointerdown', a.R.x, a.R.y);
  for (let k = 1; k <= 4; k++) {
    for (const s of ['L', 'R'] as const) {
      const x = a[s].x + ((b[s].x - a[s].x) * k) / 4,
        y = a[s].y + ((b[s].y - a[s].y) * k) / 4;
      await fire(s, tileSel(s, s === 'L' ? ls.ans : rs.ans), 'pointermove', x, y);
    }
  }
  // 拖曳中兩邊各有一個影子
  await expect(page.locator('.qd-ghost')).toHaveCount(2);
  // 影子在遊戲根元素裡（按了全螢幕也看得到）
  await expect(page.locator('#qd-root > .qd-ghost')).toHaveCount(2);
  await fire('R', tileSel('R', rs.ans), 'pointerup', b.R.x, b.R.y);
  await fire('L', tileSel('L', ls.ans), 'pointerup', b.L.x, b.L.y);
  await expect(page.locator('.qd-ghost')).toHaveCount(0);
  await expect(page.locator(slotSel('L', ls.slot))).toHaveClass(/filled/);
  await expect(page.locator(slotSel('R', rs.slot))).toHaveClass(/filled/);
  // 同一邊：第二根手指在拖曳中按另一塊磚不理會
  const ls2 = (await stepSlots(page, 'L'))[1];
  await fire('L', tileSel('L', ls2.ans), 'pointerdown', a.L.x, a.L.y);
  const other = page.locator(`[data-testid="qd-side-L"] .qd-tray .qd-tile:not([data-tile="${ls2.ans}"])`).first();
  await other.dispatchEvent('pointerdown', { pointerId: 13, pointerType: 'touch', clientX: 1, clientY: 1, bubbles: true, button: 0 });
  await other.dispatchEvent('pointerup', { pointerId: 13, pointerType: 'touch', clientX: 1, clientY: 1, bubbles: true, button: 0 });
  await expect(other).not.toHaveClass(/selected/);
  await fire('L', tileSel('L', ls2.ans), 'pointerup', a.L.x, a.L.y);
  await expect(page.locator(tileSel('L', ls2.ans))).toHaveClass(/selected/);
  expect(errors).toEqual([]);
});

test('quad duel: wrong method freezes that side only; wrong step marks red and freezes; wrong answer card is disabled', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=factor&time=420&seed=41&freeze=1500');
  const l = await info(page, 'L');
  const shown = await page.locator('[data-testid="qd-methods-L"] .qd-method').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.method!));
  const bad = shown.find((m) => !l.valid.includes(m))!;
  expect(bad).toBeTruthy();
  await page.getByTestId(`qd-method-L-${bad}`).click();
  await expect(page.getByTestId('qd-feedback-L')).toContainText('做不下去');
  await expect(sideEl(page, 'L')).toHaveClass(/qd-frozen/);
  await expect(page.getByTestId(`qd-method-L-${bad}`)).toBeDisabled();
  // 凍結中點對的方法不算
  await page.getByTestId(`qd-method-L-${l.best[0]}`).click({ force: true });
  await expect(sideEl(page, 'L')).toHaveAttribute('data-stage', 'method');
  // 另一邊不受影響
  await page.getByTestId('qd-method-R-qf').click();
  await expect(sideEl(page, 'R')).toHaveAttribute('data-stage', 'work');
  await expect(sideEl(page, 'L')).not.toHaveClass(/qd-frozen/, { timeout: 4000 });
  await expect(page.getByTestId('qd-feedback-L')).toContainText('再選一個方法');

  // 右邊：qf1 第一格放一塊不是正解的磚 → 標紅＋凍結，之後改對就進下一步
  const slots = await stepSlots(page, 'R');
  const answers = new Set(slots.map((x) => x.ans));
  const wrongKey = await page.locator('[data-testid="qd-side-R"] .qd-tray .qd-tile').evaluateAll((els, ans) => els.map((e) => (e as HTMLElement).dataset.tile!).find((k) => !ans.includes(k))!, [...answers]);
  await tapPlace(page, 'R', wrongKey, slots[0].slot);
  for (const x of slots.slice(1)) await tapPlace(page, 'R', x.ans, x.slot);
  await expect(page.locator(slotSel('R', slots[0].slot))).toHaveClass(/bad/);
  await expect(sideEl(page, 'R')).toHaveClass(/qd-frozen/);
  await expect(page.getByTestId('qd-feedback-R')).toContainText('紅色');
  await expect(sideEl(page, 'R')).not.toHaveClass(/qd-frozen/, { timeout: 4000 });
  await expect(sideEl(page, 'R')).toHaveAttribute('data-step', 'qf1');
  await drag(page, 'R', slots[0].ans, slots[0].slot);
  await expect(sideEl(page, 'R')).not.toHaveAttribute('data-step', 'qf1');
  // 點已放的格子會收回
  const next = await stepSlots(page, 'R');
  if (next.length > 1) {
    await tapPlace(page, 'R', next[0].ans, next[0].slot);
    await expect(page.locator(slotSel('R', next[0].slot))).toHaveClass(/filled/);
    await page.locator(slotSel('R', next[0].slot)).click();
    await expect(page.locator(slotSel('R', next[0].slot))).not.toHaveClass(/filled/);
  }
  await solveWork(page, 'R', 'tap').catch(() => {});

  // 左邊：選對方法、做到答案卡，先拖錯的答案卡
  await solveWithWrongAnswer(page, 'L', l.best[0] as Method);
  expect(errors).toEqual([]);
});
async function solveWithWrongAnswer(page: Page, s: Side, m: Method) {
  await page.getByTestId(`qd-method-${s}-${m}`).click();
  if (m === 'cross') await solveCross(page, s, 'tap');
  for (let g = 0; g < 10 && (await info(page, s)).step !== 'ans'; g++) {
    const i = await info(page, s);
    await fillStep(page, s, 'drag');
    await expect.poll(async () => (await info(page, s)).step !== i.step).toBe(true);
  }
  const right = (await stepSlots(page, s))[0].ans;
  const wrong = await page.locator(`[data-testid="qd-side-${s}"] .qd-tray .qd-tile`).evaluateAll((els, r) => els.map((e) => (e as HTMLElement).dataset.tile!).find((k) => k !== r)!, right);
  await drag(page, s, wrong, 'ans');
  await expect(page.getByTestId(`qd-feedback-${s}`)).toContainText('答案不對');
  await expect(sideEl(page, s)).toHaveClass(/qd-frozen/);
  await expect(sideEl(page, s)).not.toHaveClass(/qd-frozen/, { timeout: 5000 });
  await expect(page.locator(tileSel(s, wrong))).toBeDisabled();
  await drag(page, s, right, 'ans');
  await expect(page.getByTestId(`qd-score-${s}`)).toHaveText('1');
}

test('quad duel: ★ only for a best method, equal scores are broken by ★, result shows both', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=factor&time=420&seed=51&freeze=1200');
  const l = await info(page, 'L');
  const nonBest = l.valid.find((m) => !l.best.includes(m)) as Method;
  expect(nonBest).toBeTruthy();
  expect(await solveWith(page, 'L', l.best[0] as Method, 'tap')).toBe(true);
  expect(await solveWith(page, 'R', nonBest, 'tap')).toBe(false);
  await expect(page.getByTestId('qd-stars-L')).toHaveText('1');
  await expect(page.getByTestId('qd-stars-R')).toHaveText('0');
  // 暫停、繼續後照常
  await page.getByTestId('qd-pause').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'paused');
  await page.getByTestId('qd-resume').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'play');
  await page.getByTestId('qd-end').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'over');
  await expect(duel(page)).toHaveAttribute('data-winner', 'L');
  await expect(page.getByTestId('qd-result-title')).toContainText('左方');
  await expect(page.getByTestId('qd-result-title')).toContainText('★');
  await expect(page.getByTestId('qd-final-L')).toHaveText('1');
  await expect(page.getByTestId('qd-final-R')).toHaveText('1');
  await expect(page.getByTestId('qd-final-detail-L')).toContainText('★ 1');
  await expect(page.getByTestId('qd-final-detail-R')).toContainText('★ 0');
  expect(errors).toEqual([]);
});

test('quad duel: one pointer at a time per side — holding a slot blocks a second finger from dragging a tile; nothing gets stuck', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=formula&time=420&seed=81&freeze=1200');
  await page.getByTestId('qd-method-L-qf').click();
  const slots = await stepSlots(page, 'L');
  // 先放一塊進第 1 格
  await tapPlace(page, 'L', slots[0].ans, slots[0].slot);
  await expect(page.locator(slotSel('L', slots[0].slot))).toHaveClass(/filled/);
  const sc = await center(page, slotSel('L', slots[0].slot));
  const tc = await center(page, tileSel('L', slots[1].ans));
  const ev = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, button: 0 });
  // 第一根手指按住已填的格子
  await page.locator(slotSel('L', slots[0].slot)).dispatchEvent('pointerdown', ev(21, sc.x, sc.y));
  // 第二根手指想拖磚：不理
  await page.locator(tileSel('L', slots[1].ans)).dispatchEvent('pointerdown', ev(22, tc.x, tc.y));
  await page.locator(tileSel('L', slots[1].ans)).dispatchEvent('pointermove', ev(22, tc.x + 40, tc.y - 40));
  await expect(page.locator('.qd-ghost')).toHaveCount(0);
  // 第一根手指放開：收回那一格
  await page.locator(slotSel('L', slots[0].slot)).dispatchEvent('pointerup', ev(21, sc.x, sc.y));
  await expect(page.locator(slotSel('L', slots[0].slot))).not.toHaveClass(/filled/);
  // 之後照常可以拖
  await drag(page, 'L', slots[0].ans, slots[0].slot);
  await expect(page.locator(slotSel('L', slots[0].slot))).toHaveClass(/filled/);
  expect(errors).toEqual([]);
});

test('quad duel: pausing right after the cross pad is solved holds the switch to the answer cards until 繼續', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=factor&time=420&seed=91&freeze=1200');
  await toCross(page);
  await page.getByTestId('qd-method-L-cross').click();
  await solveCross(page, 'L', 'tap', false);
  await page.getByTestId('qd-pause').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'paused');
  await page.waitForTimeout(1200);
  await expect(sideEl(page, 'L')).toHaveAttribute('data-stage', 'cross');
  await page.getByTestId('qd-resume').click();
  await expect(sideEl(page, 'L')).toHaveAttribute('data-stage', 'work', { timeout: 4000 });
  await expect(sideEl(page, 'L')).toHaveAttribute('data-step', 'ans');
  // 再做完答案卡，結束：時間到前做完的題數照算
  await solveWork(page, 'L', 'drag');
  await expect(page.getByTestId('qd-score-L')).not.toHaveText('0');
  expect(errors).toEqual([]);
});

/** 第 1 對裡有十字交乘可做的題：一直用最佳做法做掉左邊的題，直到可以用十字交乘 */
async function toCross(page: Page) {
  for (let q = 0; q < 8; q++) {
    const i = await info(page, 'L');
    if (i.valid.includes('cross')) return;
    await solveWith(page, 'L', i.best[0] as Method, 'tap');
  }
  throw new Error('no cross question');
}

test('quad duel: cross pad inside the duel — a second finger on the same side is ignored; a wrong cross fill freezes and counts as a miss', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=factor&time=420&seed=91&freeze=1200');
  await toCross(page);
  await page.getByTestId('qd-method-L-cross').click();
  const host = page.getByTestId('qd-cross-L');
  const ans = Object.fromEntries(((await host.getAttribute('data-cross-ans')) || '').split(',').map((x) => x.split(':')).map(([k, v]) => [k, Number(v)]));
  const consts = await host.locator('.cx-tray .cx-card[data-kind="const"]').evaluateAll((els) => els.map((e) => ({ id: (e as HTMLElement).dataset.card!, v: Number((e as HTMLElement).dataset.value) })));
  const ev = (id: number, x: number, y: number) => ({ pointerId: id, pointerType: 'touch', clientX: x, clientY: y, bubbles: true, button: 0, isPrimary: id === 31 });
  const wrong = consts.filter((c) => c.v !== ans.const0 && c.v !== ans.const1);
  const pick = wrong.length >= 2 ? [wrong[0], wrong[1]] : [wrong[0], consts.find((c) => c.v === ans.const0)!];
  const other = consts.find((c) => c.id !== pick[0].id && c.id !== pick[1].id)!;
  // 先點選卡 A；第一根手指按住常數格；第二根手指把卡 B 拖到另一格並先放開：不理；第一根手指放開 → A 放進第一格
  const slot0 = page.getByTestId('qcL-slot-const0');
  const slot1 = page.getByTestId('qcL-slot-const1');
  await host.locator(`[data-card="${pick[0].id}"]`).click();
  const b0 = (await slot0.boundingBox())!;
  const b1 = (await slot1.boundingBox())!;
  await slot0.dispatchEvent('pointerdown', ev(31, b0.x + b0.width / 2, b0.y + b0.height / 2));
  const card = host.locator(`[data-card="${other.id}"]`);
  const cb = (await card.boundingBox())!;
  await card.dispatchEvent('pointerdown', ev(32, cb.x + cb.width / 2, cb.y + cb.height / 2));
  await card.dispatchEvent('pointermove', ev(32, cb.x + 30, cb.y - 30));
  await card.dispatchEvent('pointermove', ev(32, b1.x + b1.width / 2, b1.y + b1.height / 2));
  await card.dispatchEvent('pointerup', ev(32, b1.x + b1.width / 2, b1.y + b1.height / 2));
  await expect(slot1.locator('.cx-card')).toHaveCount(0);
  await slot0.dispatchEvent('pointerup', ev(31, b0.x + b0.width / 2, b0.y + b0.height / 2));
  await expect(slot0.locator(`[data-card="${pick[0].id}"]`)).toHaveCount(1);
  // 第一根手指移到別處放開（window 收到）也會解鎖：新的手指照常可以用
  await slot1.dispatchEvent('pointerdown', ev(33, b1.x + b1.width / 2, b1.y + b1.height / 2));
  await page.evaluate(() => window.dispatchEvent(new PointerEvent('pointerup', { pointerId: 33, bubbles: true })));
  // 第二格填錯的常數：凍結、記一次錯
  await host.locator(`[data-card="${pick[1].id}"]`).click();
  await slot1.click();
  await expect(host).toHaveClass(/cx-penalty-on/);
  await page.getByTestId('qd-end').click();
  await expect(page.getByTestId('qd-final-detail-L')).toContainText('錯 1 次');
  expect(errors).toEqual([]);
});

test('quad duel: time-up shows the result', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await openAndStart(page, 'focus=mix&time=3&seed=61&freeze=1200');
  await expect(duel(page)).toHaveAttribute('data-phase', 'over', { timeout: 6000 });
  await expect(page.getByTestId('qd-result-title')).toContainText('平手');
  expect(errors).toEqual([]);
});

for (const [w, h] of [
  [1920, 1080],
  [1366, 768],
  [1024, 1366],
] as const)
  test(`quad duel: no overflow at ${w}×${h} (methods, qf steps, cross pad, answer cards)`, async ({ page }) => {
    const errors = watchErrors(page);
    await page.setViewportSize({ width: w, height: h });
    await login(page);
    const fits = async () => {
      for (const s of ['L', 'R'] as const) {
        const r = await page.getByTestId(`qd-pad-${s}`).evaluate((pad) => {
          const box = pad.getBoundingClientRect();
          const out = [...pad.querySelectorAll('.qd-method, .qd-slot, .qd-tile, .qd-tpl, .cx-slot, .cx-card, .qd-feedback')].filter((e) => {
            const b = e.getBoundingClientRect();
            return b.width > 0 && (b.left < box.left - 1 || b.right > box.right + 1 || b.top < box.top - 1 || b.bottom > box.bottom + 1);
          });
          return { out: out.map((e) => e.className), docOver: document.documentElement.scrollWidth > window.innerWidth || document.documentElement.scrollHeight > window.innerHeight };
        });
        expect(r.out, `${s} overflow`).toEqual([]);
        expect(r.docOver).toBe(false);
      }
    };
    await openAndStart(page, 'focus=formula&time=420&seed=71&freeze=1200');
    await fits();
    // 上方列：選到的題型看得到、不擠出畫面（Codex：1100px 以下原本整個藏起來）
    await expect(page.getByTestId('qd-focus-tag')).toBeVisible();
    await expect(page.getByTestId('qd-focus-tag')).toContainText('配方法');
    const top = await page.locator('.xd-top').evaluate((el) => ({ over: el.scrollWidth > el.clientWidth + 1, h: el.getBoundingClientRect().height }));
    expect(top.over).toBe(false);
    await page.getByTestId('qd-method-L-qf').click();
    await page.getByTestId('qd-method-R-complete').click();
    await fits();
    for (let k = 0; k < 2; k++) {
      await fillStep(page, 'L', 'tap');
      await fillStep(page, 'R', 'tap');
    }
    await fits();
    await openAndStart(page, 'focus=factor&time=420&seed=72&freeze=1200');
    const l = await info(page, 'L');
    await page.getByTestId(`qd-method-L-${l.valid.includes('cross') ? 'cross' : l.best[0]}`).click();
    await page.getByTestId(`qd-method-R-${l.best[0]}`).click();
    await fits();
    for (let g = 0; g < 6 && (await info(page, 'R')).step !== 'ans' && (await info(page, 'R')).stage === 'work'; g++) await fillStep(page, 'R', 'tap');
    await fits();
    expect(errors).toEqual([]);
  });

test('quad duel: 題型複選 — 遊戲卡片勾選、全取消不能開始；開始設定點選題型；選兩種只出那兩種；舊網址相容', async ({ page }) => {
  const errors = watchErrors(page);
  await login(page);
  await page.goto('/#/games');
  await page.getByTestId('game-category-quad').click();
  const card = page.getByTestId('game-quad-duel');
  const open = card.getByTestId('open-quad-duel');
  for (const t of TYPES) await expect(card.locator(`input[value="${t}"]`)).toBeChecked();
  // 全部取消：開始連結不能按、顯示提示
  for (const t of TYPES) await card.getByTestId(`card-quad-type-${t}`).click();
  await expect(open).toHaveAttribute('aria-disabled', 'true');
  await expect(open).not.toHaveAttribute('href', /.*/);
  await expect(card.getByTestId('card-quad-types-hint')).toHaveText('至少要選一種題型');
  // 勾十字交乘、提公因式 → 連結只帶這兩種（依固定順序）
  await card.getByTestId('card-quad-type-cross').click();
  await card.getByTestId('card-quad-type-gcf').click();
  await expect(open).toHaveAttribute('aria-disabled', 'false');
  await expect(open).toHaveAttribute('href', /types=gcf,cross&time=300/);
  await expect(card.getByTestId('card-quad-types-hint')).toHaveText('');
  await open.click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'setup');
  for (const t of TYPES) await expect(page.getByTestId(`qd-type-${t}`)).toHaveAttribute('aria-pressed', String(t === 'gcf' || t === 'cross'));
  // 開始設定：全部取消 → 開始鈕不能按；再點回來
  await page.getByTestId('qd-type-gcf').click();
  await page.getByTestId('qd-type-cross').click();
  await expect(page.getByTestId('qd-start')).toBeDisabled();
  await expect(page.getByTestId('qd-types-hint')).toHaveText('至少要選一種題型');
  await page.getByTestId('qd-type-special').click();
  await page.getByTestId('qd-type-qf').click();
  await expect(page.getByTestId('qd-start')).toBeEnabled();
  await expect(page.getByTestId('qd-types-hint')).toHaveText('');
  // 測試模式（看得到題型）重開：只出乘法公式和公式解
  await page.goto('/#/games/quad-duel?types=special,qf&time=420&seed=5&freeze=1200&test=1');
  await expect(page.getByTestId('qd-type-special')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByTestId('qd-type-gcf')).toHaveAttribute('aria-pressed', 'false');
  await page.getByTestId('qd-start').click();
  await expect(duel(page)).toHaveAttribute('data-phase', 'play', { timeout: 6000 });
  await expect(duel(page)).toHaveAttribute('data-types', 'special,qf');
  await expect(page.getByTestId('qd-focus-tag')).toContainText('乘法公式、公式解');
  const seen = new Set<string>();
  for (let q = 0; q < 4; q++) {
    const [l, r] = [await info(page, 'L'), await info(page, 'R')];
    expect(['special', 'qf']).toContain(l.type);
    expect(r.type).toBe(l.type);
    expect(l.best).toContain(l.type);
    seen.add(l.type);
    await solveWith(page, 'L', l.best[0] as Method, 'tap');
    await solveWith(page, 'R', r.best[0] as Method, 'tap');
  }
  expect([...seen].sort()).toEqual(['qf', 'special']);
  // 網址帶著選到的題型
  expect(page.url()).toContain('types=special,qf');
  // 舊網址 ?focus=factor：提公因式＋乘法公式＋十字交乘
  await page.goto('/#/games/quad-duel?focus=factor&time=300&test=1');
  await expect(duel(page)).toHaveAttribute('data-phase', 'setup');
  for (const t of TYPES) await expect(page.getByTestId(`qd-type-${t}`)).toHaveAttribute('aria-pressed', String(['gcf', 'special', 'cross'].includes(t)));
  await page.goto('/#/games/quad-duel?focus=formula&time=300&test=1');
  for (const t of TYPES) await expect(page.getByTestId(`qd-type-${t}`)).toHaveAttribute('aria-pressed', String(['complete', 'qf'].includes(t)));
  expect(errors).toEqual([]);
});
