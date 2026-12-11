// 紅藍魔王對決・實機試玩（遊戲性分析用，平常不跑）：PVP_PLAYTEST=1 才跑。
// 一場 18 人（每隊 9 人）：每隊 1 位「看得到畫面」的同學（iPad／手機，真的點按鈕）＋8 位機器人同學（各自登入、打 API、
// 依策略選招、依程度答對）；老師大螢幕全程開著。每場量：同步延遲（號令發光、突發事件出現、作答回饋）、血量曲線、換手、
// 排行榜；每分鐘截一張大螢幕。結果寫到 PVP_SHOTS/playtest-*.json，報告見 docs/PLAYTEST-2026-12-11-raid-pvp.md。
// 用法：PVP_PLAYTEST=1 PVP_GAMES=1,2 MCK_PORT=8851 npx playwright test tests/e2e/raid-pvp-playtest.spec.ts --trace off
import { test, expect, request as pwRequest, type APIRequestContext, type Browser, type BrowserContext, type Page } from '@playwright/test';
import { openAllCourses } from './helpers';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';

test.skip(!process.env.PVP_PLAYTEST, 'PVP_PLAYTEST=1 才跑');
const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const shots = resolve(process.env.PVP_SHOTS || 'artifacts/screenshots/raid-pvp', 'playtest');
const SCALE = Number(process.env.PVP_THINK || 0.6);
const contexts: BrowserContext[] = [];
const apis: APIRequestContext[] = [];
test.afterAll(async () => {
  await Promise.all(contexts.splice(0).map((c) => c.close()));
  await Promise.all(apis.splice(0).map((c) => c.dispose()));
});

type Kind = 'attack' | 'shield' | 'ultimate';
type Team = 'red' | 'blue';
type Level = 'weak' | 'mid' | 'strong';
const ACC: Record<Level, Record<Kind, number>> = {
  weak: { attack: 0.65, shield: 0.5, ultimate: 0.3 },
  mid: { attack: 0.85, shield: 0.75, ultimate: 0.55 },
  strong: { attack: 0.95, shield: 0.9, ultimate: 0.8 },
};
const TIME: Record<Kind, [number, number]> = { attack: [12, 25], shield: [18, 32], ultimate: [30, 60] };
const ROLE_OF: Record<Kind, string> = { attack: 'archer', shield: 'guard', ultimate: 'caster' };
const COMFORT: Record<Level, Kind> = { weak: 'attack', mid: 'shield', strong: 'ultimate' };
const KINDS: Kind[] = ['attack', 'shield', 'ultimate'];
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type V = any;
type Strategy = { name: string; pick: (v: V, level: Level, i: number) => Kind; captain: boolean; follow: number };
const other = (t: Team): Team => (t === 'red' ? 'blue' : 'red');
const STRATS: Record<string, Strategy> = {
  counter: {
    name: '看陣型反制＋聽隊長號令',
    captain: true,
    follow: 0.5,
    pick: (v) => {
      const me = v.pvp.state.side[v.pvp.mine.team],
        foe = v.pvp.state.side[other(v.pvp.mine.team)];
      if ((foe.ultAt !== null || foe.ult >= 70) && me.shield < 6000) return Math.random() < 0.7 ? 'shield' : 'attack';
      if (foe.shield >= 6000) return Math.random() < 0.7 ? 'ultimate' : 'shield';
      return KINDS[Math.floor(Math.random() * 3)];
    },
  },
  ult: { name: '大招流（程度弱的普攻、其他人大招）', captain: false, follow: 0, pick: (_v, level) => (level === 'weak' ? 'attack' : 'ultimate') },
  balanced: { name: '固定三類平均（每人固定一類）', captain: false, follow: 0, pick: (_v, _l, i) => KINDS[i % 3] },
  attack: { name: '只做普攻', captain: false, follow: 0, pick: () => 'attack' },
  comfort: { name: '各做擅長題型＋聽隊長號令', captain: true, follow: 0.5, pick: (_v, level) => COMFORT[level] },
};
const GAMES: Record<string, { red: string; blue: string }> = {
  '1': { red: 'counter', blue: 'ult' },
  '2': { red: 'balanced', blue: 'attack' },
  '3': { red: 'comfort', blue: 'counter' },
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const levelOf = (i: number, n: number): Level => (i / n < 0.3 ? 'weak' : i / n < 0.75 ? 'mid' : 'strong');

type Item = { id: string; options: string[]; answer: number };
async function bankAnswers() {
  const bank = JSON.parse(await readFile('content/raids/g8-2-2d.json', 'utf8')) as { pools: Record<string, Item[]> };
  return new Map(Object.values(bank.pools).flat().map((x) => [x.id, x.options[x.answer]]));
}
async function surface(browser: Browser, width: number, height: number, touch = false) {
  const context = await browser.newContext({ baseURL, viewport: { width, height }, hasTouch: touch, deviceScaleFactor: 1 });
  contexts.push(context);
  return { context, page: await context.newPage() };
}
const headers = { Origin: baseURL };

interface Log {
  game: string;
  red: string;
  blue: string;
  /** 每 5 秒：[對戰時間秒, 紅血, 藍血, 紅護盾秒, 藍護盾秒, 紅大招%, 藍大招%] */
  hp: number[][];
  /** 同步延遲（毫秒）。 */
  orderGlow: number[];
  surgeSeen: number[];
  answerFlash: number[];
  apiMs: number[];
  errors: Record<string, number>;
  picks: Record<Team, Record<Kind, number>>;
  orders: Record<Team, number>;
  result?: unknown;
}

test.describe.configure({ mode: 'serial' });
for (const g of (process.env.PVP_GAMES || '1,2').split(',')) {
  test(`playtest game ${g}: ${GAMES[g].red} vs ${GAMES[g].blue}`, async ({ browser }) => {
    test.setTimeout(15 * 60_000);
    await mkdir(shots, { recursive: true });
    const answers = await bankAnswers();
    const spec = GAMES[g];
    const log: Log = { game: g, red: STRATS[spec.red].name, blue: STRATS[spec.blue].name, hp: [], orderGlow: [], surgeSeen: [], answerFlash: [], apiMs: [], errors: {}, picks: { red: { attack: 0, shield: 0, ultimate: 0 }, blue: { attack: 0, shield: 0, ultimate: 0 } }, orders: { red: 0, blue: 0 } };
    const err = (k: string) => (log.errors[k] = (log.errors[k] || 0) + 1);

    // 老師開課
    const teacher = await surface(browser, 1440, 900);
    const tp = teacher.page;
    await tp.goto('/');
    await tp.getByLabel('帳號').fill('teacher');
    await tp.getByLabel('密碼').fill('11235813');
    await tp.locator('#login-form').getByRole('button', { name: '登入' }).click();
    await openAllCourses(tp);
    const cl = (await (await tp.request.get('/api/dashboard')).json()).classes.find((c: { code: string }) => c.code === 'DEMO801');
    await tp.request.patch(`/api/classes/${cl.id}`, { headers, data: { requireCode: false } });
    await tp.getByTestId('lesson-card').filter({ hasText: '乘法公式與根式' }).getByRole('button', { name: '開始上課' }).click();
    await tp.locator('#start-form select').selectOption('demo-class');
    await tp.locator('#start-form').getByRole('button', { name: '開始上課' }).click();
    await expect(tp.getByTestId('session-slide')).toBeVisible();
    const sessionId = tp.url().split('/session/')[1];
    const path = `/api/sessions/${sessionId}`;

    // 看得到畫面的兩位同學（iPad、手機）＋16 位機器人（座號錯開，每場不同）
    const base = Number(g) * 0;
    const seats = Array.from({ length: 18 }, (_, i) => base + i + 1);
    const visible: { seat: number; page: Page }[] = [];
    for (const [seat, w, h] of [
      [seats[0], 1080, 810],
      [seats[1], 390, 844],
    ] as const) {
      const s = await surface(browser, w, h, true);
      await s.page.goto('/#/student');
      await s.page.getByLabel('座號').fill(String(seat));
      await s.page.locator('#login-form').getByRole('button', { name: '登入' }).click();
      await expect(s.page.getByTestId('session-slide')).toBeVisible();
      visible.push({ seat, page: s.page });
    }
    const bots: { seat: number; api: APIRequestContext }[] = [];
    for (const seat of seats.slice(2)) {
      const api = await pwRequest.newContext({ baseURL });
      apis.push(api);
      const r = await api.post('/api/login', { headers, data: { role: 'student', classCode: 'DEMO801', seat } });
      expect(r.ok()).toBeTruthy();
      bots.push({ seat, api });
      // 進教室（大螢幕的上線名單才有這位同學，開戰時才會分隊）
      await api.get(`/api/sessions/${sessionId}`);
    }

    // 開戰
    await tp.locator('.slide-dots button').last().click();
    await tp.getByTestId('raid-mode-pvp').click();
    await tp.locator('#pvp-seconds').selectOption('300');
    await tp.getByTestId('pvp-start').click();
    await expect(tp.getByTestId('pvp-board')).toBeVisible();
    const v0 = await (await tp.request.get(path)).json();
    const runId = v0.pvp.run.id as string;
    // 沒分到隊的（上線名單沒有）：第一次操作時伺服器會分到人少的一隊
    for (const b of bots) if (!v0.pvp.run.teams[String(b.seat)]) await b.api.post(`${path}/pvp`, { headers, data: { runId, op: 'role', role: 'archer' } });
    const teams = (await (await tp.request.get(path)).json()).pvp.run.teams as Record<string, Team>;
    const late = bots.filter((b) => !v0.pvp.run.teams[String(b.seat)]).length;
    if (late) console.log(`開戰時不在名單上、之後才分隊的機器人：${late} 位`);
    const teamSeats = (t: Team) => seats.filter((s) => teams[String(s)] === t);
    const levelOfSeat = (seat: number) => {
      const t = teams[String(seat)];
      const list = teamSeats(t);
      return levelOf(list.indexOf(seat), list.length);
    };
    const stratOf = (seat: number) => STRATS[spec[teams[String(seat)]] as 'red' | 'blue'];
    let over = false;

    const post = async (api: APIRequestContext, data: Record<string, unknown>) => {
      const t0 = Date.now();
      const r = await api.post(`${path}/pvp`, { headers, data: { runId, ...data } });
      log.apiMs.push(Date.now() - t0);
      const body = await r.json().catch(() => ({}));
      if (!r.ok()) err(`${r.status()} ${String(body.error || '').slice(0, 24)}`);
      return { ok: r.ok(), status: r.status(), body };
    };
    const botLoop = async (b: { seat: number; api: APIRequestContext }) => {
      const team = teams[String(b.seat)];
      const st = stratOf(b.seat);
      const level = levelOfSeat(b.seat);
      const idx = teamSeats(team).indexOf(b.seat);
      await post(b.api, { op: 'role', role: ROLE_OF[st.pick({ pvp: { state: { side: { red: {}, blue: {} } }, mine: { team } } }, level, idx)] || 'archer' });
      let lastOrder = 0;
      while (!over) {
        const v: V = await (await b.api.get(path)).json();
        const pv = v.pvp;
        if (!pv || pv.run.id !== runId || pv.run.endedAt || pv.state.result) break;
        const now = pv.state.t as number;
        if (now < 0) {
          await sleep(500);
          continue;
        }
        // 隊長（會下令的策略）：每 20 秒看一次
        if (st.captain && pv.mine.captain && Date.now() - lastOrder > 20_000 && !pv.state.surge?.cur) {
          const me = pv.state.side[team],
            foe = pv.state.side[other(team)];
          const k: Kind | null = (foe.ultAt !== null || foe.ult >= 70) && me.shield < 5000 ? 'shield' : foe.shield >= 8000 ? 'ultimate' : foe.shield === 0 && me.shield >= 5000 ? 'attack' : null;
          if (k) {
            const r = await post(b.api, { op: 'order', kind: k });
            if (r.ok) log.orders[team]++;
            lastOrder = Date.now();
          }
        }
        const sg = pv.state.surge?.cur;
        // 做完 2 題：一半的機器人繼續做加分題，另一半等結算
        if (sg && (sg.by?.[String(b.seat)]?.n || 0) >= 2 && b.seat % 2 === 0) {
          await sleep(1500);
          continue;
        }
        if (pv.mine.lockUntil && pv.mine.lockUntil > Date.now()) {
          await sleep(pv.mine.lockUntil - Date.now() + 100);
          continue;
        }
        const order = st.captain && pv.state.side[team].order && Math.random() < st.follow ? (pv.state.side[team].order as Kind) : null;
        const kind: Kind = sg ? sg.kind : order || st.pick(v, level, idx);
        const d = await post(b.api, { op: 'draw', kind });
        if (!d.ok) {
          await sleep(1000);
          continue;
        }
        const q = d.body.question as { id: string; options: string[]; tok?: number };
        const [x, y] = TIME[kind];
        await sleep((x + Math.random() * (y - x)) * 1000 * SCALE * (level === 'weak' ? 1.25 : 1));
        if (over) break;
        const right = Math.random() < ACC[level][kind];
        const k = q.options.indexOf(answers.get(q.id)!);
        const a = await post(b.api, { op: 'answer', choice: right ? k : (k + 1) % q.options.length, q: q.id, tok: q.tok });
        if (a.ok && !sg) log.picks[team][kind]++;
        await sleep(right ? 1500 : 500);
      }
    };

    // 看得到畫面的同學：真的點按鈕；量號令發光、突發事件出現、作答回饋的延遲
    const pageLoop = async (p: { seat: number; page: Page }) => {
      const page = p.page;
      const tab = page.locator('.phone-tabs [data-tab="answer"]');
      if (await tab.isVisible()) await tab.click();
      const level = levelOfSeat(p.seat);
      const st = stratOf(p.seat);
      const team = teams[String(p.seat)];
      const idx = teamSeats(team).indexOf(p.seat);
      await page.getByTestId(`pvp-role-${ROLE_OF[COMFORT[level]]}`).click();
      let n = 0;
      while (!over) {
        try {
          if (await page.getByTestId('pvp-my-result').isVisible()) break;
          const v: V = await (await page.request.get(path)).json();
          const sg = v.pvp?.state?.surge?.cur;
          if (sg && (sg.by?.[String(p.seat)]?.n || 0) >= 2) {
            await sleep(1500);
            continue;
          }
          const ordered = page.locator('.pvp-move.ordered');
          const kind: Kind = sg ? sg.kind : (await ordered.count()) && Math.random() < 0.5 ? ((await ordered.first().getAttribute('data-kind')) as Kind) : st.pick(v, level, idx);
          const btn = page.getByTestId(`pvp-move-${kind}`);
          await expect(btn).toBeEnabled({ timeout: 8000 });
          await btn.click();
          await expect(page.getByTestId('pvp-option-0')).toBeVisible({ timeout: 8000 });
          const [x, y] = TIME[kind];
          await sleep((x + Math.random() * (y - x)) * 1000 * SCALE);
          const v2: V = await (await page.request.get(path)).json();
          const q = v2.pvp.mine.question;
          if (!q) continue;
          const k = q.options.indexOf(answers.get(q.id)!);
          const right = Math.random() < ACC[level][kind];
          const t0 = Date.now();
          await page.getByTestId(`pvp-option-${right ? k : (k + 1) % q.options.length}`).click();
          await expect(page.getByTestId('pvp-flash')).toBeVisible({ timeout: 8000 });
          log.answerFlash.push(Date.now() - t0);
          if (++n % 4 === 1) await page.screenshot({ path: resolve(shots, `g${g}-student-${p.seat}-${n}.png`) });
          await sleep(right ? 1500 : 5000);
        } catch (e) {
          err(`page ${String((e as Error).message).split('\n')[0].slice(0, 40)}`);
          await sleep(1000);
        }
      }
    };

    // 量號令發光：大螢幕上看到對方的隊長號令後，看得到畫面的隊友多久按鈕發光
    const watch = async () => {
      let seenOrder: Record<Team, number | null> = { red: null, blue: null };
      let seenSurge: number | null = null;
      let minute = 0;
      const t0 = Date.now();
      while (!over) {
        const v: V = await (await tp.request.get(path)).json();
        const s = v.pvp?.state;
        if (!s) break;
        if (s.t >= 0 && log.hp.length * 5000 <= s.t) log.hp.push([Math.round(s.t / 1000), Math.round(s.side.red.hp), Math.round(s.side.blue.hp), Math.round(s.side.red.shield / 1000), Math.round(s.side.blue.shield / 1000), Math.round(s.side.red.ult), Math.round(s.side.blue.ult)]);
        for (const team of ['red', 'blue'] as Team[]) {
          const order = s.side[team].order;
          if (order && s.side[team].orderAt !== seenOrder[team]) {
            seenOrder[team] = s.side[team].orderAt;
            const mate = visible.find((x) => teams[String(x.seat)] === team);
            if (mate) {
              const tStart = Date.now();
              void expect(mate.page.locator(`[data-testid="pvp-move-${order}"].ordered`))
                .toBeVisible({ timeout: 10_000 })
                .then(() => log.orderGlow.push(Date.now() - tStart))
                .catch(() => err('order glow not seen'));
            }
          }
        }
        if (s.surge?.cur && s.surge.cur.at !== seenSurge) {
          seenSurge = s.surge.cur.at;
          for (const x of visible) {
            const tStart = Date.now();
            void expect(x.page.getByTestId('pvp-surge-banner').or(x.page.getByTestId('pvp-surge-done')))
              .toBeVisible({ timeout: 10_000 })
              .then(() => log.surgeSeen.push(Date.now() - tStart))
              .catch(() => err('surge banner not seen'));
          }
          await tp.screenshot({ path: resolve(shots, `g${g}-board-surge-${s.surge.cur.i}.png`) });
        }
        if (Date.now() - t0 >= minute * 60_000) {
          await tp.screenshot({ path: resolve(shots, `g${g}-board-${minute}m.png`) });
          minute++;
        }
        if (s.result || v.pvp.run.endedAt) {
          over = true;
          break;
        }
        await sleep(1000);
      }
    };
    await Promise.all([watch(), ...bots.map(botLoop), ...visible.map(pageLoop)]);
    over = true;
    await expect(tp.getByTestId('pvp-result')).toBeVisible({ timeout: 20_000 });
    await tp.screenshot({ path: resolve(shots, `g${g}-result.png`) });
    for (const x of visible) {
      await expect(x.page.getByTestId('pvp-my-result')).toBeVisible({ timeout: 20_000 });
      await x.page.screenshot({ path: resolve(shots, `g${g}-student-${x.seat}-result.png`) });
    }
    const end: V = await (await tp.request.get(path)).json();
    const s = end.pvp.state;
    log.result = {
      result: s.result,
      leadSwaps: s.leadSwaps,
      hp: { red: Math.round(s.side.red.hp), blue: Math.round(s.side.blue.hp) },
      endAt: s.endAt,
      surge: (s.surge?.done || []).map((d: V) => ({ kind: d.kind, acc: d.acc, win: d.win, heal: d.heal })),
      tally: s.tally,
      ranks: end.pvp.ranks,
    };
    await writeFile(resolve(shots, `playtest-${g}.json`), JSON.stringify(log, null, 1));
    await tp.request.delete(path, { headers, data: {} });
  });
}
