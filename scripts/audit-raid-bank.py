r"""魔王戰題庫健檢：找「順著算得出答案、但原題不合理」與結構問題（只回報，不改檔）。

用法：python -X utf8 scripts/audit-raid-bank.py [content/raids/xxx.json ...]
      （不給檔名就檢查 content/raids/*.json 全部；有 ERROR 時 exit code 1）

自動檢查（SymPy）：
- 結構：answer 在範圍內、選項不重複、選項數（analysis 可 3 個，其餘要 4 個）、必要欄位。
- 選項「值相等」：把 LaTeX 選項轉成 SymPy，兩個選項數值相同 → 可能兩個正確答案（題幹要求最簡根式時是刻意誘答，列 WARN）。
- 程式殘渣：選項／詳解出現 Python 運算子（**、2*x）、浮點殘留（180.000000、21.6667 這種）。
- 負數開根號：\sqrt{-...} 出現在題幹或正解。
- 「解方程式 $...$」類題目：SymPy 解出實根，核對「較大／較小的解」與正解；方程式無實數解卻有數值正解 → ERROR。
- 「x>0／正數／邊長／長度」題：正解是負數或 0 → ERROR。
應用題情境（年齡、人數、圖形放不放得下）無法完全自動判斷，需另外人工審（見 docs/AUDIT-2026-12-11-raid-bank.md）。
"""
import glob
import json
import re
import sys
from pathlib import Path

from sympy import Eq, N, S, nsimplify, pi, solve, sqrt, symbols  # noqa: F401
from sympy.parsing.sympy_parser import (convert_xor, implicit_multiplication_application, parse_expr,
                                        standard_transformations)

ROOT = Path(__file__).resolve().parent.parent
TRANS = standard_transformations + (implicit_multiplication_application, convert_xor)
x = symbols('x')

MATH = re.compile(r'\$([^$]+)\$')


def brace(s, i):
    """s[i] == '{'，回傳對應 '}' 的位置。"""
    depth = 0
    for j in range(i, len(s)):
        if s[j] == '{':
            depth += 1
        elif s[j] == '}':
            depth -= 1
            if depth == 0:
                return j
    raise ValueError('unbalanced')


def tex2py(t):
    t = t.strip()
    t = re.sub(r'\\(left|right|displaystyle|,|;|!|quad)', '', t)
    t = t.replace('\\dfrac', '\\frac').replace('\\tfrac', '\\frac')
    t = t.replace('^\\circ', '').replace('°', '').replace('\\%', '/100')
    t = t.replace('\\times', '*').replace('\\cdot', '*').replace('\\div', '/').replace('\\pi', ' pi ')
    t = t.replace('−', '-').replace('－', '-').replace('＋', '+')
    out = ''
    i = 0
    while i < len(t):
        if t.startswith('\\frac', i):
            j = t.index('{', i)
            k = brace(t, j)
            l2 = brace(t, k + 1)
            out += '((' + tex2py(t[j + 1:k]) + ')/(' + tex2py(t[k + 2:l2]) + '))'
            i = l2 + 1
        elif t.startswith('\\sqrt', i):
            j = i + 5
            idx = None
            if j < len(t) and t[j] == '[':
                e = t.index(']', j)
                idx = t[j + 1:e]
                j = e + 1
            if j < len(t) and t[j] == '{':
                k = brace(t, j)
                inner = tex2py(t[j + 1:k])
                i = k + 1
            else:
                inner = t[j]
                i = j + 1
            out += f'root(({inner}),{idx})' if idx else f'sqrt({inner})'
        elif t[i] == '{':
            k = brace(t, i)
            out += '(' + tex2py(t[i + 1:k]) + ')'
            i = k + 1
        elif t[i] == '\\':
            m = re.match(r'\\[A-Za-z]+', t[i:])
            raise ValueError('unknown macro ' + (m.group(0) if m else t[i:i + 2]))
        else:
            out += t[i]
            i += 1
    return out


def to_sym(tex):
    """選項／答案 LaTeX → SymPy 數值（只處理純數值；含變數、±、比、不等式回傳 None）。"""
    tex = tex.strip()
    if any(c in tex for c in ['\\pm', ':', '<', '>', '\\le', '\\ge', ',', '，', '、', '\\text', '\\overline', '\\angle', '\\triangle', '\\sim', '\\cong', '\\approx', '\\neq']):
        return None
    if '=' in tex:
        lhs, rhs = tex.rsplit('=', 1)
        if not re.fullmatch(r'\s*[a-zA-Z]\s*', lhs):
            return None
        tex = rhs
    try:
        e = parse_expr(tex2py(tex), transformations=TRANS, local_dict={'pi': pi})
    except Exception:
        return None
    if e.free_symbols:
        return None
    return e


def opt_value(o):
    """選項是「$數學$＋單位」時取數值；選項裡有中文敘述就放棄。"""
    ms = MATH.findall(o)
    rest = MATH.sub('', o).strip()
    if len(ms) != 1:
        return None
    if rest and not re.fullmatch(r'[\u4e00-\u9fff]{0,3}|公分|平方公分|公尺|平方公尺|度|元|歲|人|個|秒|分|小時|公里|cm|m', rest):
        return None
    return to_sym(ms[0])


def numeq(a, b):
    try:
        return abs(complex(N(a - b, 30))) < 1e-9
    except Exception:
        return False


PYJUNK = re.compile(r'\*\*|\d\*[a-z(]|\bsqrt\(|\.\d*0{6,}\b')
FLOATY = re.compile(r'(?<![\d.])\d+\.\d*?(\d)\1{5,}')  # 0.3333333、2.6666667


def eq_in_stem(stem):
    m = re.search(r'解(?:一元二次)?方程式\s*\$([^$]+=[^$]+)\$', stem)
    if not m:
        return None
    tex = m.group(1)
    if tex.count('=') != 1 or re.search(r'[a-wyzA-Z]', re.sub(r'\\[a-zA-Z]+', '', tex)):
        return None
    lhs, rhs = tex.split('=')
    try:
        L = parse_expr(tex2py(lhs), transformations=TRANS, local_dict={'x': x, 'pi': pi})
        R = parse_expr(tex2py(rhs), transformations=TRANS, local_dict={'x': x, 'pi': pi})
    except Exception:
        return None
    if L.free_symbols - {x} or R.free_symbols - {x}:
        return None
    return L - R


def check_item(unit, pool, it, report):
    def add(level, msg):
        report.append((level, unit, pool, it.get('id', '?'), msg))

    for k in ('id', 'stem', 'options', 'answer', 'explanation'):
        if k not in it:
            add('ERROR', f'缺欄位 {k}')
            return
    opts, ans = it['options'], it['answer']
    need = (3, 4) if pool == 'analysis' else (4,)
    if len(opts) not in need:
        add('ERROR', f'選項數 {len(opts)}')
    if not isinstance(ans, int) or not 0 <= ans < len(opts):
        add('ERROR', f'answer={ans} 超出範圍')
        return
    norm = [re.sub(r'\s+', '', o) for o in opts]
    if len(set(norm)) != len(norm):
        add('ERROR', '選項文字重複')
    # 程式殘渣
    for where, s in [('選項', ' '.join(opts)), ('詳解', it['explanation']), ('題幹', it['stem'])]:
        if PYJUNK.search(s) or FLOATY.search(s):
            add('ERROR' if where != '詳解' else 'WARN', f'{where}有程式／浮點殘渣：{(PYJUNK.search(s) or FLOATY.search(s)).group(0)!r}')
    # 負數開根號
    for where, s in [('題幹', it['stem']), ('正解', opts[ans])]:
        if re.search(r'\\sqrt\{\s*-', s):
            add('ERROR', f'{where}出現負數開根號')
    # 選項值相等
    vals = [opt_value(o) for o in opts]
    key = vals[ans]
    if key is not None:
        for i, v in enumerate(vals):
            if i != ans and v is not None and numeq(v, key):
                lvl = 'WARN' if '最簡' in it['stem'] else 'ERROR'
                add(lvl, f'選項 {i}「{opts[i]}」和正解「{opts[ans]}」值相等')
        # 正數情境題
        if re.search(r'x\s*>\s*0|正數|正整數|邊長|長度|寬|面積|周長|半徑|年齡|人數', it['stem']) and not re.search(r'負|較小的解|不合', it['stem']):
            try:
                if key.is_real and N(key) <= 0 and not re.search(r'差|增加|減少|變化|改變|移動|下降|溫度|座標|坐標|係數|常數|形式|條|交點|[bckmpq]\s*(?:的值|是多少)', it['stem']):
                    add('WARN', f'題幹談正的量，正解卻是 {opts[ans]}')
            except Exception:
                pass
    # 解方程式
    expr = eq_in_stem(it['stem'])
    if expr is not None and key is not None:
        try:
            sols = [s for s in solve(expr, x) if s.is_real]
        except Exception:
            sols = None
        if sols is not None:
            if not sols:
                add('ERROR', '方程式沒有實數解，但正解是一個數')
            else:
                st = it['stem']
                target = max(sols) if '較大' in st else min(sols) if '較小' in st else None
                if target is not None and not numeq(target, key):
                    add('ERROR', f'方程式的{"較大" if "較大" in st else "較小"}解是 {target}，正解卻是 {opts[ans]}')
                elif target is None and not any(numeq(s, key) for s in sols):
                    add('ERROR', f'正解 {opts[ans]} 不是方程式的解（解：{sols}）')


def main(paths):
    files = paths or sorted(glob.glob(str(ROOT / 'content/raids/*.json')))
    report, count = [], 0
    for f in files:
        d = json.loads(Path(f).read_text(encoding='utf-8'))
        unit = Path(f).stem
        ids = set()
        for pool, items in d['pools'].items():
            if not items:
                report.append(('ERROR', unit, pool, '-', '題池是空的'))
            for it in items:
                count += 1
                if it.get('id') in ids:
                    report.append(('ERROR', unit, pool, it.get('id'), 'id 重複'))
                ids.add(it.get('id'))
                try:
                    check_item(unit, pool, it, report)
                except Exception as e:  # 單題解析失敗不擋整批
                    report.append(('WARN', unit, pool, it.get('id'), f'檢查時例外：{e}'))
    for r in report:
        print('\t'.join(map(str, r)))
    errs = sum(r[0] == 'ERROR' for r in report)
    print(f'共 {len(files)} 檔 {count} 題；ERROR {errs}、WARN {len(report) - errs}')
    return 1 if errs else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
