// 紅藍魔王對決平衡模擬：兩隊假想學生（程度不同、答題快慢不同、依策略選題型），打很多場看勝率與領先者換手。
// 用法：node scripts/raid-pvp-sim.ts
//   SEEDS=1,2,3（每個種子各跑 RUNS 場）、RUNS=1000、SECONDS=300（5／8／10 分鐘各跑一次：SECONDS=300,480,600）
//   SIZE=12,12（兩隊人數）、TUNE='{"atk":9}'（換平衡數值比較用）
// 情境（老師 2026-12-11 的目標）：
//   A 兩隊同程度、都會調派 → 各約 50%，一半以上場次中途換過領先者
//   B 固定三類平均 vs 隨對方調派 → 調派方 65～70%
//   C 只做普攻 vs 調派 → 只做普攻 < 20%
//   D 答對率高 10 個百分點（兩隊都調派）→ 約 65%
import { PVP_KINDS, pvpFormation, pvpUltBlock, pvpAct, pvpAdvance, pvpConfig, pvpFatigue, pvpOrderLive, pvpOrderReady, pvpStart, pvpMaxMs, type PvpConfig, type PvpKind, type PvpRole, type PvpState, type PvpTeam, PVP_TUNE } from '../shared/raid-pvp.ts';

const SEEDS = (process.env.SEEDS || '1,2,3').split(',').map(Number);
const RUNS = Number(process.env.RUNS || 1000);
const SECS = (process.env.SECONDS || '300,480,600').split(',').map(Number);
const SIZE = (process.env.SIZE || '12,12').split(',').map(Number) as [number, number];
const CARE = Number(process.env.CARE ?? 0.6);
const ALPHA = Number(process.env.ALPHA ?? 0.6);
const TUNE = process.env.TUNE ? (JSON.parse(process.env.TUNE) as Partial<typeof PVP_TUNE>) : {};

function seed(k: number) {
  let a = k >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
type Level = 'weak' | 'mid' | 'strong';
type Strategy = 'adaptive' | 'balanced' | 'attack' | 'mix';
/** MIX=a,s,u：固定分工的人數比例（調參用；例如 3,4,5），依序間隔排開。 */
const MIX = (process.env.MIX || '4,4,4').split(',').map(Number);
function mixKind(i: number): PvpKind {
  const seq: PvpKind[] = [];
  const left = [...MIX];
  while (left.some((x) => x > 0)) for (let k = 0; k < 3; k++) if (left[k]-- > 0) seq.push(PVP_KINDS[k]);
  return seq[i % seq.length];
}
const ACC: Record<Level, Record<PvpKind, number>> = {
  weak: { attack: 0.65, shield: 0.5, ultimate: 0.3 },
  mid: { attack: 0.85, shield: 0.75, ultimate: 0.55 },
  strong: { attack: 0.95, shield: 0.9, ultimate: 0.8 },
};
// 作答時間（秒），程度弱的慢 25%（和 scripts/raid-sim.ts 一樣）
const TIME: Record<PvpKind, [number, number]> = { attack: [12, 25], shield: [18, 32], ultimate: [30, 60] };
// 調派隊的「平常」偏好：程度弱的多做普攻、程度好的多做大招
const BASE: Record<Level, Record<PvpKind, number>> = {
  weak: { attack: Number(process.env.BW_A ?? 0.34), shield: Number(process.env.BW_S ?? 0.33), ultimate: Number(process.env.BW_U ?? 0.33) },
  mid: { attack: Number(process.env.BM_A ?? 0.34), shield: Number(process.env.BM_S ?? 0.33), ultimate: Number(process.env.BM_U ?? 0.33) },
  strong: { attack: Number(process.env.BS_A ?? 0.34), shield: Number(process.env.BS_S ?? 0.33), ultimate: Number(process.env.BS_U ?? 0.33) },
};
const ROLE: Record<PvpKind, PvpRole> = { attack: 'archer', shield: 'guard', ultimate: 'caster' };
interface Person {
  seat: number;
  team: PvpTeam;
  level: Level;
  at: number;
  kind: PvpKind;
  /** 突發事件中做完 2 題、在等結算（還沒抽下一題）。 */
  wait?: boolean;
  fixed?: PvpKind;
}
interface TeamSpec {
  strategy: Strategy;
  /** 答對率加減（0.1＝高 10 個百分點）。 */
  plus: number;
}
function pickW(w: Record<PvpKind, number>): PvpKind {
  const total = PVP_KINDS.reduce((p, k) => p + Math.max(0, w[k]), 0);
  let r = Math.random() * total;
  for (const k of PVP_KINDS) if ((r -= Math.max(0, w[k])) <= 0) return k;
  return 'attack';
}
export const PICKS: Record<string, number> = { attack: 0, shield: 0, ultimate: 0 };
process.on("exit", () => process.env.DEBUG && console.log(PICKS));
const other = (t: PvpTeam): PvpTeam => (t === 'red' ? 'blue' : 'red');

/** 調派：看戰況決定下一題做哪一類（每個人反應不同：程度弱的比較少看警示）。 */
function adaptive(c: PvpConfig, s: PvpState, p: Person, t: number, size: number): PvpKind {
  const me = s.side[p.team],
    foe = s.side[other(p.team)];
  let w = { ...BASE[p.level] };
  // CARE：有多少比例的選擇會看大螢幕（陣型條、雙方護盾與大招計量、警示）再決定
  const care = (p.level === 'weak' ? 0.5 : 1) * CARE;
  if (Math.random() < care) {
    // 看大螢幕（陣型條、雙方護盾與大招計量、警示）調整：平常三類平均，戰況需要的那一類多一點（ALPHA＝調整的強度）
    const A = ALPHA;
    const form = pvpFormation(foe, t);
    const total = Math.max(1, form.attack + form.shield + form.ultimate);
    if (foe.shield >= 6000) (w.attack *= Math.max(0.1, 1 - 0.7 * A)), (w.ultimate *= 1 + A);
    else if (foe.shield === 0) w.attack *= 1 + 0.5 * A;
    if ((foe.ultAt !== null || foe.ult >= 70) && me.shield < 6000) (w.shield *= 1 + 1.5 * A), (w.attack *= 1 + 0.5 * A);
    if (me.shield >= 15000) w.shield *= Math.max(0.1, 1 - 0.8 * A);
    if (form.attack / total > 0.45) w.shield *= 1 + A;
    if (form.shield / total > 0.45) w.ultimate *= 1 + A;
    if (form.ultimate / total > 0.45) (w.attack *= 1 + 0.5 * A), (w.shield *= 1 + 0.5 * A);
    for (const k of PVP_KINDS) w[k] *= pvpFatigue(c, me, k, t, size);
  }
  // 聽令（號令有效時一半的人改做）
  const order = pvpOrderLive(c, me, t);
  if (order && Math.random() < 0.5) return order;
  return pickW(w);
}
/** 隊長（調派隊）：看戰況下號令。 */
function captainOrder(c: PvpConfig, s: PvpState, team: PvpTeam, t: number): PvpKind | null {
  const me = s.side[team],
    foe = s.side[other(team)];
  if (pvpOrderReady(c, me) > t) return null;
  if ((foe.ultAt !== null || foe.ult >= 70) && me.shield < 5000) return 'shield';
  if (foe.ultAt !== null && foe.shield === 0) return 'attack';
  if (foe.shield >= 8000) return 'ultimate';
  if (foe.shield === 0 && me.shield >= 5000) return 'attack';
  return null;
}

function game(seconds: number, specs: Record<PvpTeam, TeamSpec>) {
  const c = pvpConfig(seconds, TUNE, Math.floor(Math.random() * 1e9));
  const s = pvpStart(c);
  const limit = pvpMaxMs(c);
  const people: Person[] = [];
  const size: Record<PvpTeam, number> = { red: SIZE[0], blue: SIZE[1] };
  let seat = 1;
  for (const team of ['red', 'blue'] as PvpTeam[]) {
    const n = size[team];
    for (let i = 0; i < n; i++) {
      // 蛇形分隊之後兩隊程度一樣：各 30% 弱、45% 中、25% 好
      // LEVELS=random：每個人隨機抽程度（比較不同人數的隊伍用，避免四捨五入讓小隊的程度比例不同）
      const u = process.env.LEVELS === 'random' ? Math.random() : i / n;
      const level: Level = u < 0.3 ? 'weak' : u < 0.75 ? 'mid' : 'strong';
      const spec = specs[team];
      // 固定三類平均：每個人固定做一類（依序輪）；只做普攻：全部普攻
      const fixed = spec.strategy === 'balanced' ? PVP_KINDS[i % 3] : spec.strategy === 'attack' ? 'attack' : spec.strategy === 'mix' ? mixKind(i) : undefined;
      people.push({ seat: seat++, team, level, at: 0, kind: 'attack', fixed });
    }
  }
  const plan = (p: Person, from: number) => {
    const sg = s.surge?.cur;
    // 突發事件中：下一題一定是那一類（作答時間也照那一類算）
    p.kind = sg && from < sg.end ? sg.kind : p.fixed ?? adaptive(c, s, p, from, size[p.team]);
    if (!p.fixed && !sg) PICKS[p.kind]++;
    const [a, b] = TIME[p.kind];
    p.at = Math.round(from + (a + Math.random() * (b - a)) * 1000 * (p.level === 'weak' ? 1.25 : 1));
  };
  for (const p of people) plan(p, 1000 + Math.random() * 4000);
  let nextOrder = 5000;
  while (!s.result) {
    const p = people.reduce((x, y) => (y.at < x.at ? y : x));
    const at = Math.min(p.at, nextOrder);
    if (at >= limit) break;
    if (at === nextOrder) {
      pvpAdvance(c, s, at);
      if (s.result) break;
      // 隊長每 5 秒看一次戰況（調派隊才下令）
      for (const team of ['red', 'blue'] as PvpTeam[]) {
        if (specs[team].strategy !== 'adaptive') continue;
        const order = captainOrder(c, s, team, at);
        if (order) pvpAct(c, s, { t: at, seat: people.find((x) => x.team === team)!.seat, team, kind: order, op: 'order', w: size[team] });
      }
      nextOrder += 5000;
      continue;
    }
    // 突發事件：全員只做那一類，做完 2 題就等事件結束
    const before = s.surge?.count ?? 0;
    pvpAdvance(c, s, p.at);
    if (s.result) break;
    // 剛開始突發事件：手上別類的題目作廢（和伺服器一樣），全員從事件開始重新作答
    if ((s.surge?.count ?? 0) !== before && s.surge?.cur) {
      for (const q of people) plan(q, s.surge.cur.at);
      continue;
    }
    // 等結算的人：事件結束了才選下一招（還沒抽題）
    if (p.wait && !s.surge?.cur) {
      p.wait = false;
      plan(p, p.at);
      continue;
    }
    const cur = s.surge?.cur;
    if (cur) {
      if ((cur.by[String(p.seat)]?.n || 0) >= (c.surge?.per ?? 2)) {
        // 做完 2 題：加分題不影響隊伍，模擬裡當作等結算（80% 或 40 秒就結算，每 2 秒看一次）
        p.at = Math.min(cur.end, p.at + 2000) + 500 + Math.random() * 1000;
        p.wait = true;
        continue;
      }
      p.kind = cur.kind;
    }
    const acc = Math.min(0.98, ACC[p.level][p.kind] + specs[p.team].plus);
    const ok = Math.random() < acc;
    pvpAct(c, s, { t: p.at, seat: p.seat, team: p.team, kind: p.kind, ok, w: size[p.team], role: ROLE[p.fixed ?? (p.level === 'weak' ? 'attack' : p.level === 'mid' ? 'shield' : 'ultimate')] });
    plan(p, p.at + (cur ? (ok ? 1500 : (c.surge?.lock ?? 2000)) : ok ? 1500 : p.kind === 'ultimate' ? 3000 : 5000));
  }
  pvpAdvance(c, s, limit);
  return { s, c };
}

const SCEN0: { name: string; goal: string; specs: Record<PvpTeam, TeamSpec>; win: PvpTeam }[] = [
  { name: 'A 同程度、都調派', goal: '紅約 50%、換手 >50%', specs: { red: { strategy: 'adaptive', plus: 0 }, blue: { strategy: 'adaptive', plus: 0 } }, win: 'red' },
  { name: 'B 固定平均 vs 調派', goal: '調派 65～70%', specs: { red: { strategy: 'balanced', plus: 0 }, blue: { strategy: 'adaptive', plus: 0 } }, win: 'blue' },
  { name: 'C 只做普攻 vs 調派', goal: '只做普攻 <20%', specs: { red: { strategy: 'attack', plus: 0 }, blue: { strategy: 'adaptive', plus: 0 } }, win: 'red' },
  { name: 'D 答對率 +10 個百分點', goal: '約 65%', specs: { red: { strategy: 'adaptive', plus: 0.1 }, blue: { strategy: 'adaptive', plus: 0 } }, win: 'red' },
];
const SCEN = process.env.MIX ? [{ name: `E 固定平均 vs 固定 ${MIX.join('/')}`, goal: '-', specs: { red: { strategy: (process.env.RED || 'balanced') as Strategy, plus: 0 }, blue: { strategy: 'mix' as Strategy, plus: 0 } }, win: 'blue' as PvpTeam }] : SCEN0;
console.log(`種子 ${SEEDS.join(',')}，每種子 ${RUNS} 場，隊伍人數 ${SIZE.join(' vs ')}${process.env.TUNE ? `，TUNE ${process.env.TUNE}` : ''}`);
console.log('時間 | 情境 | 目標 | 場數 | 看的那隊勝率 | 平手 | 換過領先 | 打倒結束 | 平均結束（對戰時間） | 大招／場 | 每發大招平均（% 血） | 擋下普攻比例 | 突發事件／場 | 每次平均補血（% 血） | 事件平手 | 含事件的實際長度');
for (const seconds of SECS) {
  for (const sc of SCEN) {
    let wins = 0,
      draws = 0,
      swaps = 0,
      ko = 0,
      endT = 0,
      ults = 0,
      ultDmg = 0,
      blocks = 0,
      atks = 0,
      surges = 0,
      heal = 0,
      ties = 0,
      wall = 0,
      n = 0;
    for (const k of SEEDS) {
      seed(k * 7919 + seconds);
      for (let i = 0; i < RUNS; i++) {
        const { s, c } = game(seconds, sc.specs);
        n++;
        if (s.result === sc.win) wins++;
        if (s.result === 'draw') draws++;
        if (s.leadSwaps > 0) swaps++;
        if (s.tally['red:win'] || s.tally['blue:win']) ko++;
        endT += (s.endAt ?? seconds * 1000) - (s.surge?.paused || 0);
        const u = (s.tally['red:ult'] || 0) + (s.tally['blue:ult'] || 0);
        ults += u;
        ultDmg += ((s.tally['red:ult:n'] || 0) + (s.tally['blue:ult:n'] || 0)) / c.hp;
        blocks += (s.tally['red:block'] || 0) + (s.tally['blue:block'] || 0);
        atks += (s.tally['red:atk'] || 0) + (s.tally['blue:atk'] || 0);
        wall += s.endAt ?? seconds * 1000;
        for (const d of s.surge?.done || []) {
          surges++;
          heal += (d.heal.red + d.heal.blue) / 2 / c.hp;
          if (!d.win) ties++;
        }
      }
    }
    const pct = (x: number) => `${Math.round((x / n) * 100)}%`;
    console.log(
      [`${seconds / 60}分`, sc.name, sc.goal, n, pct(wins), pct(draws), pct(swaps), pct(ko), `${(endT / n / 60000).toFixed(1)}分`, (ults / n).toFixed(1), `${((ultDmg / Math.max(1, ults)) * 100).toFixed(1)}%`, `${Math.round((blocks / Math.max(1, blocks + atks)) * 100)}%`, (surges / n).toFixed(2), `${((heal / Math.max(1, surges)) * 100).toFixed(1)}%`, `${Math.round((ties / Math.max(1, surges)) * 100)}%`, `${(wall / n / 60000).toFixed(1)}分`].join(' | '),
    );
  }
}
