#!/usr/bin/env python3
"""京急（京浜急行電鉄）の実際の所要時間を、公式の乗換検索から集める。

京急の駅別時刻表 PDF（https://www.keikyu.co.jp/ride/kakueki/timetable.html）は
使えなかった。「標準時刻表」で列車番号が無く、種別は色、行先は1文字の記号で
表されていて、しかも数字がベクタ描画なので文字として取り出せない。つまり
各駅の発車時刻を1本の列車として繋げられず、駅間の所要時間が作れない。

代わりに公式の乗換検索（駅探のエンジン）を使う。出発駅と到着駅を渡すと、
乗換回数・所要時間・路線・種別が返ってくる。隣り合う駅どうしを引けば区間の
時間が、主要駅どうしを引けば快特などの速達の時間が分かる。

  python3 tools/fetch_keikyu_times.py        → data/keikyu_times.json

列車ごとの時刻表ではないので、同じ区間を時間帯を変えて何度か引き、
中央値を代表値にする（最速だけを繋ぐと実在しない速さになるため）。
"""
import json, os, re, time, html, hashlib, statistics, collections
import urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CACHE = os.path.join(ROOT, ".cache", "keikyu")
BASE = "https://norikae.keikyu.co.jp/transit/norikae"
UA = "Mozilla/5.0"
WAIT = 1.2            # 相手のサーバに迷惑をかけないための間隔（秒）

# 平日の昼・朝・夜。時間帯で走る種別が変わるので、何度か引いて中央値を取る。
TIMES = [("10", "00"), ("14", "00"), ("19", "00")]
DATE = None           # 実行時に次の平日を入れる

# 速達の時間を見るために、主要駅どうしも総当たりで引く
MAJOR = ["品川", "泉岳寺", "京急蒲田", "京急川崎", "横浜", "上大岡", "金沢文庫",
         "金沢八景", "横須賀中央", "堀ノ内", "三崎口", "浦賀", "逗子・葉山",
         "羽田空港第3ターミナル", "新馬場", "生麦", "杉田", "追浜"]


def next_weekday():
    """次の平日（土日を避ける）を 202612 / 0 / 9 の形で返す"""
    import datetime
    d = datetime.date.today() + datetime.timedelta(days=1)
    while d.weekday() >= 5:
        d += datetime.timedelta(days=1)
    return f"{d.year}{d.month:02d}", f"{d.day // 10}", f"{d.day % 10}"


def norm(s):
    """駅名の表記ゆれを吸収する（全角英数字、ヶ/ケ、括弧つきの補足）"""
    import unicodedata
    s = unicodedata.normalize("NFKC", s or "").strip()
    s = re.sub(r"[（(].*?[）)]", "", s)
    return s.replace("ケ", "ヶ").replace(" ", "")


def search(sf, st, hh, mm):
    """乗換検索を1回引く。結果の HTML を返す（キャッシュする）"""
    os.makedirs(CACHE, exist_ok=True)
    key = f"{sf}|{st}|{hh}{mm}"
    path = os.path.join(CACHE, hashlib.md5(key.encode()).hexdigest() + ".html")
    if os.path.exists(path):
        return open(path, encoding="utf-8").read()
    ym, d1, d2 = DATE
    form = {"rsf": "", "rst": "", "sf": sf, "st": st, "selectStation": "0",
            "month": ym, "day1": d1, "day2": d2,
            "hour": hh, "min1": mm[0], "min2": mm[1],
            "sr": "0",     # 0=出発時刻から
            "rp": "0",     # 0=時間順
            "ep": "0",     # 0=ウィング号（有料の座席指定）を使わない
            "submit": "　この条件で乗り換え検索　"}
    body = urllib.parse.urlencode(form, encoding="cp932").encode("ascii")
    req = urllib.request.Request(
        BASE + "/N2", data=body,
        headers={"User-Agent": UA, "Content-Type": "application/x-www-form-urlencoded",
                 "Referer": BASE + "/N1?AN=0"})
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                h = r.read().decode("cp932", "replace")
            break
        except Exception as e:
            if i == 2:
                raise
            time.sleep(3 * (i + 1))
    open(path, "w", encoding="utf-8").write(h)
    time.sleep(WAIT)
    return h


def parse(h):
    """検索結果から経路を取り出す。

    返すのは [{"transfers": 乗換回数, "min": 所要時間,
               "legs": [(乗車駅, 降車駅, 種別, 分), ...]}, ...]
    """
    out = []
    # 経路ごとに切る
    parts = re.split(r'<font color="#DF0101">経路', h)[1:]
    for p in parts:
        m = re.search(r'乗り換え回数&nbsp;\s*<span[^>]*>(\d+)</span>', p)
        # 1時間を超えると「1&nbsp;時間&nbsp;01」の形になる
        t = re.search(r'所要時間\s*<span[^>]*>(.*?)</span>', p, re.S)
        if not m or not t:
            continue
        tt = html.unescape(t.group(1)).replace("\xa0", " ")
        hm = re.search(r"(\d+)\s*時間\s*(\d+)", tt)
        total = int(hm.group(1)) * 60 + int(hm.group(2)) if hm else None
        if total is None:
            d = re.search(r"(\d+)", tt)
            if not d:
                continue
            total = int(d.group(1))
        # 駅名（発→乗換→着）と、その間の区間
        names = [html.unescape(x).strip()
                 for x in re.findall(r'<div class="norikae032">\s*(.*?)\s*</div>', p, re.S)]
        legs_raw = re.findall(
            r'<td class="size02">\s*(.*?)</td>.*?<td class="center size03">\s*([\d,]+)&nbsp;分',
            p, re.S)
        legs = []
        for i, (info, mins) in enumerate(legs_raw):
            if i + 1 >= len(names):
                break
            kind = re.search(r'<span class="syasyu">\s*(.*?)\s*</span>', info)
            kind = html.unescape(kind.group(1)).strip() if kind else "普通"
            # 「徒歩」など列車でないものは飛ばす
            line = html.unescape(re.sub(r"<[^>]+>", "", info)).strip()
            if "徒歩" in line:
                continue
            legs.append((names[i], names[i + 1], kind,
                         int(mins.replace(",", ""))))
        out.append({"transfers": int(m.group(1)), "min": total, "legs": legs})
    return out


def main():
    global DATE
    DATE = next_weekday()
    print(f"検索する日: {DATE[0]}年{DATE[1]}{DATE[2]}日（平日）")

    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    stations = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    byid = {o["id"]: o for o in stations}
    kk = {i for i, L in enumerate(rt["lines"]) if L.startswith("京浜急行電鉄|")}
    ids = {i for i, ls in rt["stationLines"].items() if kk & set(ls) and i in byid}
    print(f"京急の駅: {len(ids)}")

    # 隣り合う駅（いまの経路データの区間から）
    pairs = set()
    for u, v, w, L in rt["edges"]:
        if L in kk and u in ids and v in ids:
            a, b = byid[u]["name"], byid[v]["name"]
            if a != b:
                pairs.add((min(a, b), max(a, b)))
    print(f"隣り合う駅のペア: {len(pairs)}")

    names = {byid[i]["name"] for i in ids}
    major = [m for m in MAJOR if m in names]
    mpairs = {(min(a, b), max(a, b)) for a in major for b in major if a != b}
    print(f"主要駅どうしのペア: {len(mpairs)}")

    seg = collections.defaultdict(list)   # (駅A,駅B,種別) → [分, ...]
    prs = collections.defaultdict(list)
    adj = {(norm(a), norm(b)) for a, b in pairs}
    ok = ng = 0

    def run(a, b, times):
        nonlocal ok, ng
        for hh, mm in times:
            try:
                h = search(a, b, hh, mm)
            except Exception as e:
                print(f"  ⚠ {a}→{b} {hh}:{mm}: {e}"); ng += 1; continue
            rs = parse(h)
            if not rs:
                ng += 1; continue
            ok += 1
            for r in rs:
                for (x, y, kind, mn) in r["legs"]:
                    nx, ny = norm(x), norm(y)
                    if nx == ny or mn <= 0:
                        continue
                    k = (min(nx, ny), max(nx, ny), kind)
                    prs[k].append(mn)
                    if (min(nx, ny), max(nx, ny)) in adj:
                        seg[k].append(mn)

    for i, (a, b) in enumerate(sorted(pairs), 1):
        run(a, b, TIMES)
        if i % 20 == 0:
            print(f"  隣の駅 {i}/{len(pairs)}（成功 {ok} / 失敗 {ng}）", flush=True)
    for i, (a, b) in enumerate(sorted(mpairs), 1):
        run(a, b, TIMES[1:2])
        if i % 30 == 0:
            print(f"  主要駅 {i}/{len(mpairs)}（成功 {ok} / 失敗 {ng}）", flush=True)

    segs = [{"from": a, "to": b, "kind": k, "min": int(statistics.median(v))}
            for (a, b, k), v in sorted(seg.items())]
    prl = [{"from": a, "to": b, "kind": k, "min": int(statistics.median(v))}
           for (a, b, k), v in sorted(prs.items())]
    out = {"source": "京浜急行電鉄 公式の乗換・運賃検索（norikae.keikyu.co.jp）",
           "fetched": time.strftime("%Y-%m-%d"),
           "trains": len(prl), "segments": segs, "pairs": prl}
    path = os.path.join(ROOT, "data", "keikyu_times.json")
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"検索 {ok} 回成功 / {ng} 回失敗 → 区間 {len(segs)} / 検証用ペア {len(prl)}"
          f" → {path}（{os.path.getsize(path):,} バイト）")


if __name__ == "__main__":
    main()
