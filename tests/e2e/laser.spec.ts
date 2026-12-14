// 雷射筆：懸停不顯示（老師回報「一開就一直顯示」）；按住拖曳才有紅點與軌跡；放開後紅點立刻消失、軌跡淡出後畫布全透明。
// 一般版面、專注模式都測；滑鼠與觸控（pointerType touch）都測。
import { test, expect, type BrowserContext, type Page } from '@playwright/test';
import { openAllCourses } from './helpers';
import { mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';

const baseURL = process.env.E2E_BASE_URL || `http://127.0.0.1:${process.env.MCK_PORT || 8787}`;
const LASER_TRAIL_MS = 2500;
const contexts: BrowserContext[] = [];
let sessionId = '';

test.afterEach(async () => {
  if (sessionId && contexts[0]) await contexts[0].request.delete(`/api/sessions/${sessionId}`, { headers: { Origin: baseURL }, data: {} });
  sessionId = '';
  await Promise.all(contexts.splice(0).map((c) => c.close()));
});

async function startClass(page: Page) {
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
}

/** 雷射畫布上不透明的紅色像素數，以及最紅那一點的位置（CSS px，相對於視窗）。 */
function laserPixels(page: Page) {
  return page.locator('.laser-trail').evaluate((cv: HTMLCanvasElement) => {
    const g = cv.getContext('2d')!;
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    // 以透明度加權的重心：軌跡淡完、只剩紅點時就是紅點中心
    let n = 0,
      sw = 0,
      sx = 0,
      sy = 0;
    for (let i = 0; i < d.length; i += 4)
      if (d[i + 3] > 0) {
        n++;
        const a = d[i + 3];
        sw += a;
        sx += a * ((i / 4) % cv.width);
        sy += a * Math.floor(i / 4 / cv.width);
      }
    const r = cv.getBoundingClientRect();
    return { n, x: r.left + ((sx / (sw || 1)) * r.width) / cv.width, y: r.top + ((sy / (sw || 1)) * r.height) / cv.height };
  });
}

async function laserFlow(page: Page, label: string) {
  await page.getByTestId('tool-laser').click();
  // 版面切換（例如進入專注模式）後等投影片區大小穩定再量
  let box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  await expect
    .poll(async () => {
      await page.waitForTimeout(150);
      const next = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
      const same = Math.abs(next.width - box.width) < 0.5 && Math.abs(next.x - box.x) < 0.5;
      box = next;
      return same;
    })
    .toBe(true);
  const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
  // 1) 懸停移動：沒有紅點、沒有軌跡；游標看得到（不是 none）
  for (let i = 0; i <= 10; i++) await page.mouse.move(...at(0.3 + i * 0.03, 0.5));
  await page.waitForTimeout(150);
  expect((await laserPixels(page)).n, `${label}: hover should not draw`).toBe(0);
  expect(await page.getByTestId('whiteboard-canvas').evaluate((c) => getComputedStyle(c).cursor)).not.toBe('none');
  // 2) 按住拖曳：有紅色像素，紅點就在游標位置附近
  await page.mouse.down();
  for (let i = 0; i <= 10; i++) await page.mouse.move(...at(0.3 + i * 0.03, 0.4));
  await page.waitForTimeout(80);
  expect((await laserPixels(page)).n, `${label}: dragging should draw`).toBeGreaterThan(0);
  // 按住不動：軌跡淡完後紅點仍在，而且就在游標底下
  await page.waitForTimeout(LASER_TRAIL_MS + 300);
  const held = await laserPixels(page);
  expect(held.n, `${label}: dot stays while held`).toBeGreaterThan(0);
  const [tx, ty] = at(0.6, 0.4);
  expect(Math.hypot(held.x - tx, held.y - ty), `${label}: dot should be under the pointer`).toBeLessThan(4);
  await mkdir(resolve('artifacts'), { recursive: true });
  await page.screenshot({ path: resolve(`artifacts/laser-${label}-held.png`) });
  // 3) 放開：軌跡淡完後全透明（不留紅點殘影），之後懸停也不再出現
  await page.mouse.up();
  await expect.poll(async () => (await laserPixels(page)).n, { timeout: LASER_TRAIL_MS + 2500 }).toBe(0);
  await page.mouse.move(...at(0.5, 0.6));
  await page.waitForTimeout(150);
  expect((await laserPixels(page)).n).toBe(0);
}

test('laser: hover shows nothing, drag shows the dot under the pointer, release clears (normal and focus layout)', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1 });
  contexts.push(context);
  const page = await context.newPage();
  await startClass(page);
  await laserFlow(page, 'normal');
  // 翻頁（白板重建）後雷射仍正常
  await page.getByTestId('next-slide').click();
  await expect(page.locator('.room-progress span').first()).toHaveText('2');
  await laserFlow(page, 'after-slide');
  await page.getByTestId('stage-focus').click();
  await expect(page.locator('.room-bar')).toBeHidden();
  await laserFlow(page, 'focus');
});

test('laser with touch: finger down draws, lifting clears, quick taps do not connect or stick', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: true });
  contexts.push(context);
  const page = await context.newPage();
  await startClass(page);
  await page.getByTestId('tool-laser').click();
  const canvas = page.getByTestId('whiteboard-canvas');
  const box = (await canvas.boundingBox())!;
  const fire = (steps: { type: string; x: number; y: number }[]) =>
    canvas.evaluate(
      (cv, s) =>
        s.forEach((e) =>
          cv.dispatchEvent(
            new PointerEvent(e.type, { pointerId: 3, pointerType: 'touch', isPrimary: true, bubbles: true, button: e.type === 'pointermove' ? -1 : 0, buttons: e.type === 'pointerup' ? 0 : 1, clientX: e.x, clientY: e.y }),
          ),
        ),
      steps,
    );
  const x0 = box.x + box.width * 0.3,
    y0 = box.y + box.height * 0.5;
  await fire([{ type: 'pointerdown', x: x0, y: y0 }, ...Array.from({ length: 10 }, (_, i) => ({ type: 'pointermove', x: x0 + i * 20, y: y0 }))]);
  await page.waitForTimeout(80);
  expect((await laserPixels(page)).n).toBeGreaterThan(0);
  await fire([{ type: 'pointerup', x: x0 + 180, y: y0 }]);
  // 快速點按三下（不同位置）
  for (let k = 0; k < 3; k++) {
    const x = box.x + box.width * (0.2 + k * 0.2),
      y = box.y + box.height * 0.7;
    await fire([{ type: 'pointerdown', x, y }, { type: 'pointerup', x, y }]);
  }
  await expect.poll(async () => (await laserPixels(page)).n, { timeout: LASER_TRAIL_MS + 2500 }).toBe(0);
});

/** 在白板畫布上送合成的指標事件（座標是畫布寬高的比例）。target: 'window' 表示 pointerup 送到文件上（模擬捕捉失敗）。 */
async function firePointers(page: Page, steps: { type: string; id: number; kind: string; fx: number; fy: number; buttons: number; target?: string; button?: number; primary?: boolean }[]) {
  const canvas = page.getByTestId('whiteboard-canvas');
  const box = (await canvas.boundingBox())!;
  await canvas.evaluate(
    (cv, { s, b }) =>
      s.forEach((e) =>
        (e.target === 'window' ? document.body : cv).dispatchEvent(
          new PointerEvent(e.type, { pointerId: e.id, pointerType: e.kind, isPrimary: e.primary ?? e.id === 1, bubbles: true, button: e.button ?? (e.type === 'pointermove' || e.type === 'pointerleave' ? -1 : 0), buttons: e.buttons, clientX: b.x + b.width * e.fx, clientY: b.y + b.height * e.fy }),
        ),
      ),
    { s: steps, b: box },
  );
}

test('laser edge cases: release frame, second finger, lost pointerup, right button still held', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: true });
  contexts.push(context);
  const page = await context.newPage();
  await startClass(page);
  await page.getByTestId('tool-laser').click();
  const cursor = () => page.getByTestId('whiteboard-canvas').evaluate((c) => (c as HTMLElement).style.cursor);
  const drag = (id: number, kind: string, y: number) =>
    firePointers(page, [{ type: 'pointerdown', id, kind, fx: 0.2, fy: y, buttons: 1 }, ...Array.from({ length: 10 }, (_, i) => ({ type: 'pointermove', id, kind, fx: 0.2 + i * 0.03, fy: y, buttons: 1 }))]);

  // 1) 放開的下一幀：紅點已消失（按住不動時只剩紅點 → 放開後應該全透明），游標恢復
  await drag(1, 'mouse', 0.3);
  expect(await cursor()).toBe('none');
  await page.waitForTimeout(2800); // 軌跡淡完，只剩紅點
  expect((await laserPixels(page)).n).toBeGreaterThan(0);
  await firePointers(page, [{ type: 'pointerup', id: 1, kind: 'mouse', fx: 0.47, fy: 0.3, buttons: 0 }]);
  await page.waitForTimeout(100);
  expect((await laserPixels(page)).n, 'dot gone right after release').toBe(0);
  expect(await cursor()).toBe('crosshair');

  // 2) 第一指按住，第二指點一下離開：第一指的紅點保留
  await drag(5, 'touch', 0.5);
  await firePointers(page, [
    { type: 'pointerdown', id: 6, kind: 'touch', fx: 0.8, fy: 0.8, buttons: 1 },
    { type: 'pointerup', id: 6, kind: 'touch', fx: 0.8, fy: 0.8, buttons: 0 },
    { type: 'pointerleave', id: 6, kind: 'touch', fx: 0.8, fy: 0.8, buttons: 0 },
  ]);
  await page.waitForTimeout(2800);
  expect((await laserPixels(page)).n, 'first finger dot kept').toBeGreaterThan(0);
  // 第一指的 pointerup 送到別的元素（捕捉失敗）：仍然收尾
  await firePointers(page, [{ type: 'pointerup', id: 5, kind: 'touch', fx: 0.47, fy: 0.5, buttons: 0, target: 'window' }]);
  await page.waitForTimeout(100);
  expect((await laserPixels(page)).n, 'lost pointerup still clears').toBe(0);
  expect(await cursor()).toBe('crosshair');

  // 3) 滑鼠左右鍵都按、只放開左鍵（buttons 變成 2）：視為放開，懸停點不畫進軌跡
  await drag(1, 'mouse', 0.7);
  await page.waitForTimeout(2800);
  await firePointers(page, [{ type: 'pointermove', id: 1, kind: 'mouse', fx: 0.9, fy: 0.9, buttons: 2 }]);
  await page.waitForTimeout(100);
  expect((await laserPixels(page)).n, 'left button released clears').toBe(0);
  expect(await cursor()).toBe('crosshair');
});

test('laser: a new primary touch recovers from a fully lost touch end; chorded left-button press starts the laser', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: true });
  contexts.push(context);
  const page = await context.newPage();
  await startClass(page);
  await page.getByTestId('tool-laser').click();
  const cursor = () => page.getByTestId('whiteboard-canvas').evaluate((c) => (c as HTMLElement).style.cursor);
  // 第 1 根手指（id 11）按下拖曳，結束事件完全漏掉
  await firePointers(page, [{ type: 'pointerdown', id: 11, kind: 'touch', primary: true, fx: 0.2, fy: 0.3, buttons: 1 }, ...Array.from({ length: 6 }, (_, i) => ({ type: 'pointermove', id: 11, kind: 'touch', primary: true, fx: 0.2 + i * 0.03, fy: 0.3, buttons: 1 }))]);
  // 下一根手指是新的主要觸點（isPrimary 的新指標）：要能接手
  await firePointers(page, [{ type: 'pointerdown', id: 1, kind: 'touch', fx: 0.6, fy: 0.7, buttons: 1 }]);
  await page.waitForTimeout(2800); // 舊軌跡淡完
  const held = await laserPixels(page);
  expect(held.n, 'new primary touch draws').toBeGreaterThan(0);
  const box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  expect(Math.hypot(held.x - (box.x + box.width * 0.6), held.y - (box.y + box.height * 0.7)), 'only the new finger dot remains').toBeLessThan(4);
  await firePointers(page, [{ type: 'pointerup', id: 1, kind: 'touch', fx: 0.6, fy: 0.7, buttons: 0 }]);
  await page.waitForTimeout(100);
  expect((await laserPixels(page)).n).toBe(0);

  // 先按右鍵（buttons 2，沒有雷射），再按左鍵（只送 pointermove，buttons 3）→ 開始一筆；放開左鍵 → 結束
  await firePointers(page, [{ type: 'pointermove', id: 1, kind: 'mouse', fx: 0.3, fy: 0.5, buttons: 2 }]);
  await page.waitForTimeout(80);
  expect((await laserPixels(page)).n).toBe(0);
  // 主鍵由放開變按下的那個 pointermove，瀏覽器會帶 button 0；之後的拖曳是 -1
  await firePointers(page, [{ type: 'pointermove', id: 1, kind: 'mouse', fx: 0.32, fy: 0.5, buttons: 3, button: 0 }, { type: 'pointermove', id: 1, kind: 'mouse', fx: 0.36, fy: 0.5, buttons: 3 }]);
  await page.waitForTimeout(80);
  expect((await laserPixels(page)).n, 'chorded press draws').toBeGreaterThan(0);
  expect(await cursor()).toBe('none');
  await firePointers(page, [{ type: 'pointermove', id: 1, kind: 'mouse', fx: 0.4, fy: 0.5, buttons: 2 }]);
  await expect.poll(async () => (await laserPixels(page)).n, { timeout: 5000 }).toBe(0);
  expect(await cursor()).toBe('crosshair');
});

test('laser and pen: a finger does not steal an active pen; a plain drag move does not restart the laser after a tool switch', async ({ browser }) => {
  const context = await browser.newContext({ baseURL, viewport: { width: 1366, height: 768 }, deviceScaleFactor: 1, hasTouch: true });
  contexts.push(context);
  const page = await context.newPage();
  await startClass(page);
  await page.getByTestId('tool-laser').click();
  // 觸控筆按住畫雷射，第一根手指（也是主要指標）碰一下：紅點仍跟著筆
  await firePointers(page, [{ type: 'pointerdown', id: 21, kind: 'pen', primary: true, fx: 0.2, fy: 0.4, buttons: 1 }, { type: 'pointermove', id: 21, kind: 'pen', primary: true, fx: 0.3, fy: 0.4, buttons: 1 }]);
  await firePointers(page, [{ type: 'pointerdown', id: 22, kind: 'touch', primary: true, fx: 0.8, fy: 0.8, buttons: 1 }, { type: 'pointermove', id: 22, kind: 'touch', primary: true, fx: 0.82, fy: 0.8, buttons: 1 }]);
  await firePointers(page, [{ type: 'pointermove', id: 21, kind: 'pen', primary: true, fx: 0.4, fy: 0.4, buttons: 1 }]);
  await page.waitForTimeout(2800);
  const held = await laserPixels(page);
  const box = (await page.getByTestId('whiteboard-canvas').boundingBox())!;
  expect(held.n).toBeGreaterThan(0);
  expect(Math.hypot(held.x - (box.x + box.width * 0.4), held.y - (box.y + box.height * 0.4)), 'dot stays with the pen').toBeLessThan(4);
  // 筆尖還沒抬起就換到畫筆再換回雷射：之後的一般拖曳事件（button -1）不會重新啟動雷射
  await page.getByTestId('tool-pen').click();
  await page.getByTestId('tool-laser').click();
  await firePointers(page, [{ type: 'pointermove', id: 21, kind: 'pen', primary: true, fx: 0.5, fy: 0.4, buttons: 1 }]);
  await page.waitForTimeout(100);
  expect((await laserPixels(page)).n, 'no restart from a plain move').toBe(0);
  expect(await page.getByTestId('whiteboard-canvas').evaluate((c) => (c as HTMLElement).style.cursor)).toBe('crosshair');
});
