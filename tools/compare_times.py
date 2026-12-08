#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""JR東日本の実時刻（data/jr_times.json）と、アプリの計算（data/routing.json）を突き合わせる。

読み方の注意
  実データは「1本の列車に乗り通したときの時間」なので、その区間の直通最速に近い。
  アプリは乗換を含めた最速を出すので、アプリのほうが短いこと自体はありうる
  （実際に乗り換えたほうが速い区間がある）。
  はっきり問題なのは アプリ > 実際 のほうで、これは確実に長く見積もっている。

使い方: python3 tools/compare_times.py
"""
import json, os, re, math, heapq, collections, statistics, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"[（(〈\[].*?[）)〉\]]", "", s)
    return s.replace("ヶ", "ケ").strip()


def load():
    st = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    jr = json.load(open(os.path.join(ROOT, "data", "jr_times.json"), encoding="utf-8"))
    return st, rt, jr


def shortest(G, TR, SL, src):
    best = {}; h = []
    for L in SL.get(src, [-1]):
        best[(src, L)] = 0; h.append((0, 0, src, L))
    heapq.heapify(h)
    dist = {src: 0}; tr = {src: 0}
    while h:
        d, t, u, L = heapq.heappop(h)
        if d > best.get((u, L), 1e9):
            continue
        if u not in dist or d < dist[u] or (d == dist[u] and t < tr[u]):
            dist[u] = d; tr[u] = t
        for v, w, M in G.get(u, ()):
            ch = M != L
            nd = d + w + (TR if ch else 0)
            if nd < best.get((v, M), 1e9):
                best[(v, M)] = nd; heapq.heappush(h, (nd, t + (1 if ch else 0), v, M))
    return dist, tr


def main():
    st, rt, jr = load()
    byname = {}
    for o in st:
        byname.setdefault(norm(o["name"]), o)
    G = collections.defaultdict(list)
    for u, v, w, ls in rt["edges"]:
        for L in ls:
            G[u].append((v, w, L)); G[v].append((u, w, L))
    TR, SL = rt["transferMinutes"], rt["stationLines"]

    # 出発駅ごとにまとめて計算する
    byfrom = collections.defaultdict(list)
    for p in jr["pairs"]:
        byfrom[p["from"]].append(p)

    rows = []
    miss = set()
    for fname, ps in byfrom.items():
        a = byname.get(norm(fname))
        if not a:
            miss.add(fname); continue
        dist, tr = shortest(G, TR, SL, a["id"])
        for p in ps:
            b = byname.get(norm(p["to"]))
            if not b:
                miss.add(p["to"]); continue
            d = dist.get(b["id"])
            if d is None:
                continue
            rows.append({"from": fname, "to": p["to"], "real": p["min"], "app": d,
                         "tr": tr[b["id"]], "kind": p["kind"], "diff": d - p["min"]})

    print(f"突き合わせたペア: {len(rows)}（列車 {jr['trains']} 本・実データ {len(jr['pairs'])} ペア）")
    if miss:
        print(f"手持ちの駅データに無い駅: {len(miss)}（例 {' '.join(sorted(miss)[:8])}）")
    if not rows:
        return

    over = [r for r in rows if r["diff"] > 0]
    under = [r for r in rows if r["diff"] < 0]
    print(f"\nアプリのほうが長い（＝確実に過大）: {len(over)} 件 ({len(over)*100//len(rows)}%)"
          f"  中央値 +{statistics.median([r['diff'] for r in over]):.0f}分" if over else "")
    print(f"アプリのほうが短い: {len(under)} 件 ({len(under)*100//len(rows)}%)"
          f"  中央値 {statistics.median([r['diff'] for r in under]):.0f}分" if under else "")
    d = [r["diff"] for r in rows]
    print(f"全体のズレ: 中央値 {statistics.median(d):+.0f}分 / 平均 {statistics.mean(d):+.1f}分 "
          f"/ 絶対値の平均 {statistics.mean([abs(x) for x in d]):.1f}分")

    def table(name, keyfn, order=None):
        g = collections.defaultdict(list)
        for r in rows:
            g[keyfn(r)].append(r)
        print(f"\n■ {name}")
        keys = order or sorted(g, key=lambda k: -len(g[k]))
        for k in keys:
            if k not in g or len(g[k]) < 5:
                continue
            v = g[k]
            dd = [x["diff"] for x in v]
            print(f"  {str(k):<22}{len(v):>6}件  ズレ中央値 {statistics.median(dd):+5.0f}分"
                  f"  絶対値平均 {statistics.mean([abs(x) for x in dd]):5.1f}分")

    table("実所要時間の帯ごと", lambda r: ("〜15分" if r["real"] < 15 else "15〜30分" if r["real"] < 30
                                       else "30〜60分" if r["real"] < 60 else "60〜90分" if r["real"] < 90 else "90分〜"),
          ["〜15分", "15〜30分", "30〜60分", "60〜90分", "90分〜"])
    table("アプリが出した乗換回数ごと", lambda r: f"乗換{min(r['tr'],3)}回" + ("以上" if r["tr"] >= 3 else ""))
    table("列車種別ごと", lambda r: r["kind"] or "不明")

    print("\n■ ズレが大きい順（アプリが長すぎるもの 15件）")
    for r in sorted(rows, key=lambda x: -x["diff"])[:15]:
        print(f"  {r['from']:<8}→{r['to']:<10} 実{r['real']:>4}分 アプリ{r['app']:>4}分 "
              f"({r['diff']:+4d}) 乗換{r['tr']}回 [{r['kind']}]")
    print("\n■ ズレが大きい順（アプリが短すぎるもの 15件）")
    for r in sorted(rows, key=lambda x: x["diff"])[:15]:
        print(f"  {r['from']:<8}→{r['to']:<10} 実{r['real']:>4}分 アプリ{r['app']:>4}分 "
              f"({r['diff']:+4d}) 乗換{r['tr']}回 [{r['kind']}]")

    json.dump(rows, open(os.path.join(ROOT, "data", "compare_result.json"), "w", encoding="utf-8"),
              ensure_ascii=False)
    print(f"\n突合結果: data/compare_result.json")


if __name__ == "__main__":
    main()
