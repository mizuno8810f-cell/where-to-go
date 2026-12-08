#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""所要時間を実測と突き合わせるための検証ペアを選ぶ。

ねらい
  アプリの計算（data/routing.json）が実際とどれだけズレるかを測る。
  そのためには、偏りのないペアを選ばないと意味がない。次の3つで層を作り、
  各層から均等に取る。

    ① 距離帯        … 近い/中くらい/遠い/とても遠い
    ② 出発駅の性格  … 都心ターミナル / 副都心・準ターミナル / 郊外の拠点 / 住宅地・ローカル
    ③ 乗換回数      … 0回 / 1回 / 2回以上

  さらに、ズレが見つかったときに原因を直せるよう、
    ・経路に出てくる路線がなるべく多く登場すること
    ・4都県すべてが出発地にも到着地にも入ること
  を満たすように選ぶ。

使い方: python3 tools/sample_pairs.py > /dev/null   （出力は data/verify_pairs.json）
"""
import json, os, math, heapq, collections, random, re, zipfile, unicodedata

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
N02_ZIP = os.path.join(ROOT, ".cache", "N02-25_GML.zip")
STATION_GEOJSON = "N02-25_GML/UTF-8/N02-25_Station.geojson"
OUT = os.path.join(ROOT, "data", "verify_pairs.json")
N_PAIRS = 200
SEED = 20261208

TOKYO_ST = (139.7671, 35.6812)      # 東京駅。ここからの距離で都心度をはかる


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


def load_positions(stations):
    with zipfile.ZipFile(N02_ZIP) as z:
        data = json.loads(z.read(STATION_GEOJSON).decode("utf-8"))
    byname = collections.defaultdict(list)
    for f in data["features"]:
        g = f["geometry"]; c = g["coordinates"]
        if g["type"] == "LineString":
            lon = sum(p[0] for p in c) / len(c); lat = sum(p[1] for p in c) / len(c)
        else:
            lon, lat = c[0], c[1]
        if not (138.6 < lon < 140.9 and 34.7 < lat < 36.9):
            continue
        byname[norm(f["properties"]["N02_005"])].append((lon, lat))
    pos = {}
    for o in stations:
        fs = byname.get(norm(o["name"]))
        if fs:
            pos[o["id"]] = (sum(p[0] for p in fs) / len(fs), sum(p[1] for p in fs) / len(fs))
    return pos


def shortest(route, src):
    G, TR, SL = route["G"], route["transferMinutes"], route["stationLines"]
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


# 出発駅の性格。利用の実態に合わせて4種類に分ける。
ORIGIN_GROUPS = {
    "都心ターミナル": "新宿 東京 渋谷 池袋 品川 上野",
    "副都心・準ターミナル": "北千住 吉祥寺 立川 町田 蒲田 錦糸町 中野 自由が丘",
    "郊外の拠点": "横浜 大宮(埼玉) 千葉 船橋 八王子 所沢 柏 藤沢 川越 大船 本厚木 春日部",
    "住宅地・ローカル": "たまプラーザ 浦和 市川 三鷹 国分寺 新浦安 戸田公園 鶴見 草加 稲毛 "
                        "小田原 熊谷 成田 木更津 高尾 秩父 館山 青梅",
}
BANDS = [("〜15分", 0, 15), ("15〜30分", 15, 30), ("30〜45分", 30, 45),
         ("45〜60分", 45, 60), ("60〜90分", 60, 90), ("90分〜", 90, 10 ** 9)]


def main():
    stations = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    byid = {o["id"]: o for o in stations}
    byname = {o["name"]: o for o in stations}
    G = collections.defaultdict(list)
    for u, v, w, ls in rt["edges"]:
        for L in ls:
            G[u].append((v, w, L)); G[v].append((u, w, L))
    route = {"G": G, "transferMinutes": rt["transferMinutes"], "stationLines": rt["stationLines"]}
    pos = load_positions(stations)
    rng = random.Random(SEED)

    origins = []
    for grp, names in ORIGIN_GROUPS.items():
        for n in names.split():
            o = byname.get(n)
            if o:
                origins.append((grp, o))
            else:
                print(f"⚠ 出発駅の候補にない: {n}")
    print(f"出発駅 {len(origins)} 駅 / 4分類")

    # 各出発駅から全駅への所要時間を出し、層ごとに候補を貯める
    pool = collections.defaultdict(list)
    for grp, o in origins:
        dist, tr = shortest(route, o["id"])
        for s in stations:
            if s["id"] == o["id"]:
                continue
            d = dist.get(s["id"])
            if d is None:
                continue
            band = next(b for b, lo, hi in BANDS if lo <= d < hi)
            trb = "乗換0回" if tr[s["id"]] == 0 else ("乗換1回" if tr[s["id"]] == 1 else "乗換2回以上")
            # 行き先も性格を分ける（知名度と都心からの距離）
            dk = gc_km(pos[s["id"]], TOKYO_ST) if s["id"] in pos else 99
            dgrp = ("都心" if dk < 8 else "近郊" if dk < 25 else "郊外" if dk < 50 else "遠郊")
            pool[(grp, band, trb)].append({
                "from": o["name"], "to": s["name"], "fromGroup": grp,
                "toGroup": dgrp, "band": band, "trBand": trb,
                "appMin": d, "appTransfers": tr[s["id"]],
                "toArea": s["area"], "toPr": s["searchPriority"],
            })

    keys = sorted(pool)
    print(f"層の数: {len(keys)}（出発4分類 × 距離6帯 × 乗換3段階 のうち実在するもの）")
    picked, used_pairs = [], set()
    # 層をぐるぐる回して1件ずつ取る。路線の網羅のため、まだ出ていない行き先を優先する。
    seen_to = collections.Counter()
    while len(picked) < N_PAIRS:
        progress = False
        for k in keys:
            if len(picked) >= N_PAIRS:
                break
            cands = pool[k]
            if not cands:
                continue
            cands.sort(key=lambda c: (seen_to[c["to"]], rng.random()))
            c = None
            for x in cands:
                if (x["from"], x["to"]) not in used_pairs:
                    c = x; break
            if not c:
                continue
            cands.remove(c)
            used_pairs.add((c["from"], c["to"]))
            seen_to[c["to"]] += 1
            picked.append(c); progress = True
        if not progress:
            break

    print(f"\n選んだペア: {len(picked)}")
    for name, key in [("出発駅の性格", "fromGroup"), ("距離帯", "band"),
                      ("乗換", "trBand"), ("行き先の性格", "toGroup"), ("行き先の都県", "toArea")]:
        c = collections.Counter(p[key] for p in picked)
        print(f"  {name}: " + " / ".join(f"{k} {v}" for k, v in sorted(c.items(), key=lambda x: -x[1])))
    print(f"  ユニークな行き先: {len(set(p['to'] for p in picked))} 駅")
    print(f"  ユニークな出発駅: {len(set(p['from'] for p in picked))} 駅")

    for i, p in enumerate(picked):
        p["no"] = i + 1
        p["realMin"] = None      # 調べた実所要時間（分）
        p["realNote"] = None     # 根拠の抜粋
        p["sources"] = []        # 出典URL
    json.dump(picked, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    print(f"\n書き込みました: {OUT}")


if __name__ == "__main__":
    main()
