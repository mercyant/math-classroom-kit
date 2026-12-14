import type { Point, Stroke } from '../shared/types';
export type Tool = 'cursor' | 'pen' | 'erase' | 'laser' | 'spot';
/** 雷射筆軌跡停留的時間（毫秒）：移動時留下一道逐漸淡出的紅光。 */
const LASER_TRAIL_MS = 2500;
export class Whiteboard {
  tool: Tool = 'cursor';
  color = '#dc795d';
  width = 4;
  strokes: Stroke[];
  private redoStack: Stroke[][] = [];
  private undoStack: Stroke[][] = [];
  private active: Stroke | null = null;
  private pointerId: number | null = null;
  private pointerKind = ''; // 按住中的指標類型（mouse／pen／touch）
  private canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private resize: ResizeObserver;
  private effect: HTMLDivElement;
  private laser: HTMLCanvasElement;
  /** 雷射筆軌跡；s 是第幾筆（筆抬起再放下就是新的一筆，兩筆之間不連線）。 */
  private trail: { x: number; y: number; t: number; s: number }[] = [];
  private trailStroke = 0;
  private tip: { x: number; y: number } | null = null; // 雷射筆目前位置（只有按住時顯示紅點，抬起就消失）
  private raf = 0;
  private timer?: ReturnType<typeof setTimeout>;
  private pending = false;
  private inFlight = 0;
  private sending: Promise<void> = Promise.resolve();
  constructor(
    private stage: HTMLElement,
    initial: Stroke[],
    private save: (strokes: Stroke[]) => Promise<void>,
    private error: (message: string) => void,
  ) {
    this.strokes = structuredClone(initial);
    this.canvas = document.createElement('canvas');
    this.canvas.className = 'whiteboard';
    this.canvas.dataset.testid = 'whiteboard-canvas';
    this.canvas.setAttribute('aria-label', '簡報白板，使用畫筆工具書寫');
    this.context = this.canvas.getContext('2d')!;
    this.effect = document.createElement('div');
    this.effect.className = 'pointer-effect';
    this.laser = document.createElement('canvas');
    this.laser.className = 'pointer-effect laser-trail';
    stage.append(this.canvas, this.effect, this.laser);
    this.resize = new ResizeObserver(() => this.paint());
    this.resize.observe(stage);
    this.canvas.addEventListener('pointerdown', this.down);
    this.canvas.addEventListener('pointermove', this.move);
    this.canvas.addEventListener('pointerup', this.up);
    this.canvas.addEventListener('pointercancel', this.up);
    this.canvas.addEventListener('lostpointercapture', this.up);
    this.canvas.addEventListener('pointerleave', (e) => {
      if (this.pointerId === null) {
        this.effect.style.background = '';
        return;
      }
      if (e.pointerId !== this.pointerId) return; // 另一根手指離開，不影響按住中的這一筆
      // 按住中的指標離開畫布、又沒有捕捉（捕捉失敗）：之後收不到它的 pointerup，當作這一筆結束
      if (!this.canvas.hasPointerCapture(e.pointerId)) this.finish();
    });
    // pointerup／pointercancel 送到別的元素（捕捉失敗）或視窗失焦：一樣收尾，紅點、游標不會卡住
    window.addEventListener('pointerup', this.up, true);
    window.addEventListener('pointercancel', this.up, true);
    window.addEventListener('blur', this.blur);
    this.setTool('cursor');
    this.paint();
  }
  setTool(tool: Tool) {
    this.commit(); // 按住中換工具：先用原本的工具收尾，新工具不會接著用上一個工具的按住狀態
    this.tool = tool;
    this.canvas.style.pointerEvents = tool === 'cursor' ? 'none' : 'auto';
    this.canvas.style.cursor =
      tool === 'pen'
        ? 'crosshair'
        : tool === 'erase'
          ? 'cell'
          : tool === 'laser'
            ? 'crosshair' // 沒按下時要看得到游標；按住時才換成紅點（down 會隱藏游標）
            : 'default';
    this.effect.style.background = '';
    // 換工具（包括重選雷射）都把雷射軌跡與紅點清掉
    this.trail = [];
    this.tip = null;
    if (!this.raf) this.raf = requestAnimationFrame(this.drawTrail);
  }
  setRemote(strokes: Stroke[]) {
    if (!this.pending && !this.active && !this.inFlight) {
      this.strokes = structuredClone(strokes);
      this.paint();
    }
  }
  private point(e: PointerEvent): Point {
    const r = this.canvas.getBoundingClientRect();
    return {
      x: Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)),
      y: Math.min(1, Math.max(0, (e.clientY - r.top) / r.height)),
    };
  }
  private down = (e: PointerEvent) => {
    // 觸控大螢幕／觸控筆的 pointerId 常常重複使用：上一筆的 pointerup 漏掉時（筆抬太快、滑出邊緣），
    // 先把上一筆收尾，否則新的一筆會接在舊的後面，畫出一條把兩筆連起來的線。
    if (this.pointerId !== null) {
      // 新的「主要觸點」代表畫面上已經沒有其他手指：上一根手指的結束事件整個漏掉了，先收尾再接受這一筆
      // （只限上一個也是手指；觸控筆和第一根手指可以同時是各自的主要指標，手指不能搶走筆）
      if (this.pointerId === e.pointerId || e.pointerType !== 'touch' || (e.isPrimary && this.pointerKind === 'touch')) this.finish();
      else return; // 另一根手指（多點觸控）不畫
    }
    if (e.button !== 0) return;
    if (this.tool === 'pen' && this.strokes.length >= 190) {
      this.error('這頁已有 190 筆，請先擦除部分筆跡或換一頁。');
      return;
    }
    this.pointerId = e.pointerId;
    this.pointerKind = e.pointerType;
    if (this.tool === 'laser') {
      this.trailStroke++; // 新的一筆雷射軌跡，不和上一筆連起來
      this.canvas.style.cursor = 'none'; // 按住時只看紅點
    }
    try {
      this.canvas.setPointerCapture(e.pointerId); // 指標已經不存在時會丟錯（例如筆剛離開螢幕）
    } catch {}
    if (this.tool === 'pen' || this.tool === 'erase') {
      this.undoStack.push(structuredClone(this.strokes));
      this.redoStack = [];
    }
    if (this.tool === 'pen') {
      this.active = {
        id: crypto.randomUUID(),
        color: this.color,
        width: this.width,
        points: [this.point(e)],
      };
      this.strokes.push(this.active);
    }
    this.move(e);
  };
  private move = (e: PointerEvent) => {
    if (this.pointerId !== null && this.pointerId !== e.pointerId) return;
    const p = this.point(e);
    if (this.tool === 'spot')
      this.effect.style.background = `radial-gradient(circle 120px at ${p.x * 100}% ${p.y * 100}%, transparent 96%, #102725b8 100%)`;
    // 筆已經離開螢幕但沒收到 pointerup：當作這一筆結束（先判斷再記錄，懸停的點不會被畫進去）。
    // 雷射看主鍵（buttons & 1）：滑鼠還按著右鍵、觸控筆還按著側鍵但主鍵已放開，也算放開。
    if (this.pointerId !== null && e.pointerType !== 'touch' && (this.tool === 'laser' ? (e.buttons & 1) === 0 : e.buttons === 0))
      return this.finish();
    // 雷射：先按著右鍵（或觸控筆側鍵）再按主鍵，瀏覽器只送 pointermove（不送 pointerdown）：這時也開始一筆
    // （button === 0 表示這個事件就是主鍵「由放開變按下」；一般拖曳的 pointermove 是 -1，失焦或換工具後不會自己重新啟動）
    if (this.tool === 'laser' && this.pointerId === null && e.pointerType !== 'touch' && e.button === 0 && e.buttons & 1) {
      this.pointerId = e.pointerId;
      this.pointerKind = e.pointerType;
      this.trailStroke++;
      this.canvas.style.cursor = 'none';
      try {
        this.canvas.setPointerCapture(e.pointerId);
      } catch {}
    }
    // 雷射筆只在按住（滑鼠左鍵、手指或筆尖接觸）時記錄軌跡和顯示紅點；懸停不顯示
    if (this.tool === 'laser' && this.pointerId !== null) {
      const t = performance.now();
      this.trail.push({ ...p, t, s: this.trailStroke });
      this.tip = p;
      if (!this.raf) this.raf = requestAnimationFrame(this.drawTrail);
    }
    if (this.pointerId === null) return;
    if (this.tool === 'pen' && this.active) {
      // 用合併事件取得兩次畫面更新之間的所有點，快速書寫時筆跡才不會變成折線；太近的點略過（控制點數）
      const r = this.canvas.getBoundingClientRect();
      const minGap = 1.2 / Math.max(r.width, 1);
      for (const ev of e.getCoalescedEvents?.() || [e]) {
        const q = this.point(ev);
        const last = this.active.points[this.active.points.length - 1];
        if (last && Math.hypot(q.x - last.x, q.y - last.y) < minGap) continue;
        if (this.active.points.length >= 990) break;
        this.active.points.push(q);
      }
      this.drawActive();
    }
    if (this.tool === 'erase') {
      this.strokes = this.strokes.filter(
        (s) => !s.points.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 0.025),
      );
      this.paint();
    }
  };
  private blur = () => this.finish();
  private up = (e: PointerEvent) => {
    if (this.pointerId !== e.pointerId) return;
    this.finish();
  };
  /** 結束目前這一筆（pointerup、pointercancel、失去捕捉或偵測到漏掉的 pointerup）。 */
  private finish() {
    const id = this.pointerId;
    if (id === null) return;
    this.pointerId = null;
    if (this.tool === 'laser') {
      this.trailStroke++; // 抬筆：下一筆重新開始
      this.tip = null; // 紅點立刻消失，軌跡照常淡出
      this.canvas.style.cursor = 'crosshair';
      if (!this.raf) this.raf = requestAnimationFrame(this.drawTrail);
    }
    const ended = this.active;
    this.active = null;
    try {
      if (this.canvas.hasPointerCapture(id)) this.canvas.releasePointerCapture(id);
    } catch {}
    if (ended) this.paint(); // 收尾時整頁重畫一次（平滑曲線）
    if (this.tool === 'pen' || this.tool === 'erase') this.changed();
  }
  /** 雷射筆：每一段依存在時間變細、變淡；按住時最新的點是發光的紅點。軌跡淡完就停止重畫（停之前這一格已清空）。 */
  private drawTrail = () => {
    this.raf = 0;
    const now = performance.now();
    this.trail = this.trail.filter((q) => now - q.t < LASER_TRAIL_MS);
    // 用雷射畫布本身的大小（不含投影片區的邊框），和座標換算用的白板畫布一致
    const rect = this.laser.getBoundingClientRect(),
      ratio = window.devicePixelRatio || 1;
    const w = Math.round(rect.width * ratio),
      h = Math.round(rect.height * ratio);
    if (this.laser.width !== w || this.laser.height !== h) {
      this.laser.width = w;
      this.laser.height = h;
    }
    const c = this.laser.getContext('2d')!;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.clearRect(0, 0, rect.width, rect.height);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    const at = (q: { x: number; y: number }) => [q.x * rect.width, q.y * rect.height] as const;
    // 每一筆分開畫；每 6 段畫成一條連續的線（同一個透明度），接點才不會疊出圓點
    const runs: (typeof this.trail)[] = [];
    for (const q of this.trail) {
      const run = runs[runs.length - 1];
      if (run && run[0].s === q.s) run.push(q);
      else runs.push([q]);
    }
    for (const run of runs)
      for (let i = 1; i < run.length; i += 6) {
        const end = Math.min(run.length - 1, i + 5);
        const life = 1 - (now - run[end].t) / LASER_TRAIL_MS;
        c.beginPath();
        c.moveTo(...at(run[i - 1]));
        for (let j = i; j <= end; j++) c.lineTo(...at(run[j]));
        c.strokeStyle = `rgba(255, 80, 64, ${0.28 * life})`; // 外圈光暈
        c.lineWidth = 4 + 10 * life;
        c.stroke();
        c.strokeStyle = `rgba(255, 59, 48, ${0.95 * life})`; // 中心
        c.lineWidth = 1.5 + 3.5 * life;
        c.stroke();
      }
    if (this.tip) {
      const [x, y] = at(this.tip);
      const glow = c.createRadialGradient(x, y, 0, x, y, 16);
      glow.addColorStop(0, 'rgba(255, 105, 88, 1)');
      glow.addColorStop(0.35, 'rgba(255, 105, 88, 0.55)');
      glow.addColorStop(1, 'rgba(255, 105, 88, 0)');
      c.fillStyle = glow;
      c.beginPath();
      c.arc(x, y, 16, 0, Math.PI * 2);
      c.fill();
    }
    // 還有軌跡在淡出、或按住不動時紅點要保持：繼續重畫；否則這一格已經清空，停止
    if (this.trail.length || this.tip) this.raf = requestAnimationFrame(this.drawTrail);
  };
  private changed() {
    this.pending = true;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush().catch((e) => this.error(e.message)), 350);
  }
  async flush() {
    clearTimeout(this.timer);
    if (!this.pending) return this.sending;
    const snapshot = structuredClone(this.strokes);
    this.pending = false;
    this.inFlight++;
    // save 同步呼叫（快照當下就交出去）：拆掉白板、馬上建新白板時，新白板讀得到這份筆跡；
    // 存檔的先後順序由呼叫端的佇列負責
    let saved: Promise<void>;
    try {
      saved = this.save(snapshot);
    } catch (e) {
      saved = Promise.reject(e);
    }
    this.sending = this.sending
      .catch(() => {})
      .then(() => saved)
      .catch((e) => {
        this.pending = true;
        throw e;
      })
      .finally(() => {
        this.inFlight--;
      });
    return this.sending;
  }
  undo() {
    const previous = this.undoStack.pop();
    if (!previous) return;
    this.redoStack.push(structuredClone(this.strokes));
    this.strokes = previous;
    this.paint();
    this.changed();
  }
  redo() {
    const next = this.redoStack.pop();
    if (!next) return;
    this.undoStack.push(structuredClone(this.strokes));
    this.strokes = next;
    this.paint();
    this.changed();
  }
  clear() {
    this.undoStack.push(structuredClone(this.strokes));
    this.redoStack = [];
    this.strokes = [];
    this.paint();
    this.changed();
  }
  private size = { w: 0, h: 0 };
  /** 畫布大小只有在投影片區改變大小時才重設（每次重設都會清空並重新配置記憶體，書寫時會卡）。 */
  private fit() {
    const rect = this.stage.getBoundingClientRect(),
      ratio = window.devicePixelRatio || 1;
    const w = Math.round(rect.width * ratio),
      h = Math.round(rect.height * ratio);
    if (this.canvas.width !== w || this.canvas.height !== h) {
      this.canvas.width = w;
      this.canvas.height = h;
    }
    this.size = { w: rect.width, h: rect.height };
    const c = this.context;
    c.setTransform(ratio, 0, 0, ratio, 0, 0);
    c.lineCap = 'round';
    c.lineJoin = 'round';
    return c;
  }
  /** 一筆畫成平滑曲線：經過相鄰兩點的中點、以原始點為控制點（二次貝茲），轉折不會一折一折的。 */
  private trace(s: Stroke, from = 0) {
    const c = this.context,
      { w, h } = this.size,
      pts = s.points;
    const X = (i: number) => pts[i].x * w,
      Y = (i: number) => pts[i].y * h;
    c.strokeStyle = s.color;
    c.fillStyle = s.color;
    c.lineWidth = s.width;
    if (pts.length === 1) {
      c.beginPath();
      c.arc(X(0), Y(0), s.width / 2, 0, Math.PI * 2);
      c.fill();
      return;
    }
    if (pts.length === 2) {
      c.beginPath();
      c.moveTo(X(0), Y(0));
      c.lineTo(X(1), Y(1));
      c.stroke();
      return;
    }
    const mid = (i: number) => [(X(i) + X(i + 1)) / 2, (Y(i) + Y(i + 1)) / 2] as const;
    const start = Math.max(1, from);
    c.beginPath();
    if (start === 1) c.moveTo(X(0), Y(0));
    else c.moveTo(...mid(start - 1));
    for (let i = start; i < pts.length - 1; i++) c.quadraticCurveTo(X(i), Y(i), ...mid(i));
    if (from === 0) c.lineTo(X(pts.length - 1), Y(pts.length - 1)); // 整筆重畫時補上最後半段
    c.stroke();
  }
  private painted = 0; // 目前這一筆已經畫到第幾個點
  private paint() {
    const c = this.fit();
    c.clearRect(0, 0, this.size.w, this.size.h);
    for (const s of this.strokes) if (s.points.length) this.trace(s);
    this.painted = this.active?.points.length ?? 0;
  }
  /** 書寫中只補畫這一筆新增的部分，不重畫整頁。 */
  private drawActive() {
    const s = this.active;
    if (!s) return;
    if (
      this.painted < 2 ||
      this.canvas.width !== Math.round(this.size.w * (window.devicePixelRatio || 1))
    )
      return this.paint();
    this.trace({ ...s, points: s.points }, this.painted - 1);
    this.painted = s.points.length;
  }
  /** 拆掉白板前：還沒抬筆的這一筆也算完成（之後 flush 才會帶到）。 */
  commit() {
    if (this.pointerId !== null) this.finish();
  }
  destroy() {
    clearTimeout(this.timer);
    cancelAnimationFrame(this.raf);
    window.removeEventListener('pointerup', this.up, true);
    window.removeEventListener('pointercancel', this.up, true);
    window.removeEventListener('blur', this.blur);
    this.resize.disconnect();
    this.canvas.remove();
    this.effect.remove();
    this.laser.remove();
  }
}
