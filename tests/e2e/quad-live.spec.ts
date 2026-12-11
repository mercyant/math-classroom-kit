// 解一元二次方程式・全班連線對戰：老師在遊戲區（解一元二次方程式對戰）選上課中的課堂、題型、限時、分隊，開始對戰；
// 學生用平常的課堂登入（班級代碼＋座號）在 iPad 上作答：選方法 → 把數字磚放進計算過程 → 放答案卡，每一步由伺服器判定。
// 大螢幕即時排行（答對題數＋★）、全班答對數、最近答對；紅藍分隊比兩隊答對題數。
// 學生收到的每個 /api 回應與 WebSocket 訊息（解方程式對戰的部分）都不含答案、可接受的填法、比對用的磚 key、可行／最佳做法、題型
// （答對公布的那一題除外）。答案由測試自己從題目算出（shared/quad-steps.ts），不讀伺服器的答案。
// 截圖：QL_SHOTS=<資料夾> 時才寫。
import { test, expect, type Page, type Browser, type BrowserContext } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { openAllCourses } from './helpers';
import { answerKey, pm, polyKey, quadMethods, type QuadItem, type QuadMethod } from '../../shared/quad-duel';
import { crossAnswer } from '../../shared/cross';
import { answerStep, quadPlan, type QuadStep } from '../../shared/quad-steps';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const contexts: BrowserContext[] = [];
const cleanup: { context: BrowserContext; id: string }[] = [];
async function surface(browser: Browser, width: number, height: number, touch = false) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, deviceScaleFactor: 1 });
  contexts.push(context);
  return { context, page: await context.newPage() };
}
async function shot(page: Page, name: string) {
  if (!process.env.QL_SHOTS) return;
  await mkdir(process.env.QL_SHOTS, { recursive: true });
  await page.screenshot({ path: resolve(process.env.QL_SHOTS, `${name}.png`) });
}
test.afterEach(async () => {
  for (const r of cleanup.splice(0)) await r.context.request.delete(`/api/sessions/${r.id}`, { headers: { Origin: baseURL }, data: {} });
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});
function watchErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(String(e)));
  page.on('console', (m) => m.type() === 'error' && !/Failed to load resource|429|409/.test(m.text()) && errors.push(m.text()));
  return errors;
}
async function teacherLogin(page: Page) {
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await openAllCourses(page);
  const cl = (await (await page.request.get('/api/dashboard')).json()).classes.find((c: { code: string }) => c.code === 'DEMO801');
  await page.request.patch(`/api/classes/${cl.id}`, { headers: { Origin: baseURL }, data: { requireCode: false } });
}
async function startSession(page: Page, context: BrowserContext) {
  await page.getByTestId('lesson-card').first().getByRole('button', { name: '開始上課' }).click();
  await page.locator('#start-form select').selectOption('demo-class');
  await page.locator('#start-form').getByRole('button', { name: '開始上課' }).click();
  await expect(page.getByTestId('session-slide')).toBeVisible();
  const id = page.url().split('/session/')[1];
  cleanup.push({ context, id });
  return id;
}
/** 學生 iPad（820×1180、觸控）：記下收到的每一個 /api 回應與 WebSocket 訊息。 */
async function student(browser: Browser, seat: number) {
  const s = await surface(browser, 820, 1180, true);
  const seen: { text: string; url: string }[] = [];
  s.page.on('websocket', (ws) => ws.on('framereceived', (f) => seen.push({ text: String(f.payload), url: 'ws' })));
  s.page.on('response', async (r) => {
    if (!r.url().includes('/api/')) return;
    try {
      seen.push({ text: await r.text(), url: r.url() });
    } catch {}
  });
  await s.page.goto('/#/student');
  await s.page.getByLabel('座號').fill(String(seat));
  await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await expect(s.page.getByTestId('session-slide').or(s.page.getByTestId('ql-card'))).toBeVisible();
  return { ...s, seat, seen, errors: watchErrors(s.page) };
}
/** 收到的東西裡「解方程式對戰」的部分（/quad 回應整份；課堂畫面、推送只看 quad）。答對公布（mine.last）拿掉再檢查。 */
function quadParts(text: string, url: string): unknown[] {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return [];
  }
  const out: unknown[] = [];
  const walk = (x: unknown, depth: number) => {
    if (!x || typeof x !== 'object' || depth > 4) return;
    const o = x as Record<string, unknown>;
    if (o.quad && typeof o.quad === 'object') out.push(o.quad);
    for (const v of Object.values(o)) if (v && typeof v === 'object' && v !== o.quad) walk(v, depth + 1);
  };
  if (url.includes('/quad')) out.push(data);
  else walk(data, 0);
  return out.map((q) => {
    const c = JSON.parse(JSON.stringify(q));
    if (c.mine?.last) delete c.mine.last;
    if (c.last) delete c.last;
    if (c.solved) delete c.solved;
    return c;
  });
}
function expectNoLeak(seen: { text: string; url: string }[]) {
  let checked = 0;
  for (const x of seen)
    for (const q of quadParts(x.text, x.url)) {
      checked++;
      const t = JSON.stringify(q);
      expect(t, `leak in ${x.url}: ${t.slice(0, 200)}`).not.toMatch(/"answers"|"correct"|"best"|"valid"|"type"|"key"|"secret"|"issuedAt"|"done"|"answer"|"v":|"n:-?\d+\/\d+"|"rows"|"recent"/);
      // 磚、卡片的 id 不能是出題程式的內部 id（t0、t1…、c0…）：那樣從題目就能重建哪一塊是對的
      expect(t, `internal ids in ${x.url}`).not.toMatch(/"id":"[tc]\d+"/);
      // 學生看不到這一場選了哪些題型
      expect(t).not.toMatch(/"types":\["/);
    }
  expect(checked).toBeGreaterThan(3);
}
/** 多項式（polyTex 的寫法，例如 2x^2-3x+1、-5x、x+3）→ [x² 係數, x 係數, 常數]。 */
function parsePoly(src: string): [number, number, number] {
  const out: [number, number, number] = [0, 0, 0];
  const re = /([+-]?)(\d*)(x\^2|x)?/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(src)) && m[0] !== '') {
    const sign = m[1] === '-' ? -1 : 1;
    const n = m[2] === '' ? 1 : Number(m[2]);
    out[m[3] === 'x^2' ? 0 : m[3] === 'x' ? 1 : 2] += sign * n;
  }
  return out;
}
/** 從題目重建這一題（只用學生看得到的題目；四種寫法：…＝0、ax²＝kx、ax²＝b、(px＋q)²＝r）。 */
function itemFromEq(eq: string): QuadItem {
  let poly: [number, number, number];
  let form: QuadItem['form'] = { t: 'std' };
  const sq = eq.match(/^\((.+)\)\^2=(-?\d+)$/);
  if (sq) {
    const [, a, b] = parsePoly(sq[1]);
    const c = Number(sq[2]);
    poly = [a * a, 2 * a * b, b * b - c];
    form = { t: 'sq', a, b, c };
  } else {
    const [L, R] = eq.split('=');
    const l = parsePoly(L),
      r = parsePoly(R);
    poly = [l[0] - r[0], l[1] - r[1], l[2] - r[2]];
    if (R !== '0') form = r[1] ? { t: 'move' } : { t: 'ax2', a: l[0], b: r[2] };
  }
  const [A, B, C] = poly;
  return { key: polyKey(poly), eq, kind: 'formula', shape: '', type: 'qf', poly, form, answer: pm(-B, 1, B * B - 4 * A * C, 2 * A), options: [], correct: 0 };
}
function stepsFor(eq: string, method: QuadMethod): QuadStep[] {
  const item = itemFromEq(eq);
  return [...quadPlan(item, method).steps, answerStep(item)];
}
const card = (p: Page) => p.getByTestId('ql-card');
/** 用觸控事件（CDP）從 from 拖到 to：iPad 上手指拖拉的情形。 */
async function touchDrag(p: Page, from: ReturnType<Page['locator']>, to: ReturnType<Page['locator']>) {
  const a = (await from.boundingBox())!,
    b = (await to.boundingBox())!;
  const cdp = await p.context().newCDPSession(p);
  const pt = (x: number, y: number) => [{ x, y, id: 1 }];
  const ax = a.x + a.width / 2,
    ay = a.y + a.height / 2,
    bx = b.x + b.width / 2,
    by = b.y + b.height / 2;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: pt(ax, ay) });
  for (let k = 1; k <= 10; k++) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: pt(ax + ((bx - ax) * k) / 10, ay + ((by - ay) * k) / 10) });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await cdp.detach();
}
/** 這一步裡顯示這個字的磚（伺服器給的 id 每題不同，從題目重建不出來；只能看磚上的字）。 */
const tileBtn = (p: Page, tile: { tex?: string; text?: string }) => p.locator(`[data-testid="ql-tray"] [data-action="ql-tile"][data-face=${JSON.stringify(tile.tex ?? tile.text ?? '')}]`).first();
/** 用某個方法把目前這一題做完（每一步都填對；答案卡用題目自己算的解）。method 不給就用最佳做法的第一個。回傳題目與方法。 */
async function solve(p: Page, method?: QuadMethod, opts: { touch?: boolean } = {}) {
  await expect(card(p)).toHaveAttribute('data-mode', 'item');
  const eq = (await p.getByTestId('ql-eq').getAttribute('data-eq'))!;
  const item = itemFromEq(eq);
  const m = method ?? quadMethods(item).best[0];
  await p.getByTestId(`ql-method-${m}`).tap();
  const plan = quadPlan(item, m);
  if (plan.cross) {
    // 十字圖：卡片 id 和伺服器一樣（同一套出題），值用自己算的因式
    const want = crossAnswer(plan.cross);
    const used = new Set<string>();
    const slots = (['lead0', 'lead1', 'const0', 'const1'] as const).filter((x) => !(plan.cross!.leadLocked && x.startsWith('lead')));
    await expect(p.getByTestId('ql-cross')).toBeVisible();
    await shot(p, '09_學生iPad_十字圖');
    for (const [i, slot] of slots.entries()) {
      const c = plan.cross.cards.find((x) => !used.has(x.id) && x.kind === (slot.startsWith('lead') ? 'lead' : 'const') && x.value === want[slot])!;
      used.add(c.id);
      // 伺服器給的卡片 id 是這一題自己的（和本機重建的不同）：用卡片上的種類與數值找
      await p.locator(`[data-action="ql-xcard"][data-kind="${c.kind}"][data-value="${c.value}"]:not([disabled])`).first().tap();
      await p.getByTestId(`ql-xslot-${slot}`).tap();
    }
    await expect(p.getByTestId('ql-flash')).toContainText('對了');
  }
  for (const st of plan.cross ? [] : plan.steps) {
    await expect(p.getByTestId('ql-step')).toHaveAttribute('data-step', st.id);
    for (const [i, slot] of st.slots.entries()) {
      const tile = st.tiles.find((t) => t.key === st.answers[0][slot])!;
      if (opts.touch && i === 0) {
        // 真的用手指拖（觸控事件），不是滑鼠
        await touchDrag(p, tileBtn(p, tile), p.getByTestId(`ql-slot-${slot}`));
        await expect(p.getByTestId(`ql-slot-${slot}`)).toHaveClass(/filled/);
        continue;
      }
      await tileBtn(p, tile).tap();
      await p.getByTestId(`ql-slot-${slot}`).tap();
    }
    await expect(p.getByTestId('ql-flash')).toContainText('對了');
  }
  // 答案卡：伺服器給的四個選項裡，挑和自己算的解一樣的那一張
  await expect(p.getByTestId('ql-step')).toHaveAttribute('data-step', 'ans');
  const hit = await p.locator(`[data-opt-key="${answerKey(item.answer)}"]`).getAttribute('data-tile');
  // 不在測試裡等 0.3 秒：前端自己會等到伺服器的間隔再送
  await p.getByTestId(`ql-tile-${hit}`).tap();
  await expect(p.getByTestId('ql-reveal')).toBeVisible();
  return { eq, method: m };
}

test('quad live: start from the games area; 3 students on iPads; a full 公式解 item; live leaderboard; wrong method cooldown; reconnect; no answers on the wire', async ({ browser }) => {
  test.setTimeout(150_000);
  const teacher = await surface(browser, 1920, 1080);
  const tp = teacher.page;
  const terrors = watchErrors(tp);
  await teacherLogin(tp);
  const id = await startSession(tp, teacher.context);
  const A = await student(browser, 31);
  const B = await student(browser, 32);
  const C = await student(browser, 33);
  await tp.goto('/#/games');
  await tp.getByTestId('game-category-quad').click();
  const live = tp.getByTestId('game-quad-live');
  await expect(live).toBeVisible();
  await tp.getByTestId('ql-game-session').selectOption(id);
  // 只留公式解
  for (const t of ['gcf', 'special', 'cross', 'complete']) await live.getByTestId(`ql-game-types-${t}`).click();
  await shot(tp, '01_遊戲區卡片');
  await tp.getByTestId('ql-game-start').click();
  await expect(tp).toHaveURL(new RegExp(`/session/${id}`));
  await expect(tp.getByTestId('ql-board')).toBeVisible();
  await expect(tp.getByTestId('ql-panel-status')).toContainText('公式解');
  // 學生：自動拿到題目（每個人不同）
  for (const s of [A, B, C]) await expect(card(s.page)).toHaveAttribute('data-mode', 'item');
  const eqs = await Promise.all([A, B, C].map((s) => s.page.getByTestId('ql-eq').getAttribute('data-eq')));
  expect(new Set(eqs).size).toBe(3);
  // 題型、最佳做法不在畫面上
  for (const s of [A, B, C]) await expect(card(s.page)).not.toContainText('題型');
  await shot(A.page, '02_學生iPad_選方法');
  // B 選錯方法（提公因式）：伺服器冷卻 3 秒，倒數顯示；按鈕停用
  await B.page.getByTestId('ql-method-gcf').tap();
  await expect(B.page.getByTestId('ql-flash')).toContainText('做不下去');
  await expect(B.page.getByTestId('ql-cool')).toBeVisible();
  await expect(B.page.getByTestId('ql-method-qf')).toBeDisabled();
  // 重新整理：題目、試過的方法、冷卻都從伺服器接回來
  await B.page.reload();
  await expect(card(B.page)).toHaveAttribute('data-mode', 'item');
  expect(await B.page.getByTestId('ql-eq').getAttribute('data-eq')).toBe(eqs[1]);
  await expect(B.page.getByTestId('ql-method-gcf')).toBeDisabled();
  await expect(B.page.getByTestId('ql-cool')).toBeHidden({ timeout: 5000 });
  await expect(B.page.getByTestId('ql-method-qf')).toBeEnabled();
  // A 用公式解做完一題（第一格用拖的）
  await A.page.getByTestId('ql-method-qf').tap();
  await expect(A.page.getByTestId('ql-step')).toBeVisible();
  await shot(A.page, '03_學生iPad_計算過程');
  await A.page.reload();
  await expect(card(A.page)).toHaveAttribute('data-mode', 'item');
  // 重新整理後接回公式解的第一步
  await expect(A.page.getByTestId('ql-method-tag')).toContainText('公式解');
  const eqA = (await A.page.getByTestId('ql-eq').getAttribute('data-eq'))!;
  const plan = stepsFor(eqA, 'qf');
  // 已經選過方法：從第一步接著做
  for (const st of plan) {
    await expect(A.page.getByTestId('ql-step')).toHaveAttribute('data-step', st.id);
    if (st.final) {
      const want = answerKey(itemFromEq(eqA).answer);
      const hit = await A.page.locator(`[data-opt-key="${want}"]`).getAttribute('data-tile');
      if (st.id === plan[plan.length - 1].id) await shot(A.page, '04_學生iPad_答案卡');
      await A.page.getByTestId(`ql-tile-${hit}`).tap();
      break;
    }
    for (const [i, slot] of st.slots.entries()) {
      const tile = st.tiles.find((t) => t.key === st.answers[0][slot])!;
      if (i === 0) {
        const a = await tileBtn(A.page, tile).boundingBox();
        const b = await A.page.getByTestId(`ql-slot-${slot}`).boundingBox();
        await A.page.mouse.move(a!.x + a!.width / 2, a!.y + a!.height / 2);
        await A.page.mouse.down();
        await A.page.mouse.move(a!.x + a!.width / 2 + 20, a!.y + a!.height / 2 + 20, { steps: 3 });
        await A.page.mouse.move(b!.x + b!.width / 2, b!.y + b!.height / 2, { steps: 8 });
        await A.page.mouse.up();
      } else {
        await tileBtn(A.page, tile).tap();
        await A.page.getByTestId(`ql-slot-${slot}`).tap();
      }
    }
    await expect(A.page.getByTestId('ql-flash')).toContainText('對了');
  }
  await expect(A.page.getByTestId('ql-reveal')).toBeVisible();
  await expect(A.page.getByTestId('ql-reveal-type')).toContainText('公式解');
  await expect(A.page.getByTestId('ql-reveal-star')).toContainText('＋1 ★');
  await expect(A.page.getByTestId('ql-mine-solved')).toHaveText('1');
  await shot(A.page, '05_學生iPad_答對公布');
  // 大螢幕：排行、全班答對、最近答對
  await expect(tp.getByTestId('ql-solved')).toHaveText('1 題');
  await expect(tp.getByTestId('ql-stars')).toHaveText('★ 1');
  await expect(tp.getByTestId('ql-rows').locator('li').first()).toContainText('31 號');
  await expect(tp.getByTestId('ql-recent')).toContainText('31 號');
  // C 也做完一題（全部點選）
  await solve(C.page, 'qf');
  await expect(tp.getByTestId('ql-solved')).toHaveText('2 題');
  await expect(tp.getByTestId('ql-players')).toHaveText(/[1-3]/);
  await shot(tp, '06_大螢幕排行');
  // A 下一題：新的題目，公布收起
  await A.page.getByTestId('ql-next').tap();
  await expect(card(A.page)).toHaveAttribute('data-mode', 'item');
  await expect(A.page.getByTestId('ql-n')).toHaveText('第 2 題');
  // 沒有答案外洩
  for (const s of [A, B, C]) expectNoLeak(s.seen);
  expect(terrors).toEqual([]);
  for (const s of [A, B, C]) expect(s.errors).toEqual([]);
});

test('quad live: red/blue teams compare solved counts on the big screen; pause and end reach the iPads', async ({ browser }) => {
  test.setTimeout(120_000);
  const teacher = await surface(browser, 1920, 1080);
  const tp = teacher.page;
  await teacherLogin(tp);
  const id = await startSession(tp, teacher.context);
  const A = await student(browser, 35);
  const B = await student(browser, 36);
  const C = await student(browser, 37);
  await tp.request.post(`/api/sessions/${id}/control`, { headers: { Origin: baseURL }, data: { action: 'quad-start', types: ['qf'], seconds: 300, team: true } });
  await tp.reload();
  await expect(tp.getByTestId('ql-teams')).toBeVisible();
  for (const s of [A, B, C]) await expect(s.page.getByTestId('ql-team')).toBeVisible();
  const teamOf = async (p: Page) => ((await p.getByTestId('ql-team').textContent()) || '').includes('紅') ? 'red' : 'blue';
  const tA = await teamOf(A.page);
  await solve(A.page, 'qf');
  await expect(tp.getByTestId(`ql-team-${tA}-solved`)).toHaveText('1');
  await expect(tp.getByTestId(`ql-team-${tA}-stars`)).toHaveText('1');
  await shot(tp, '07_大螢幕紅藍分隊');
  await shot(B.page, '08_學生iPad_紅藍分隊');
  // 暫停：學生畫面停住
  await tp.getByTestId('ql-pause').click();
  await expect(B.page.getByTestId('ql-paused')).toBeVisible();
  await tp.getByTestId('ql-resume').click();
  await expect(card(B.page)).toHaveAttribute('data-mode', 'item');
  // 結束：勝負
  await tp.getByTestId('ql-end').click();
  await expect(tp.getByTestId('ql-banner')).toContainText(tA === 'red' ? '紅' : '藍');
  await expect(B.page.getByTestId('ql-over')).toBeVisible();
  for (const s of [A, B, C]) expectNoLeak(s.seen);
});

test('quad live: all five types on one iPad, each solved with its best method (cross diagram included); the reveal names the type', async ({ browser }) => {
  test.setTimeout(150_000);
  const teacher = await surface(browser, 1920, 1080);
  const tp = teacher.page;
  await teacherLogin(tp);
  const id = await startSession(tp, teacher.context);
  const A = await student(browser, 38);
  await tp.request.post(`/api/sessions/${id}/control`, { headers: { Origin: baseURL }, data: { action: 'quad-start', types: ['gcf', 'special', 'cross', 'complete', 'qf'], seconds: 0 } });
  const seenTypes = new Set<string>();
  for (let i = 0; i < 5; i++) {
    await solve(A.page, undefined, { touch: true }); // 每一步的第一格用手指拖
    const text = (await A.page.getByTestId('ql-reveal-type').textContent()) || '';
    seenTypes.add(text.split('最佳做法')[0].replace(/題型：|\s/g, ''));
    await expect(A.page.getByTestId('ql-reveal-star')).toContainText('＋1 ★');
    await A.page.getByTestId('ql-next').tap();
    await expect(A.page.getByTestId('ql-n')).toHaveText(`第 ${i + 2} 題`);
    if (i === 0) await shot(A.page, '10_學生iPad_第2題');
  }
  // 五題一輪：五種題型各一題
  expect([...seenTypes].sort()).toEqual(['乘法公式', '公式解', '十字交乘', '提公因式', '配方法'].sort());
  await expect(A.page.getByTestId('ql-mine-solved')).toHaveText('5');
  await expect(A.page.getByTestId('ql-mine-stars')).toHaveText('5');
  expectNoLeak(A.seen);
  expect(A.errors).toEqual([]);
});
