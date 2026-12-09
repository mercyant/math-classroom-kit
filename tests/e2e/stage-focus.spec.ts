// 老師「專注」簡報模式：隱藏頂列與右側面板、簡報放到最大；翻頁列與白板工具保留，能翻頁、能畫，按「離開」恢復。
// headless 下 requestFullscreen 可能失敗（程式有 catch），測試不依賴真正的全螢幕。
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { openAllCourses } from './helpers';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const contexts: BrowserContext[] = [];
let sessionId = '';

test.afterEach(async () => {
  if (sessionId && contexts[0]) await contexts[0].request.delete(`/api/sessions/${sessionId}`, { headers: { Origin: baseURL }, data: {} });
  sessionId = '';
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

async function startClass(width: number, height: number): Promise<Page> {
  const context = await browser_.newContext({ baseURL, viewport: { width, height }, deviceScaleFactor: 1 });
  contexts.push(context);
  const page = await context.newPage();
  await page.goto('/');
  await page.getByLabel('帳號').fill('teacher');
  await page.getByLabel('密碼').fill('11235813');
  await page.locator('#login-form').getByRole('button', { name: '登入' }).click();
  await openAllCourses(page);
  await page.getByTestId('lesson-card').filter({ hasText: '根式的乘除' }).getByRole('button', { name: '開始上課' }).click();
  await page.locator('#start-form select').selectOption('demo-class');
  await page.locator('#start-form').getByRole('button', { name: '開始上課' }).click();
  await expect(page.getByTestId('session-slide')).toBeVisible();
  sessionId = page.url().split('/session/')[1];
  return page;
}
let browser_: import('@playwright/test').Browser;
test.beforeEach(({ browser }) => {
  browser_ = browser;
});

/** 白板工具列、翻頁列尾端的專注工具都在畫面內、彼此不重疊。 */
async function expectNavFits(page: Page) {
  const nav = (await page.locator('.slide-nav').boundingBox())!;
  const vw = page.viewportSize()!.width;
  expect(nav.x).toBeGreaterThanOrEqual(0);
  expect(nav.x + nav.width).toBeLessThanOrEqual(vw + 1);
  const boxes = await page.locator('.slide-nav button:visible').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    }),
  );
  for (const b of boxes) {
    expect(b.l).toBeGreaterThanOrEqual(-1);
    expect(b.r).toBeLessThanOrEqual(vw + 1);
  }
  // 白板工具與專注工具（不含頁碼點點）不可重疊
  const tools = await page.locator('.teaching-toolbar button:visible, .focus-tools button:visible, .slide-nav > button:visible').evaluateAll((els) =>
    els.map((e) => {
      const r = e.getBoundingClientRect();
      return { l: r.left, r: r.right, t: r.top, b: r.bottom };
    }),
  );
  for (let i = 0; i < tools.length; i++)
    for (let j = i + 1; j < tools.length; j++) {
      const a = tools[i],
        c = tools[j];
      const overlap = Math.min(a.r, c.r) - Math.max(a.l, c.l) > 1 && Math.min(a.b, c.b) - Math.max(a.t, c.t) > 1;
      expect(overlap, `toolbar buttons ${i} and ${j} overlap`).toBe(false);
    }
}

test('teacher stage-focus hides top bar and panel, keeps slide nav and whiteboard tools', async () => {
  const page = await startClass(1366, 768);
  await mkdir(resolve('artifacts'), { recursive: true });
  await page.screenshot({ path: resolve('artifacts/stage-focus-normal.png') });
  const normalStage = (await page.getByTestId('session-slide').boundingBox())!;

  await page.getByTestId('stage-focus').click();
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  await expect(page.locator('.room-bar')).toBeHidden();
  await expect(page.locator('.panel-col')).toBeHidden();
  await expect(page.getByTestId('tool-pen')).toBeVisible();
  await expect(page.getByTestId('next-slide')).toBeEnabled();
  await expect(page.getByTestId('stage-focus-exit')).toBeVisible();
  const focusStage = (await page.getByTestId('session-slide').boundingBox())!;
  expect(focusStage.width).toBeGreaterThan(normalStage.width);
  await expectNavFits(page);
  await page.screenshot({ path: resolve('artifacts/stage-focus-on.png') });

  // 翻頁後仍在專注模式（renderSession 重畫不會掉回一般版面）
  await expect(page.locator('.focus-page')).toHaveText(/^1\//);
  await page.getByTestId('next-slide').click();
  await expect(page.locator('.focus-page')).toHaveText(/^2\//);
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  await expect(page.locator('.room-bar')).toBeHidden();

  // 畫筆在簡報上畫一筆，伺服器收到這一筆
  await page.getByTestId('tool-pen').click();
  const box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  await page.mouse.move(box.x + box.width * 0.3, box.y + box.height * 0.4);
  await page.mouse.down();
  for (let i = 1; i <= 10; i++) await page.mouse.move(box.x + box.width * (0.3 + i * 0.02), box.y + box.height * 0.4);
  await page.mouse.up();
  await expect
    .poll(async () => {
      const v = await (await page.request.get(`/api/sessions/${sessionId}`)).json();
      return Object.values((v.whiteboard ?? {}) as Record<string, unknown[]>).flat().length;
    })
    .toBeGreaterThanOrEqual(1);
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);

  // 離開專注：頂列與面板恢復
  await page.getByTestId('stage-focus-exit').click();
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  await expect(page.locator('.room-bar')).toBeVisible();
  await expect(page.locator('.panel-col')).toBeVisible();
  await expect(page.locator('.focus-tools')).toBeHidden();

  // Esc 也能離開
  await page.getByTestId('stage-focus').click();
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  await page.keyboard.press('Escape');
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  await expect(page.locator('.room-bar')).toBeVisible();
});

test('stage-focus toolbar fits on a 1024px-wide screen', async () => {
  const page = await startClass(1024, 768);
  await page.getByTestId('stage-focus').click();
  await expect(page.locator('.room-bar')).toBeHidden();
  await expectNavFits(page);
  await page.screenshot({ path: resolve('artifacts/stage-focus-1024.png') });
});

test('stage-focus on a narrow window keeps the page dots usable', async () => {
  const page = await startClass(600, 800);
  await page.getByTestId('stage-focus').click();
  await expect(page.locator('.room-bar')).toBeHidden();
  await expectNavFits(page);
  expect((await page.locator('.slide-dots').boundingBox())!.width).toBeGreaterThan(200);
  await page.locator('.slide-dots button').nth(2).click();
  await expect(page.locator('.focus-page')).toHaveText(/^3\//);
  await page.screenshot({ path: resolve('artifacts/stage-focus-600.png') });
});

test('stage-focus belongs to one session and is not reopened from a stale screen', async () => {
  const page = await startClass(1366, 768);
  const first = sessionId;
  await page.getByTestId('stage-focus').click();
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  // 同一堂課切到大屏：保留
  await page.evaluate((id) => (location.hash = `#/screen/${id}`), first);
  await expect(page.getByTestId('session-slide')).toBeVisible();
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  // 換到別的路由：關閉；從舊畫面按鈕（路由已不在這堂課）也打不開
  await page.evaluate(() => {
    // app 自己的 hashchange 先跑（已把路由改成 dashboard、正在等存檔），舊課堂畫面還在時按「專注」
    window.addEventListener('hashchange', () => document.querySelector<HTMLElement>('[data-action="stage-focus"]')?.click(), { once: true });
    location.hash = '#/dashboard';
  });
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  await page.evaluate((id) => (location.hash = `#/session/${id}`), first);
  await expect(page.getByTestId('session-slide')).toBeVisible();
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  await expect(page.locator('.room-bar')).toBeVisible();
});

/** 把 Fullscreen API 換成可以手動控制完成時機的假版本，重現「請求／退出還沒完成就切換」的競態。 */
async function startClassWithFakeFullscreen() {
  const page = await startClass(1366, 768);
  await page.evaluate(() => {
    const w = window as unknown as { fs: { el: Element | null; pending: (() => void)[]; late: (() => void)[]; lateEvents: boolean; requests: number; exits: number } };
    w.fs = { el: null, pending: [], late: [], lateEvents: false, requests: 0, exits: 0 };
    Object.defineProperty(document, 'fullscreenElement', { configurable: true, get: () => w.fs.el });
    document.documentElement.requestFullscreen = () =>
      new Promise<void>((res) => {
        w.fs.requests++;
        w.fs.pending.push(() => {
          w.fs.el = document.documentElement;
          document.dispatchEvent(new Event('fullscreenchange'));
          res();
        });
      });
    document.exitFullscreen = () =>
      new Promise<void>((res) => {
        w.fs.exits++;
        w.fs.pending.push(() => {
          w.fs.el = null;
          // lateEvents：Promise 先完成，fullscreenchange 之後才手動送（重現舊事件晚到）
          if (w.fs.lateEvents) w.fs.late.push(() => document.dispatchEvent(new Event('fullscreenchange')));
          else document.dispatchEvent(new Event('fullscreenchange'));
          res();
        });
      });
  });
  const settle = () =>
    page.evaluate(async () => {
      const w = window as unknown as { fs: { pending: (() => void)[] } };
      for (let i = 0; i < 10; i++) {
        await new Promise((r) => setTimeout(r, 20));
        w.fs.pending.splice(0).forEach((f) => f());
      }
    });
  const state = () => page.evaluate(() => (window as unknown as { fs: { el: Element | null; requests: number; exits: number } }).fs).then((f) => ({ full: !!f.el, requests: f.requests, exits: f.exits }));
  return { page, settle, state };
}

test('fullscreen: leaving before the request finishes still exits fullscreen', async () => {
  const { page, settle, state } = await startClassWithFakeFullscreen();
  await page.getByTestId('stage-focus').click();
  await page.getByTestId('stage-focus-exit').click(); // 請求還沒完成就離開
  await settle();
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  expect(await state()).toEqual({ full: false, requests: 1, exits: 1 });
});

test('fullscreen: reopening before the exit finishes keeps the new focus', async () => {
  const { page, settle, state } = await startClassWithFakeFullscreen();
  await page.getByTestId('stage-focus').click();
  await settle();
  expect((await state()).full).toBe(true);
  await page.getByTestId('stage-focus-exit').click(); // 退出還沒完成
  await page.getByTestId('stage-focus').click(); // 馬上又打開
  await settle();
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  expect(await state()).toEqual({ full: true, requests: 2, exits: 1 });
  // 之後老師按 Esc（瀏覽器退出全螢幕）：一併離開專注
  await page.evaluate(() => {
    const w = window as unknown as { fs: { el: Element | null } };
    w.fs.el = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
});

test('fullscreen: a stale exit event that arrives after re-entering does not swallow the next Esc', async () => {
  const { page, settle, state } = await startClassWithFakeFullscreen();
  await page.getByTestId('stage-focus').click();
  await settle();
  await page.evaluate(() => ((window as unknown as { fs: { lateEvents: boolean } }).fs.lateEvents = true));
  await page.getByTestId('stage-focus-exit').click();
  await page.getByTestId('stage-focus').click();
  await settle();
  expect(await state()).toEqual({ full: true, requests: 2, exits: 1 });
  // 舊的退出事件現在才到：已經重新在全螢幕，不能關掉專注
  await page.evaluate(() => (window as unknown as { fs: { late: (() => void)[] } }).fs.late.splice(0).forEach((f) => f()));
  await expect(page.locator('#app')).toHaveClass(/\bstage-focus\b/);
  // 之後老師真的按 Esc：專注一併關閉
  await page.evaluate(() => {
    const w = window as unknown as { fs: { el: Element | null } };
    w.fs.el = null;
    document.dispatchEvent(new Event('fullscreenchange'));
  });
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
});

test('fullscreen: the teacher own fullscreen (button pressed first) is not closed when leaving focus', async () => {
  const { page, settle, state } = await startClassWithFakeFullscreen();
  await page.locator('[data-action="fullscreen"]').click(); // 老師自己的全螢幕，請求還沒完成
  await page.getByTestId('stage-focus').click();
  await settle();
  expect(await state()).toEqual({ full: true, requests: 1, exits: 0 });
  await page.getByTestId('stage-focus-exit').click();
  await settle();
  await expect(page.locator('#app')).not.toHaveClass(/\bstage-focus\b/);
  expect(await state()).toEqual({ full: true, requests: 1, exits: 0 });
});
