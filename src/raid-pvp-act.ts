// 紅藍魔王對決學生的操作（選角色、選招抽題、作答、隊長號令、署名）：送伺服器、回應回來後改本機畫面。
// 相依的東西由 initPvpAct 注入（和 src/raid-act.ts 同一個做法）。
import type { PvpView } from '../shared/types';
import { pvpBusy, pvpFlashHtml, pvpLocal, type PvpAnswerResult } from './raid-pvp-ui';

type Mine = NonNullable<PvpView['mine']>;
type Question = NonNullable<Mine['question']>;
export interface PvpActDeps {
  api<T>(path: string, method: string, body: unknown): Promise<T>;
  view(): { session: { id: string; revision: number }; pvp?: PvpView } | null | undefined;
  route(): number;
  refresh(): void;
  resync(): void;
  toast(message: string, error?: boolean): void;
  playCorrect(): void;
}
let D: PvpActDeps;
export function initPvpAct(d: PvpActDeps) {
  D = d;
}
/** 這一場看過最新的 revision（操作回應與推送都算；和 src/raid-act.ts 同一個做法）：比它舊的推送不蓋掉本機的題目、署名。 */
const newest = { run: '', rev: 0 };
export function pvpRevisionOf(run: string) {
  return newest.run === run ? newest.rev : 0;
}
function notePvpRevision(run: string, rev: number) {
  if (newest.run !== run) Object.assign(newest, { run, rev });
  else newest.rev = Math.max(newest.rev, rev);
}

export async function pvpAct(act: string, el: { dataset: DOMStringMap }) {
  const view0 = D.view();
  const v = view0?.pvp;
  if (!v || !view0 || pvpBusy(v)) return;
  const sessionId = view0.session.id,
    route = D.route(),
    run = v.run.id;
  const path = `/sessions/${sessionId}/pvp`;
  // 回應晚到時已經換畫面、換課堂或換一場：結果不套用
  const live = () => {
    const cur = D.view();
    return route === D.route() && cur?.session.id === sessionId && cur.pvp?.run.id === run;
  };
  const mine = (): Mine => {
    const cur = D.view()!.pvp!;
    return (cur.mine ||= { team: v.mine?.team || 'red', captain: false });
  };
  // 回應比畫面上的正式狀態舊（較新的推送或較新的回應先到）：不套用
  const fresh = (rev: number | undefined) => {
    if (typeof rev !== 'number') return true;
    const ok = rev >= D.view()!.session.revision && rev >= pvpRevisionOf(run);
    notePvpRevision(run, rev);
    return ok;
  };
  const req: NonNullable<typeof pvpLocal.sending> = { run, route };
  pvpLocal.sending = req;
  try {
    if (act === 'pvp-role') {
      const r = await D.api<{ role: Mine['role']; roleAt?: number; revision?: number }>(path, 'POST', { runId: run, op: 'role', role: el.dataset.role });
      if (live() && fresh(r.revision)) {
        mine().role = r.role;
        if (r.roleAt) mine().roleAt = r.roleAt;
      }
    } else if (act === 'pvp-draw') {
      const r = await D.api<{ question: Question; revision?: number }>(path, 'POST', { runId: run, op: 'draw', kind: el.dataset.kind });
      if (live() && fresh(r.revision)) {
        mine().question = r.question;
        pvpLocal.flash = '';
      }
    } else if (act === 'pvp-order') {
      await D.api(path, 'POST', { runId: run, op: 'order', kind: el.dataset.kind });
      if (live()) D.toast('號令已送出！隊友的按鈕會發光');
    } else if (act === 'pvp-sign') {
      const input = document.querySelector<HTMLInputElement>('#pvp-sign-input');
      const r = await D.api<{ sign: string; revision?: number }>(path, 'POST', { runId: run, op: 'sign', sign: input?.value || '' });
      if (live() && fresh(r.revision)) {
        const cur = D.view()!.pvp!;
        const team = cur.mine?.team;
        if (team) {
          if (r.sign) cur.run.sign[team] = r.sign;
          else delete cur.run.sign[team];
        }
        if (input) input.value = '';
        D.toast(r.sign ? `署名：「${r.sign}」` : '署名已清除');
      }
    } else {
      const q = v.mine?.question;
      if (!q) return;
      const choice = Number(el.dataset.choice);
      // 按的是畫面上那一次出的題嗎（另一個分頁重抽了同一題、畫面還沒重畫）：不送，先重畫成新的選項
      if (el.dataset.tok !== undefined && el.dataset.tok !== String(q.tok ?? '')) return;
      // 先顯示再同步：送出前就把選的標成已選、整排鎖住
      Object.assign(req, { q: q.id, tok: q.tok, choice });
      D.refresh();
      const r = await D.api<PvpAnswerResult & { revision?: number }>(path, 'POST', { runId: run, op: 'answer', choice, q: q.id, tok: q.tok });
      if (!live()) return;
      const m = mine();
      const ok = fresh(r.revision);
      // 畫面上已經是另一題（另一個分頁換過題）、或較新的畫面已經是另一次作答的冷卻（另一個分頁答完別題）：
      // 這一題的回饋與音效不再顯示，免得和別題的結果混在一起
      const otherLock = !ok && !!m.lockUntil && m.lockUntil > Date.now() && m.lockUntil !== r.lockUntil;
      const newer = (!!m.question && !(m.question.id === q.id && m.question.tok === q.tok)) || otherLock;
      if (!newer) {
        if (r.correct) D.playCorrect();
        pvpLocal.flash = pvpFlashHtml(r, q.options);
        pvpLocal.flashRun = run;
      }
      // 題目與冷卻：回應比畫面上的狀態舊（別人的操作推送先到）就以推送為準
      if (ok) {
        if (!newer) delete m.question;
        if (r.lockUntil) m.lockUntil = r.lockUntil;
      }
    }
  } catch (e) {
    if (live()) D.toast(e instanceof Error ? e.message : '送出失敗，請再試一次', true);
    // 被擋下（例如突發事件開始了、題目不算）：畫面上還是送出的那一題才拿掉（已經換成較新的題就不動），以伺服器為準
    if (live() && act === 'pvp-answer') {
      const m = mine();
      if (m.question && m.question.id === req.q && m.question.tok === req.tok) delete m.question;
    }
    D.resync();
  } finally {
    if (pvpLocal.sending === req) pvpLocal.sending = null;
    D.refresh();
  }
}
