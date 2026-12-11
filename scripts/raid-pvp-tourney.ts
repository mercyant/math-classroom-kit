// 紅藍魔王對決・策略循環賽（遊戲性分析用；老師 2026-12-11「分析一下遊戲性，有沒有優化的空間」）。
// 7 種策略機器人兩兩對打（換邊各一半），每組 RUNS 場；統計勝率、領先換手、最後血量差、每類題實際佔比、
// 突發事件與背水一戰對勝負的影響、刺激事件的間隔（多久沒事發生）。
// 用法：node scripts/raid-pvp-tourney.ts
//   RUNS=1000（每組場數）、SECONDS=300,480、SIZE=14（每隊人數；預設 14 vs 14＝28 人）
//   TUNE='{"lowGauge":100}'（換數值比較）、NOSURGE=1（關掉突發事件當對照組）
import { PVP_KINDS, PVP_TUNE, pvpAct, pvpAdvance, pvpConfig, pvpFatigue, pvpFormation, pvpMaxMs, pvpOrderLive, pvpOrderReady, pvpStart, type PvpConfig, type PvpKind, type PvpRole, type PvpState, type PvpTeam } from '../shared/raid-pvp.ts';

const RUNS = Number(process.env.RUNS || 1000);
const SECS = (process.env.SECONDS || '300,480').split(',').map(Number);
const SIZE = Number(process.env.SIZE || 14);
const TUNE = process.env.TUNE ? (JSON.parse(process.env.TUNE) as Partial<typeof PVP_TUNE>) : {};
const NOSURGE = !!process.env.NOSURGE;

let rng = 1;
function seed(k: number) {
  let a = k >>> 0;
  Math.random = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  rng = k;
}
type Level = 'weak' | 'mid' | 'strong';
const ACC: Record<Level, Record<PvpKind, number>> = {
  weak: { attack: 0.65, shield: 0.5, ultimate: 0.3 },
  mid: { attack: 0.85, shield: 0.75, ultimate: 0.55 },
  strong: { attack: 0.95, shield: 0.9, ultimate: 0.8 },
};
const TIME: Record<PvpKind, [number, number]> = { attack: [12, 25], shield: [18, 32], ultimate: [30, 60] };
const ROLE: Record<PvpKind, PvpRole> = { attack: 'archer', shield: 'guard', ultimate: 'caster' };
const COMFORT: Record<Level, PvpKind> = { weak: 'attack', mid: 'shield', strong: 'ultimate' };
const other = (t: PvpTeam): PvpTeam => (t === 'red' ? 'blue' : 'red');

/** 策略：每個人下一題選哪一類；captain＝隊長會不會下號令；follow＝聽令的比例。 */
interface Strategy {
  name: string;
  pick(c: PvpConfig, s: PvpState, p: Person, t: number): PvpKind;
  captain?: boolean;
  follow?: number;
}
interface Person {
  seat: number;
  team: PvpTeam;
  level: Level;
  i: number;
  at: number;
  kind: PvpKind;
  /** 突發事件中做完 2 題、在等結算（還沒抽下一題）。 */
  wait?: boolean;
  role: PvpRole;
}
function pickW(w: Record<PvpKind, number>): PvpKind {
  const total = PVP_KINDS.reduce((p, k) => p + Math.max(0, w[k]), 0);
  let r = Math.random() * total;
  for (const k of PVP_KINDS) if ((r -= Math.max(0, w[k])) <= 0) return k;
  return 'attack';
}
/** 看對方陣型、雙方護盾與大招計量反制（全員都看大螢幕；程度弱的一半時間看）。 */
function counter(c: PvpConfig, s: PvpState, p: Person, t: number): PvpKind {
  const me = s.side[p.team],
    foe = s.side[other(p.team)];
  const w = { attack: 1, shield: 1, ultimate: 1 };
  if (Math.random() < (p.level === 'weak' ? 0.5 : 1)) {
    const form = pvpFormation(foe, t);
    const total = Math.max(1, form.attack + form.shield + form.ultimate);
    if (foe.shield >= 6000) (w.attack *= 0.3), (w.ultimate *= 1.6);
    else if (foe.shield === 0) w.attack *= 1.3;
    if ((foe.ultAt !== null || foe.ult >= 70) && me.shield < 6000) (w.shield *= 2.5), (w.attack *= 1.3);
    if (me.shield >= 15000) w.shield *= 0.2;
    if (form.attack / total > 0.45) w.shield *= 1.6;
    if (form.shield / total > 0.45) w.ultimate *= 1.6;
    if (form.ultimate / total > 0.45) (w.attack *= 1.3), (w.shield *= 1.3);
    for (const k of PVP_KINDS) w[k] *= pvpFatigue(c, me, k, t, SIZE);
  }
  return pickW(w);
}
const STRATS: Strategy[] = [
  { name: '固定三類平均', pick: (_c, _s, p) => PVP_KINDS[p.i % 3] },
  { name: '只做普攻', pick: () => 'attack' },
  { name: '只做護盾', pick: () => 'shield' },
  { name: '大招流', pick: (_c, _s, p) => (p.level === 'weak' ? 'attack' : 'ultimate') },
  { name: '看陣型反制', pick: counter },
  { name: '反制＋聽隊長號令', pick: counter, captain: true, follow: 0.5 },
  { name: '各做擅長題型', pick: (_c, _s, p) => COMFORT[p.level] },
];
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
/** 好玩的事：大招落下、突發事件開始與結算、背水一戰、決戰時刻、隊長號令、打倒。 */
const EXCITING = new Set(['ult', 'surge', 'surgeEnd', 'low', 'final', 'win', 'order']);

interface Game {
  result: PvpTeam | 'draw' | null;
  swaps: number;
  hpDiff: number;
  picks: Record<PvpTeam, Record<PvpKind, number>>;
  surgeWins: Record<PvpTeam, number>;
  lowFirst: PvpTeam | null;
  lowLeaderAtLow: PvpTeam | null;
  maxGap: number;
  gaps: number[];
  wall: number;
  ko: boolean;
  /** 第一次突發事件前誰領先（血量百分比）。 */
  leadBeforeSurge: PvpTeam | null;
  /** 第一次大招或突發事件的時間。 */
  firstExcite: number;
  /** 分出高下的突發事件次數、其中落後方（事件開始時血少的一隊）贏的次數。 */
  surgeDecided: number;
  behindSurgeWins: number;
  surgeAcc: Record<PvpTeam, number>;
  surgeN: number;
  done: { kind: PvpKind; acc: Record<PvpTeam, number> }[];
  tally: Record<string, number>;
}
function game(seconds: number, a: Strategy, b: Strategy): Game {
  const c = pvpConfig(seconds, TUNE, Math.floor(Math.random() * 1e9));
  if (NOSURGE) c.surge = undefined;
  const s = pvpStart(c);
  const limit = pvpMaxMs(c);
  const strat: Record<PvpTeam, Strategy> = { red: a, blue: b };
  const people: Person[] = [];
  let seat = 1;
  for (const team of ['red', 'blue'] as PvpTeam[])
    for (let i = 0; i < SIZE; i++) {
      const u = i / SIZE;
      const level: Level = u < 0.3 ? 'weak' : u < 0.75 ? 'mid' : 'strong';
      people.push({ seat: seat++, team, level, i, at: 0, kind: 'attack', role: ROLE[COMFORT[level]] });
    }
  const picks = { red: { attack: 0, shield: 0, ultimate: 0 }, blue: { attack: 0, shield: 0, ultimate: 0 } };
  const plan = (p: Person, from: number) => {
    const st = strat[p.team];
    const order = st.captain ? pvpOrderLive(c, s.side[p.team], from) : null;
    const sg = s.surge?.cur;
    // 突發事件中：下一題一定是那一類（作答時間也照那一類算）
    p.kind = sg && from < sg.end ? sg.kind : order && Math.random() < (st.follow ?? 0) ? order : st.pick(c, s, p, from);
    const [x, y] = TIME[p.kind];
    p.at = Math.round(from + (x + Math.random() * (y - x)) * 1000 * (p.level === 'weak' ? 1.25 : 1));
  };
  for (const p of people) plan(p, 1000 + Math.random() * 4000);
  let nextOrder = 5000,
    lastSeq = 0,
    lastExcite = 0;
  const gaps: number[] = [];
  let firstExcite: number | null = null;
  let surgeLeader: PvpTeam | null = null,
    surgeDecided = 0,
    behindSurgeWins = 0;
  let lowFirst: PvpTeam | null = null,
    lowLeaderAtLow: PvpTeam | null = null,
    leadBeforeSurge: PvpTeam | null = null;
  const scan = () => {
    if (s.seq === lastSeq) return;
    for (const e of s.log.slice(-(s.seq - lastSeq))) {
      if (EXCITING.has(e.k) || (e.k === 'atk' && (e.n || 0) >= c.hp * 0.04)) {
        // 突發事件期間時間不算「沒事發生」以外：照實際時間算間隔
        gaps.push(e.t - lastExcite);
        lastExcite = e.t;
      }
      if (e.k === 'low' && !lowFirst && e.team) {
        lowFirst = e.team;
        lowLeaderAtLow = other(e.team);
      }
      if (e.k === 'surge') surgeLeader = s.side.red.hp === s.side.blue.hp ? null : s.side.red.hp > s.side.blue.hp ? 'red' : 'blue';
      if (e.k === 'surgeEnd' && e.sg?.win && surgeLeader) {
        surgeDecided++;
        if (e.sg.win !== surgeLeader) behindSurgeWins++;
      }
      if (e.k === 'surge' && !leadBeforeSurge) leadBeforeSurge = s.side.red.hp === s.side.blue.hp ? null : s.side.red.hp > s.side.blue.hp ? 'red' : 'blue';
      // 突發事件開始：手上別類的題目作廢（和伺服器一樣），全員馬上開始做那一類
      if (e.k === 'surge' && e.kind) {
        const [x, y] = TIME[e.kind];
        for (const q of people) q.at = Math.round(e.t + (x + Math.random() * (y - x)) * 1000 * (q.level === 'weak' ? 1.25 : 1));
      }
      if (firstExcite === null && (e.k === 'ult' || e.k === 'surge')) firstExcite = e.t;
    }
    lastSeq = s.seq;
  };
  while (!s.result) {
    const p = people.reduce((x, y) => (y.at < x.at ? y : x));
    const at = Math.min(p.at, nextOrder);
    if (at >= limit) break;
    if (at === nextOrder) {
      pvpAdvance(c, s, at);
      scan();
      if (s.result) break;
      for (const team of ['red', 'blue'] as PvpTeam[]) {
        if (!strat[team].captain) continue;
        const order = captainOrder(c, s, team, at);
        if (order && !s.surge?.cur) pvpAct(c, s, { t: at, seat: people.find((x) => x.team === team)!.seat, team, kind: order, op: 'order', w: SIZE });
      }
      scan();
      nextOrder += 5000;
      continue;
    }
    const was = p.at;
    pvpAdvance(c, s, p.at);
    scan();
    if (s.result) break;
    // 剛好開始突發事件：手上的題目作廢、重新排時間（scan 已經改了 p.at）
    if (p.at !== was) continue;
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
    const ok = Math.random() < ACC[p.level][p.kind];
    if (!cur) picks[p.team][p.kind]++;
    pvpAct(c, s, { t: p.at, seat: p.seat, team: p.team, kind: p.kind, ok, w: SIZE, role: p.role });
    scan();
    plan(p, p.at + (cur ? (ok ? 1500 : c.surge?.lock ?? 2000) : ok ? 1500 : p.kind === 'ultimate' ? 3000 : 5000));
  }
  pvpAdvance(c, s, limit);
  scan();
  const end = s.endAt ?? s.t;
  gaps.push(end - lastExcite);
  const surgeWins = { red: 0, blue: 0 };
  const surgeAcc = { red: 0, blue: 0 };
  for (const d of s.surge?.done || []) {
    if (d.win) surgeWins[d.win]++;
    surgeAcc.red += d.acc.red / 100;
    surgeAcc.blue += d.acc.blue / 100;
  }
  return {
    result: s.result,
    swaps: s.leadSwaps,
    hpDiff: Math.abs(s.side.red.hp - s.side.blue.hp) / c.hp,
    picks,
    surgeWins,
    lowFirst,
    lowLeaderAtLow,
    maxGap: Math.max(...gaps),
    gaps,
    wall: end,
    ko: !!(s.tally['red:win'] || s.tally['blue:win']),
    leadBeforeSurge,
    firstExcite: firstExcite ?? end,
    surgeDecided,
    behindSurgeWins,
    surgeAcc,
    surgeN: s.surge?.done.length || 0,
    done: s.surge?.done || [],
    tally: s.tally,
  };
}

if (process.env.PAIR) {
  const [ia, ib] = process.env.PAIR.split(',').map(Number);
  seed(7);
  const acc: Record<string, number[]> = {};
  const tallies: Game[] = [];
  for (let i = 0; i < RUNS; i++) {
    const g = game(Number(SECS[0]), STRATS[ia], STRATS[ib]);
    tallies.push(g);
    for (const d of g.done) for (const t of ['red', 'blue'] as PvpTeam[]) (acc[`${t}:${d.kind}`] ||= []).push(d.acc[t]);
  }
  for (const [k, v] of Object.entries(acc)) console.log(k, v.length, (v.reduce((x, y) => x + y, 0) / v.length).toFixed(1));
  // 傷害來源（每場平均）：紅＝A、藍＝B
  const sum: Record<string, number> = {};
  let red = 0;
  for (const g of tallies) {
    for (const [k, v] of Object.entries(g.tally)) sum[k] = (sum[k] || 0) + v;
    if (g.result === 'red') red++;
  }
  console.log(`A 勝 ${red}/${tallies.length}`);
  for (const k of Object.keys(sum).sort()) console.log(k, (sum[k] / tallies.length).toFixed(1));
  process.exit(0);
}
if (process.env.SELF) {
  // 同一策略自己打自己：突發事件加碼和勝負的關係（排除策略強弱的干擾）
  const st = STRATS[Number(process.env.SELF)];
  seed(42);
  let more = 0, moreWin = 0, n = 0, behindWin = 0, decided = 0;
  for (let i = 0; i < RUNS; i++) {
    const g = game(Number(SECS[0]), st, st);
    n++;
    const sw = g.surgeWins;
    if (sw.red !== sw.blue) {
      more++;
      if (g.result === (sw.red > sw.blue ? 'red' : 'blue')) moreWin++;
    }
    behindWin += g.behindSurgeWins;
    decided += g.surgeDecided;
  }
  console.log(`${st.name} 自己打自己 ${n} 場：贏比較多次加碼的一隊勝率 ${Math.round((moreWin / Math.max(1, more)) * 100)}%（${more} 場）；分出高下的突發事件中落後方贏 ${Math.round((behindWin / Math.max(1, decided)) * 100)}%（${decided} 次）`);
  process.exit(0);
}
const pct = (x: number, n: number) => `${Math.round((x / Math.max(1, n)) * 100)}%`;
console.log(`紅藍魔王對決・策略循環賽：${SIZE} vs ${SIZE}，每組 ${RUNS} 場（換邊各半）${NOSURGE ? '，關掉突發事件' : ''}${process.env.TUNE ? `，TUNE ${process.env.TUNE}` : ''}`);
for (const seconds of SECS) {
  console.log(`\n## ${seconds / 60} 分鐘\n`);
  const score: Record<string, { w: number; n: number }> = Object.fromEntries(STRATS.map((x) => [x.name, { w: 0, n: 0 }]));
  const sacc: Record<string, { a: number; n: number; w: number }> = Object.fromEntries(STRATS.map((x) => [x.name, { a: 0, n: 0, w: 0 }]));
  const share: Record<string, Record<PvpKind, number>> = Object.fromEntries(STRATS.map((x) => [x.name, { attack: 0, shield: 0, ultimate: 0 }]));
  let all = 0,
    swaps = 0,
    swapGames = 0,
    hpDiff = 0,
    ko = 0,
    wall = 0,
    surgeDecided = 0,
    surgeSweep = 0,
    surgeSweepWin = 0,
    surgeMoreWin = 0,
    surgeMore = 0,
    leadSurgeFlip = 0,
    leadSurge = 0,
    low = 0,
    lowComeback = 0,
    quiet30 = 0,
    quiet60 = 0,
    gapSum = 0,
    gapN = 0,
    maxGapSum = 0,
    firstSum = 0;
  const matrix: string[][] = [['A＼B', ...STRATS.map((x) => x.name)]];
  for (const a of STRATS) {
    const row = [a.name];
    for (const b of STRATS) {
      if (a === b) {
        row.push('—');
        continue;
      }
      seed(SECS.indexOf(seconds) * 1e6 + STRATS.indexOf(a) * 1000 + STRATS.indexOf(b));
      let wa = 0,
        n = 0;
      for (let i = 0; i < RUNS; i++) {
        const flip = i % 2 === 1;
        const g = flip ? game(seconds, b, a) : game(seconds, a, b);
        const aTeam: PvpTeam = flip ? 'blue' : 'red';
        n++;
        if (g.result === aTeam) wa++;
        else if (g.result === 'draw' || g.result === null) wa += 0.5;
        // 整體統計只算一次（a 在前的那一半組合）
        if (STRATS.indexOf(a) < STRATS.indexOf(b)) {
          all++;
          swaps += g.swaps;
          if (g.swaps > 0) swapGames++;
          hpDiff += g.hpDiff;
          if (g.ko) ko++;
          wall += g.wall;
          for (const t of ['red', 'blue'] as PvpTeam[]) {
            const nm = (t === aTeam ? a : b).name;
            for (const k of PVP_KINDS) share[nm][k] += g.picks[t][k];
            sacc[nm].a += g.surgeAcc[t];
            sacc[nm].n += g.surgeN;
            sacc[nm].w += g.surgeWins[t];
          }
          const sw = g.surgeWins;
          if (sw.red !== sw.blue) {
            surgeMore++;
            const more: PvpTeam = sw.red > sw.blue ? 'red' : 'blue';
            if (g.result === more) surgeMoreWin++;
            if (sw[more] >= 2 && sw[other(more)] === 0) {
              surgeSweep++;
              if (g.result === more) surgeSweepWin++;
            }
          }
          if (g.leadBeforeSurge) {
            leadSurge++;
            if (g.result && g.result !== 'draw' && g.result !== g.leadBeforeSurge) leadSurgeFlip++;
          }
          if (g.lowFirst) {
            low++;
            if (g.result === g.lowFirst) lowComeback++;
          }
          if (g.maxGap >= 30_000) quiet30++;
          if (g.maxGap >= 60_000) quiet60++;
          for (const x of g.gaps) (gapSum += x), gapN++;
          maxGapSum += g.maxGap;
          firstSum += g.firstExcite;
          surgeDecided += 0;
        }
      }
      row.push(pct(wa, n));
      score[a.name].w += wa;
      score[a.name].n += n;
    }
    matrix.push(row);
  }
  console.log('勝率（列＝A 的勝率；平手算半場）\n');
  console.log(matrix.map((r) => `| ${r.join(' | ')} |`).join('\n'));
  console.log('\n| 策略 | 總勝率 | 普攻 | 護盾 | 大招 | 突發事件平均答對率 | 每場拿到加碼 |\n|---|---|---|---|---|---|---|');
  for (const st of STRATS) {
    const sh = share[st.name],
      tot = sh.attack + sh.shield + sh.ultimate;
    console.log(`| ${st.name} | ${pct(score[st.name].w, score[st.name].n)} | ${pct(sh.attack, tot)} | ${pct(sh.shield, tot)} | ${pct(sh.ultimate, tot)} | ${pct(sacc[st.name].a, sacc[st.name].n)} | ${(sacc[st.name].w / Math.max(1, sacc[st.name].n / 3)).toFixed(2)} |`);
  }
  console.log(`\n- 場數 ${all}；平均領先換手 ${(swaps / all).toFixed(1)} 次，${pct(swapGames, all)} 的場次換過領先；最後血量差平均 ${((hpDiff / all) * 100).toFixed(0)}%；打倒結束 ${pct(ko, all)}；含突發事件的實際長度 ${(wall / all / 60000).toFixed(1)} 分`);
  console.log(`- 突發事件：贏比較多次加碼的一隊勝率 ${pct(surgeMoreWin, surgeMore)}（${surgeMore} 場有分出多寡）；拿 2 次以上、對方 0 次的一隊勝率 ${pct(surgeSweepWin, surgeSweep)}（${surgeSweep} 場）；第一次事件前領先、最後卻輸了 ${pct(leadSurgeFlip, leadSurge)}`);
  console.log(`- 背水一戰：先觸發（先掉到一半血）的一隊最後贏 ${pct(lowComeback, low)}（${low} 場）`);
  console.log(`- 節奏：刺激事件（大招、突發事件、背水、決戰、號令、重擊）平均間隔 ${(gapSum / gapN / 1000).toFixed(0)} 秒；最長空檔平均 ${(maxGapSum / all / 1000).toFixed(0)} 秒；有 ≥30 秒沒事發生的場次 ${pct(quiet30, all)}，≥60 秒 ${pct(quiet60, all)}；第一次大招或突發事件平均在第 ${(firstSum / all / 1000).toFixed(0)} 秒`);
}
void rng;
