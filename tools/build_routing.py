#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""所要時間の経路データ（data/routing.json）を作る。

背景
  これまでは data/adjacency.json の駅間時間を単純に足していた。駅間時間そのものは
  正しいのだが、次の3つが抜けていて、近距離は短すぎ・遠距離は長すぎになっていた。

    ① 乗換の時間と待ち時間が0だった
    ② 急行・快速・特急が考慮されず、全区間が各駅停車だった
    ③ 路線が途中で途切れていた（46/119路線）。間の駅がデータに無く橋渡しも無いため、
       たとえば新宿から町田へ小田急で直通できず、遠回りの経路しか出せなかった

  国土数値情報（国土交通省）の鉄道データ N02 には、全国の駅の座標・路線名・運営会社が
  入っている。これを使って①②③を解消する。

やること
  1. N02 をダウンロードし、手持ちの1518駅に突き合わせる（表記ゆれを正規化して全件一致）
  2. 駅ごとの「乗っている路線」を確定する → 乗換が数えられる
  3. 途切れている路線を、駅の座標とその路線の実績速度でつなぐ
  4. 国土数値情報は「線路名称」なので、実際に乗る「運転系統」（湘南新宿ラインなど）を足す
  5. 同一路線を一定距離以上走る主要駅どうしを、速達列車として直結する

出典: 国土数値情報（鉄道データ N02-25）国土交通省
使い方: python3 tools/build_routing.py
"""
import json, os, sys, math, re, zipfile, collections, statistics, unicodedata
import urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache")
N02_URL = "https://nlftp.mlit.go.jp/ksj/gml/data/N02/N02-25/N02-25_GML.zip"
N02_ZIP = os.path.join(CACHE, "N02-25_GML.zip")
STATION_GEOJSON = "N02-25_GML/UTF-8/N02-25_Station.geojson"
OUT = os.path.join(ROOT, "data", "routing.json")

# ---- 調整つまみ（実所要時間15件との誤差が最小になる値）-------------------
TRANSFER_MIN = 5      # 乗換1回の加算（ホーム間の徒歩＋待ち）。駅によらず一律。
# 駅ごとに変える案（乗り入れ路線が多い駅ほど長くする。東京駅の上野東京ライン↔
# 総武快速は地上と地下5階で実際10分前後かかる）は試して、やめた。
# Yahoo乗換案内と比べた8件では平均誤差が 2.6分→1.5分 と良くなるが、
# JR東日本の実時刻 12,492ペアでは「アプリのほうが長い（確実に過大）」が
# 38%→51%、絶対値平均が 4.8分→5.9分 と悪化した。大きい方のデータを採る。
EXPRESS_MIN_KM = 16   # これ以上の距離を同一路線で走るとき、速達列車を考える
# 速達の表定速度の上限。JR東日本の実時刻 7,684件（16km以上を直通した列車）から
# 求めた値。全種別の中央値 47.6 km/h、快速系の中央値 46.5、特別快速 61.1。
# 実際に確かめられる例とも合う（小田急 新宿→小田原 快速急行 82.5km を 90分＝55km/h、
# 中央線 新宿→高尾 特快 42.8km を 45分＝57km/h）。
EXPRESS_MAX_KMH = 62
EXPRESS_RATE = 1.6    # 速達は各停の何倍の表定速度か（上限に当たることが多い）
DETOUR = 1.18         # 直線距離 → 線路距離のおおよその係数
KANTO = (138.6, 140.9, 34.7, 36.9)   # 経度min,max 緯度min,max

# 新幹線はおでかけの足にしない（運賃が別格）
def is_excluded(line):
    return "新幹線" in line

# 速達列車があるのは本線系。地下鉄・路面電車・モノレールは原則すべて各駅停車。
NO_EXPRESS = ("東京地下鉄|", "東京都|", "横浜市|", "東京モノレール|", "ゆりかもめ|",
              "東京臨海高速鉄道|", "埼玉新都市交通|", "千葉都市モノレール|",
              "多摩都市モノレール|", "舞浜リゾートライン|", "横浜シーサイドライン|",
              "江ノ島電鉄|")

# 国土数値情報は「線路名称」なので、実際に乗る「運転系統」が存在しない。
# 東京駅に中央線が無い、湘南新宿ラインが無い、など実感と大きくズレるので足す。
SERVICES = {
 "JR|湘南新宿ライン": "大宮(埼玉) 浦和 赤羽 池袋 新宿 渋谷 恵比寿 大崎 西大井 武蔵小杉 "
                      "横浜 戸塚 大船 藤沢 辻堂 茅ケ崎 平塚 小田原 北鎌倉 鎌倉 逗子",
 "JR|埼京線": "大宮(埼玉) 与野本町 北戸田 戸田公園 浮間舟渡 赤羽 池袋 新宿 渋谷 大崎 "
              "大井町 東京テレポート 国際展示場 新木場",
 "JR|上野東京ライン": "大宮(埼玉) 赤羽 上野 東京 品川 川崎 横浜 戸塚 大船 藤沢 平塚 小田原",
 "JR|横須賀・総武快速線": "久里浜 逗子 鎌倉 北鎌倉 大船 戸塚 横浜 武蔵小杉 品川 東京 "
                          "錦糸町 船橋 津田沼 稲毛 千葉",
 "JR|中央線快速": "東京 神田 御茶ノ水 四ツ谷 新宿 中野 高円寺 阿佐ケ谷 荻窪 吉祥寺 三鷹 "
                  "武蔵小金井 国分寺 立川 日野 八王子 高尾",
}


def norm(s):
    """駅名の表記ゆれを吸収する（ヶ/ケ、全角、括弧つきの補足）"""
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"[（(〈\[].*?[）)〉\]]", "", s)
    return s.replace("ヶ", "ケ").strip()


def great_circle_km(a, b):
    (x1, y1), (x2, y2) = a, b
    R, p = 6371.0, math.pi / 180
    return 2 * R * math.asin(math.sqrt(
        math.sin((y2 - y1) * p / 2) ** 2
        + math.cos(y1 * p) * math.cos(y2 * p) * math.sin((x2 - x1) * p / 2) ** 2))


def download():
    os.makedirs(CACHE, exist_ok=True)
    if os.path.exists(N02_ZIP) and os.path.getsize(N02_ZIP) > 1_000_000:
        print(f"キャッシュを使います: {N02_ZIP}")
        return
    print(f"国土数値情報をダウンロード中: {N02_URL}")
    urllib.request.urlretrieve(N02_URL, N02_ZIP)
    print(f"  {os.path.getsize(N02_ZIP):,} バイト")


def load_n02():
    with zipfile.ZipFile(N02_ZIP) as z:
        data = json.loads(z.read(STATION_GEOJSON).decode("utf-8"))
    out = []
    for f in data["features"]:
        g = f["geometry"]
        c = g["coordinates"]
        if g["type"] == "LineString":
            lon = sum(p[0] for p in c) / len(c)
            lat = sum(p[1] for p in c) / len(c)
        else:
            lon, lat = c[0], c[1]
        if not (KANTO[0] < lon < KANTO[1] and KANTO[2] < lat < KANTO[3]):
            continue
        p = f["properties"]
        line = f'{p["N02_004"]}|{p["N02_003"]}'
        if is_excluded(line):
            continue
        out.append({"name": p["N02_005"], "line": line, "lon": lon, "lat": lat})
    print(f"関東圏の駅フィーチャ: {len(out)}")
    return out


def resolve_positions(n02, stations, neighbours):
    """手持ちの駅に座標と路線を割り当てる。
       同名異駅（東京の小川町と埼玉の小川町など）があるので、
       隣接駅との距離が最小になる候補を反復で選ぶ。"""
    byname = collections.defaultdict(list)
    for k in n02:
        byname[norm(k["name"])].append(k)

    spots = {}
    for n, fs in byname.items():
        ss = []
        for f in fs:
            pt = (f["lon"], f["lat"])
            for s in ss:
                if great_circle_km(s["pt"], pt) < 1.2:
                    s["pts"].append(pt); s["lines"].add(f["line"]); break
            else:
                ss.append({"pt": pt, "pts": [pt], "lines": {f["line"]}})
        for s in ss:
            s["pt"] = (sum(p[0] for p in s["pts"]) / len(s["pts"]),
                       sum(p[1] for p in s["pts"]) / len(s["pts"]))
        spots[n] = ss

    missing = [o["name"] for o in stations if norm(o["name"]) not in spots]
    if missing:
        print(f"⚠ 国土数値情報に見つからない駅 {len(missing)}: {' '.join(missing[:20])}")
    cand = {o["id"]: spots.get(norm(o["name"]), []) for o in stations}
    pos = {i: (c[0]["pt"] if c else None) for i, c in cand.items()}
    amb = [i for i, c in cand.items() if len(c) > 1]
    for _ in range(12):
        moved = 0
        for i in amb:
            ns = [pos[j] for j in neighbours[i] if pos.get(j)]
            if not ns:
                continue
            best = min(cand[i], key=lambda s: sum(great_circle_km(s["pt"], p) for p in ns))
            if best["pt"] != pos[i]:
                pos[i] = best["pt"]; moved += 1
        if not moved:
            break
    print(f"同名の候補が複数あった駅: {len(amb)}（隣接駅との距離で確定）")
    lines = {}
    for i, c in cand.items():
        if not c:
            lines[i] = set(); continue
        s = min(c, key=lambda s: great_circle_km(s["pt"], pos[i]))
        lines[i] = set(s["lines"])
    return pos, lines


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


def ambiguous_station_names():
    """全国に同名の駅が離れて存在する駅名。JRの時刻表は全国ぶんなので、
       高崎線の「井野」（群馬）をこちらの「井野」（千葉）と取り違えてしまう。"""
    with zipfile.ZipFile(N02_ZIP) as z:
        data = json.loads(z.read(STATION_GEOJSON).decode("utf-8"))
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
        cl = []
        for pt in pts:
            if not any(great_circle_km(c0, pt) < 20 for c0 in cl):
                cl.append(pt)
            if len(cl) > 1:
                bad.add(n); break
    return bad


def _observed_line_speed(stations, lines, pos):
    """実測の時刻表から、路線ごとに実際に出ている最高の表定速度（km/h）を出す。

    速達の見積もりの上限として使う。1本の列車が EXPRESS_MIN_KM 以上を
    乗り通した記録だけを見るので、乗り継ぎの待ち時間は入っていない。
    別料金の列車（新幹線・特急・ライナー）は除く。
    """
    bynorm = {}
    for o in stations:
        bynorm.setdefault(norm(o["name"]), o)
    amb = ambiguous_station_names()
    best, why = {}, {}
    for f in REAL_FILES:
        path = os.path.join(ROOT, "data", f)
        if not os.path.exists(path):
            continue
        for pr in json.load(open(path, encoding="utf-8")).get("pairs", []):
            na, nb_ = norm(pr["from"]), norm(pr["to"])
            if na == nb_ or not pr.get("min"):
                continue
            if f in NATIONWIDE and (na in amb or nb_ in amb):
                continue
            if is_paid(pr.get("kind"), f):
                continue
            oa, ob = bynorm.get(na), bynorm.get(nb_)
            if not oa or not ob:
                continue
            pa, pb = pos.get(oa["id"]), pos.get(ob["id"])
            if not pa or not pb:
                continue
            d = great_circle_km(pa, pb) * DETOUR
            if d < EXPRESS_MIN_KM:
                continue
            kmh = d / (pr["min"] / 60.0)
            for L in lines[oa["id"]] & lines[ob["id"]]:
                if L.startswith("*|") or "#" in L:
                    continue
                if kmh > best.get(L, 0):
                    best[L] = kmh
                    why[L] = f'{pr["from"]}→{pr["to"]} {pr["min"]}分 [{pr.get("kind")}]'
    return best, why


def main():
    stations = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    adj = json.load(open(os.path.join(ROOT, "data", "adjacency.json"), encoding="utf-8"))
    byid = {o["id"]: o for o in stations}
    byname = {o["name"]: o for o in stations}

    base = {}
    for u, lst in adj.items():
        for v, w in lst:
            k = tuple(sorted([u, v]))
            base[k] = min(base.get(k, 99), w)
    nb = collections.defaultdict(set)
    for u, v in base:
        nb[u].add(v); nb[v].add(u)

    download()
    pos, lines = resolve_positions(load_n02(), stations, nb)

    # 運転系統を足す
    for sv, names in SERVICES.items():
        hit = 0
        for n in names.split():
            o = byname.get(n)
            if o:
                lines[o["id"]].add(sv); hit += 1
        print(f"  運転系統 {sv}: {hit} 駅")

    online = collections.defaultdict(set)
    for i, ls in lines.items():
        for L in ls:
            online[L].add(i)

    # 路線ごとの表定速度（その路線で実際に使われている駅間時間から）
    speed = {}
    for L, ss in online.items():
        sp = [great_circle_km(pos[u], pos[v]) * DETOUR / (w / 60.0)
              for (u, v), w in base.items() if u in ss and v in ss and w > 0 and pos[u] and pos[v]]
        speed[L] = statistics.median(sp) if sp else 30.0
    for sv in SERVICES:                      # 直通系統は実績が少ないので走る路線から
        bs = [speed[L] for i in online[sv] for L in lines[i] if L not in SERVICES and L in speed]
        if bs:
            speed[sv] = statistics.median(bs)

    # ③ 途切れている路線をつなぐ
    def components(ss):
        seen, out = set(), []
        for s in ss:
            if s in seen:
                continue
            c = {s}; seen.add(s); st = [s]
            while st:
                u = st.pop()
                for v in nb[u]:
                    if v in ss and v not in seen:
                        seen.add(v); c.add(v); st.append(v)
            out.append(c)
        return out

    added = []
    for L, ss in online.items():
        ss = {s for s in ss if pos.get(s)}
        if len(ss) < 2:
            continue
        cs = components(ss)
        while len(cs) > 1:
            d, a, b, i, j = min(
                ((great_circle_km(pos[a], pos[b]), a, b, i, j)
                 for i in range(len(cs)) for j in range(i + 1, len(cs))
                 for a in cs[i] for b in cs[j]), key=lambda x: x[0])
            v = speed[L] if speed[L] > 5 else 30.0
            added.append((a, b, max(1, round(d * DETOUR / v * 60)), L))
            cs[i] |= cs[j]; cs.pop(j); nb[a].add(b); nb[b].add(a)
    print(f"途切れていた路線をつないだ区間: {len(added)}")

    # 区間は「駅のペア × 系統」ごとに時間を持つ。ペアに1つの時間しか持たせないと、
    # 快速の速い時間を各駅停車の系統からも使えてしまう（総武線で、各停の区間と
    # 快速の区間を乗り継ぎなしにつないで、大宮→千葉が実際90分のところ69分になった）。
    edges = {}
    def put(u, v, w, L):
        k = (min(u, v), max(u, v), L)
        if k not in edges or w < edges[k]:
            edges[k] = w
    for (u, v), w in base.items():
        sh = lines[u] & lines[v]
        # どの路線にも乗っていない区間（連絡通路や、路線名が取れなかった所）は
        # 1区間ごとに別の系統にする。まとめて1つの系統にすると、それらを乗換なしで
        # 連続して使えてしまう（東京→三越前→東日本橋→錦糸町 を乗換0回で通っていた）。
        for L in (sh or {f"*|{u}-{v}"}):
            put(u, v, w, L)
    def edge_min(u, v):
        k0, k1 = min(u, v), max(u, v)
        vals = [w for (a_, b_, _), w in edges.items() if a_ == k0 and b_ == k1]
        return min(vals) if vals else None
    for a, b, w, L in added:
        put(a, b, w, L)

    # ④-2 路線ごとの「実際に出ている最高の表定速度」
    #
    # 速達の速さを「各停の speed × 倍率」で見積もると、実際には速達列車が
    # 走らない線路にも速達が生えてしまう。総武線（各駅停車の線路。快速は
    # 別線路の総武快速線を走る）がそれで、秋葉原→千葉が各停の実際55分に
    # 対して41分になり、大宮→千葉が実際93分のところ77分になっていた。
    # そこで、実測の「1本の列車に乗り通した時間」から路線ごとの最高速度を
    # 出し、推定の上限として使う。実測が無い路線は従来どおりの見積もり。
    obs_speed, obs_why = _observed_line_speed(stations, lines, pos)
    if obs_speed:
        print(f"実測から最高速度が分かった路線: {len(obs_speed)}")
        if os.environ.get("SHOW_OBS"):
            for L in sorted(obs_speed, key=lambda x: -obs_speed[x]):
                print(f"   {obs_speed[L]:5.1f} km/h  {L:32} ← {obs_why[L]}")

    # ⑤ 速達列車：同一路線で一定距離以上離れた主要駅どうしを直結
    import heapq
    line_g = collections.defaultdict(lambda: collections.defaultdict(list))
    for (u, v, L), w in edges.items():
        d = great_circle_km(pos[u], pos[v]) * DETOUR if pos.get(u) and pos.get(v) else 0
        line_g[L][u].append((v, w, d)); line_g[L][v].append((u, w, d))
    # 速達を足すのは「運転系統」と、系統で表せていない路線だけにする。
    # 国土数値情報の路線名は線路の名前（線路名称）なので、同じ線路の上を
    # 各駅停車と快速の両方が走る。そこへ運転系統（総武快速線など）も足すと、
    # 速い列車を二重に数えてしまう。例として総武線（各停の線路。快速は
    # 総武快速線を走る）に速達が生え、秋葉原→本八幡が各停の実際26分に対して
    # 17分になり、大宮→千葉が実際93分のところ77分になっていた。
    # 運転系統と3駅以上を共有する路線は、系統の側に速達を任せる。
    svc_stations = {sv: {i for i in online[sv]} for sv in SERVICES}
    shadowed = set()
    for L, ss in online.items():
        if L in SERVICES:
            continue
        for sv, svs in svc_stations.items():
            if len(ss & svs) >= 3:
                shadowed.add(L); break
    print(f"速達を運転系統に任せる路線: {len(shadowed)}")

    express = []
    for L, g in line_g.items():
        if L.startswith("*|") or L.startswith(NO_EXPRESS) or L in shadowed:
            continue
        v_exp = min(EXPRESS_MAX_KMH, speed.get(L, 30.0) * EXPRESS_RATE)
        if L in obs_speed:
            # 実測がある路線は、実際に出ている速さを超えない
            v_exp = min(v_exp, obs_speed[L])
        majors = [s for s in g if byid[s]["searchPriority"] <= 2]
        for src in majors:
            dd = {src: (0.0, 0.0)}; pq = [(0.0, 0.0, src)]
            while pq:
                t, d, u = heapq.heappop(pq)
                if (t, d) > dd.get(u, (1e9, 0)):
                    continue
                for v, w, dk in g[u]:
                    n = (t + w, d + dk)
                    if n[0] < dd.get(v, (1e9, 0))[0]:
                        dd[v] = n; heapq.heappush(pq, (n[0], n[1], v))
            for dst in majors:
                if dst <= src or dst not in dd:
                    continue
                t, d = dd[dst]
                if d < EXPRESS_MIN_KM:
                    continue
                fast = round(d / v_exp * 60)
                if fast < t - 1:
                    express.append((src, dst, fast, L))
    for a, b, w, L in express:
        put(a, b, w, L)
    print(f"速達列車として直結した区間: {len(express)}")

    # ⑥ 実測値で上書きする。JR東日本の公式時刻表から集めた「1本の列車に
    #    乗り通した実時間」があるものは、推定より常にそちらを使う。
    #    （tools/fetch_jr_times.py が data/jr_times.json を作る）
    real_files = list(REAL_FILES)
    real_paths = [os.path.join(ROOT, "data", f) for f in real_files]
    real_paths = [p for p in real_paths if os.path.exists(p)]
    if real_paths:
        jr = {"segments": [], "pairs": []}
        for rp in real_paths:
            d = json.load(open(rp, encoding="utf-8"))
            src = os.path.basename(rp)
            for x in d.get("segments", []):
                x["src"] = src
            jr["segments"].extend(d.get("segments", []))
            jr["pairs"].extend(d.get("pairs", []))
            print(f"  実測を読み込み: {os.path.basename(rp)}"
                  f"（区間 {len(d.get('segments', []))} / 列車 {d.get('trains', '?')} 本）")
        bynorm = {}
        for o in stations:
            bynorm.setdefault(norm(o["name"]), o)
        amb = ambiguous_station_names()
        used = better = newedge = 0
        svc_lines = {}
        # 隣り合う停車駅の区間だけを使う。任意の2駅の最小値を繋ぐと、
        # 1本の列車では出せない速さになってしまうため（新宿→小田原が
        # 特別快速の実際77分に対して70分になっていた）。
        for pr in jr.get("segments", jr["pairs"]):
            na, nb_ = norm(pr["from"]), norm(pr["to"])
            if na == nb_:
                continue
            if pr.get("src", "jr_times.json") in NATIONWIDE and (na in amb or nb_ in amb):
                continue
            # 新幹線・特急・ライナーは別に料金が要る。おでかけの足として
            # 前提にしないので、経路には使わない。
            if is_paid(pr.get("kind"), pr.get("src", "jr_times.json")):
                continue
            oa, ob = bynorm.get(na), bynorm.get(nb_)
            if not oa or not ob:
                continue
            shared = lines[oa["id"]] & lines[ob["id"]]
            if not shared:
                continue          # 同じ路線に乗っていないなら乗換が要る。直結しない
            # 実測の区間は「その列車に乗り通したとき」の時間。各駅停車と快速を
            # つなぐのは実際には乗り継ぎ（待ち時間がかかる）なので、列車種別まで
            # 含めたものを1つの系統として扱い、種別が変わるときは乗換に数える。
            kind = (pr.get("kind") or "普通").strip()
            cur = edge_min(oa["id"], ob["id"])
            if cur is None:
                newedge += 1
            elif pr["min"] < cur:
                better += 1
            for L in shared:
                put(oa["id"], ob["id"], pr["min"], f"{L}#{kind}")
                svc_lines.setdefault(oa["id"], set()).add(f"{L}#{kind}")
                svc_lines.setdefault(ob["id"], set()).add(f"{L}#{kind}")
            used += 1
        for i, ss in svc_lines.items():
            lines[i] |= ss
        print(f"実測で置き換えた区間: {used}（新規 {newedge} / 推定より短かった {better}）"
              f" / 列車種別の系統 {len({x for ss in svc_lines.values() for x in ss})}")
    else:
        print("（実測のファイルが無いので上書きはしません）")

    names = sorted({L for (_, _, L) in edges})
    idx = {L: i for i, L in enumerate(names)}
    out = {
        "source": "国土数値情報（鉄道データ N02-25）国土交通省",
        "transferMinutes": TRANSFER_MIN,
        "lines": names,
        "stationLines": {i: sorted(idx[L] for L in ls if L in idx)
                         for i, ls in lines.items() if ls},
        # 同名異駅を解決したあとの駅の位置。検証スクリプトが距離の確認に使う。
        "pos": {i: [round(p[0], 4), round(p[1], 4)] for i, p in pos.items() if p},
        # [駅A, 駅B, 分, 系統]。同じペアでも系統ごとに時間が違う。
        "edges": [[u, v, w, idx[L]] for (u, v, L), w in sorted(edges.items())],
    }
    json.dump(out, open(OUT, "w", encoding="utf-8"), ensure_ascii=False, separators=(",", ":"))
    print(f"\n書き込みました: {OUT}")
    print(f"  路線 {len(names)} / 駅 {len(out['stationLines'])} / 区間 {len(out['edges'])}"
          f" / {os.path.getsize(OUT):,} バイト")


if __name__ == "__main__":
    main()
