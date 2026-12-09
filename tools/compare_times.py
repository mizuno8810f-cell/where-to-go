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
import json, os, re, math, heapq, collections, statistics, unicodedata, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N02_ZIP = os.path.join(ROOT, ".cache", "N02-25_GML.zip")
MAX_KMH = 130          # 在来線でこれを超えるのはありえない＝同名異駅の取り違え


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"[（(〈\[].*?[）)〉\]]", "", s)
    return s.replace("ヶ", "ケ").strip()


def gc_km(a, b):
    (x1, y1), (x2, y2) = a, b
    R, p = 6371.0, math.pi / 180
    return 2 * R * math.asin(math.sqrt(
        math.sin((y2 - y1) * p / 2) ** 2
        + math.cos(y1 * p) * math.cos(y2 * p) * math.sin((x2 - x1) * p / 2) ** 2))


# 別に料金が要る列車（これらは経路に使わない）。会社によって呼び方が違う。
#   JR … 新幹線・特急（あずさ、成田エクスプレス等）・ライナー
#   京王 … 京王ライナーのみ。京王の「特急」は追加料金が要らない
# 全国の時刻表を使うJRだけ、同名異駅の取り違えを避ける必要がある。
# 事業者限定のデータ（京王など）はその会社の駅しか出てこないので対象外。
NATIONWIDE = {"jr_times.json"}

# 実測の時刻データ。各社ごとに tools/fetch_*.py が作る。
REAL_FILES = ("jr_times.json", "keio_times.json", "keikyu_times.json",
              "seibu_times.json", "keisei_times.json")

# 別料金が要る列車。京急の特急・快特は追加料金なしなので、有料は
# ウィング号（座席指定）だけ。
PAID_KINDS = {"jr_times.json": ("新幹線", "特急", "ライナー"),
              "keio_times.json": ("ライナー",),
              "keikyu_times.json": ("ウィング",),
              # 西武のレッドアロー／ラビュー・S-TRAIN・拝島ライナー、
              # 京成のスカイライナー等は別料金
              "seibu_times.json": ("特急", "S-TRAIN", "ライナー"),
              "keisei_times.json": ("ライナー", "スカイライナー")}


def is_paid(kind, src):
    return any(x in (kind or "") for x in PAID_KINDS.get(src, ("新幹線", "特急", "ライナー")))


def ambiguous_names():
    """全国に同名の駅が離れて存在する駅名を洗い出す。
       JR の時刻表は全国ぶんなので、たとえば高崎線の「井野」（群馬）を
       こちらの「井野」（千葉）と取り違えてしまう。そういう名前は使わない。"""
    with zipfile.ZipFile(N02_ZIP) as z:
        data = json.loads(z.read("N02-25_GML/UTF-8/N02-25_Station.geojson").decode("utf-8"))
    byname = collections.defaultdict(list)
    for f in data["features"]:
        g = f["geometry"]; c = g["coordinates"]
        if g["type"] == "LineString":
            lon = sum(x[0] for x in c) / len(c); lat = sum(x[1] for x in c) / len(c)
        else:
            lon, lat = c[0], c[1]
        byname[norm(f["properties"]["N02_005"])].append((lon, lat))
    bad = set()
    for n, pts in byname.items():
        clusters = []
        for pt in pts:
            for cl in clusters:
                if gc_km(cl[0], pt) < 20:
                    break
            else:
                clusters.append([pt])
            if len(clusters) > 1:
                bad.add(n); break
    return bad


def load():
    st = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    jr = {"trains": 0, "pairs": []}
    for f in REAL_FILES:
        p = os.path.join(ROOT, "data", f)
        if os.path.exists(p):
            d = json.load(open(p, encoding="utf-8"))
            jr["trains"] += d.get("trains", 0)
            for x in d.get("pairs", []):
                x["src"] = f
            jr["pairs"].extend(d.get("pairs", []))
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
            # 乗換は u 駅で起きる（u まで L で来て、u から M に乗る）
            nd = d + w + (TR(u) if ch else 0)
            if nd < best.get((v, M), 1e9):
                best[(v, M)] = nd; heapq.heappush(h, (nd, t + (1 if ch else 0), v, M))
    return dist, tr


def main():
    st, rt, jr = load()
    byname = {}
    for o in st:
        byname.setdefault(norm(o["name"]), o)
    G = collections.defaultdict(list)
    for u, v, w, L in rt["edges"]:
        G[u].append((v, w, L)); G[v].append((u, w, L))
    TR0, SL = rt["transferMinutes"], rt["stationLines"]
    # キーの型はグラフ（stationLines / edges）と同じにする
    TRAT = rt.get("transferAt", {})
    TR = lambda u: TRAT.get(u, TR0)

    # 出発駅ごとにまとめて計算する
    byfrom = collections.defaultdict(list)
    for p in jr["pairs"]:
        byfrom[p["from"]].append(p)

    pos = {k: tuple(v) for k, v in rt.get("pos", {}).items()}
    amb = ambiguous_names()
    print(f"全国に同名の駅がある駅名: {len(amb)} 件（取り違えを避けるため使わない）")
    rows = []
    miss = set()
    skipped = collections.Counter()
    for fname, ps in byfrom.items():
        if norm(fname) in amb and any(x.get("src", "jr_times.json") in NATIONWIDE for x in ps):
            ps = [x for x in ps if x.get("src", "jr_times.json") not in NATIONWIDE]
            skipped["全国に同名の駅がある"] += 1
            if not ps:
                continue
        a = byname.get(norm(fname))
        if not a:
            miss.add(fname); continue
        dist, tr = shortest(G, TR, SL, a["id"])
        for p in ps:
            if norm(p["to"]) in amb and p.get("src", "jr_times.json") in NATIONWIDE:
                skipped["全国に同名の駅がある"] += 1; continue
            b = byname.get(norm(p["to"]))
            if not b:
                miss.add(p["to"]); continue
            if b["id"] == a["id"]:
                skipped["同じ駅（山手線などの一周）"] += 1; continue
            # 新幹線と特急は別に特急券が要る。おでかけの足として前提にしないので
            # アプリは経路に使わない。比較からも外す。
            if is_paid(p.get("kind"), p.get("src", "jr_times.json")):
                skipped["別料金の列車（新幹線・特急・ライナー）"] += 1; continue
            d = dist.get(b["id"])
            if d is None:
                continue
            # 同名異駅の取り違えを落とす（在来線でありえない速度になる）
            if a["id"] in pos and b["id"] in pos:
                km = gc_km(pos[a["id"]], pos[b["id"]]) * 1.18
                if p["min"] > 0 and km / (p["min"] / 60.0) > MAX_KMH:
                    skipped["同名異駅の取り違え"] += 1; continue
            rows.append({"from": fname, "to": p["to"], "real": p["min"], "app": d,
                         "tr": tr[b["id"]], "kind": p["kind"], "diff": d - p["min"]})

    print(f"突き合わせたペア: {len(rows)}（列車 {jr['trains']} 本・実データ {len(jr['pairs'])} ペア）")
    if miss:
        print(f"手持ちの駅データに無い駅: {len(miss)}（関東以外。例 {' '.join(sorted(miss)[:6])}）")
    for k, v in skipped.most_common():
        print(f"  除外 {k}: {v} 件")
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

    adj = [r for r in rows if r["real"] <= 4]
    if adj:
        da = [r["diff"] for r in adj]
        print(f"\n■ 隣り合う駅（実4分以内 {len(adj)}件）＝ここは実測が最速で確実")
        print(f"   ズレ中央値 {statistics.median(da):+.0f}分 / 絶対値平均 {statistics.mean([abs(x) for x in da]):.1f}分"
              f" / ぴったり一致 {sum(1 for x in da if x == 0)*100//len(da)}%")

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
