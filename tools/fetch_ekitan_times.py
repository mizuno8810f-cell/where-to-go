#!/usr/bin/env python3
"""西武・京成の実際の所要時間を、各社の公式乗換検索（駅探）から集める。

京急（tools/fetch_keikyu_times.py）と考え方は同じ。駅別時刻表は列車番号が
無く数字もベクタ描画で使えないため、公式の乗換検索から
「乗換回数・所要時間・路線・種別」を取る。

西武と京成は同じ駅探の新しい画面を使っていて、手順も同じ。

  ① 駅名 → 駅コード      asp-incapi.ekitan.com の駅名検索
  ② 結果                 <社>.ekitan.com/.../route/sf-<A>/st-<B>/?...

結果のHTMLには、経路を整形した mailto: のリンクが入っている。表を解析する
より確実なので、そちらを読む。

  python3 tools/fetch_ekitan_times.py seibu    → data/seibu_times.json
  python3 tools/fetch_ekitan_times.py keisei   → data/keisei_times.json

同じ区間を時間帯を変えて何度か引き、中央値を代表値にする
（最速だけを繋ぐと、どの列車でも出せない速さになるため）。
"""
import json, os, re, sys, time, html, hashlib, statistics, collections
import urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
STATION_API = "https://asp-incapi.ekitan.com"
WAIT = 1.2
TIMES = [("10", "00"), ("14", "00"), ("19", "00")]

# 会社ごとの違い
COMPANIES = {
    "seibu": {
        "name": "西武鉄道",
        "prefix": "西武鉄道|",
        "station_path": "/inc/n_station_seibu",
        "route": "https://seibu.ekitan.com/norikae/transit/route",
        "out": "seibu_times.json",
        # 有料の座席指定（特急ラビュー・S-TRAIN など）は使わない
        "paid": ("特急", "S-TRAIN", "拝島ライナー"),
        "major": ["池袋", "練馬", "所沢", "飯能", "西武新宿", "高田馬場", "田無",
                  "小平", "本川越", "国分寺", "西武球場前", "西武秩父",
                  "東村山", "拝島", "清瀬", "ひばりヶ丘"],
    },
    "keisei": {
        "name": "京成電鉄",
        "prefix": "京成電鉄|",
        "station_path": "/inc_v2.1/n_station_keisei",
        "route": "https://keisei.ekitan.com/search/transit/route",
        "out": "keisei_times.json",
        # スカイライナー・モーニングライナー等は別料金
        "paid": ("ライナー", "スカイライナー"),
        "major": ["京成上野", "日暮里", "青砥", "京成高砂", "京成船橋", "京成津田沼",
                  "京成成田", "成田空港", "京成千葉", "ちはら台", "印旛日本医大",
                  "京成佐倉", "八千代台", "新鎌ヶ谷"],
    },
}

DATE = None


def next_weekday():
    import datetime
    d = datetime.date.today() + datetime.timedelta(days=1)
    while d.weekday() >= 5:
        d += datetime.timedelta(days=1)
    return f"{d.year}{d.month:02d}", f"{d.day:02d}"


def norm(s):
    import unicodedata
    s = unicodedata.normalize("NFKC", s or "").strip()
    s = re.sub(r"[（(].*?[）)]", "", s)
    return s.replace("ケ", "ヶ").replace(" ", "")


def cache_path(co, key):
    d = os.path.join(ROOT, ".cache", "ekitan_" + co)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, hashlib.md5(key.encode()).hexdigest() + ".txt")


def fetch(url, co, key, referer):
    p = cache_path(co, key)
    if os.path.exists(p):
        return open(p, encoding="utf-8").read()
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Referer": referer})
    for i in range(3):
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                s = r.read().decode("utf-8", "replace")
            break
        except Exception:
            if i == 2:
                raise
            time.sleep(3 * (i + 1))
    open(p, "w", encoding="utf-8").write(s)
    time.sleep(WAIT)
    return s


def station_code(co, cfg, name):
    """駅名 → 駅コード。見つからなければ None"""
    for w in dict.fromkeys([name, name.replace("ヶ", "ケ"), name.replace("ケ", "ヶ")]):
        url = (STATION_API + cfg["station_path"] + "?q="
               + urllib.parse.quote(w) + "&c=")
        try:
            d = json.loads(fetch(url, co, "st:" + w, cfg["route"] + "/"))
        except Exception:
            continue
        for blk in d if isinstance(d, list) else []:
            for it in blk.get("result", []):
                if norm(it["name"]) == norm(name):
                    return it["code"]
    return None


def search(co, cfg, a, b, ca, cb, hh, mm):
    """乗換検索を1回引き、mailto: の本文から経路を取り出す"""
    url = (f"{cfg['route']}/sf-{ca}/st-{cb}/?sf={ca}&st={cb}"
           f"&month={DATE[0]}&day={DATE[1]}&hour={hh}&min={mm}"
           f"&sr=0&rp=0&tp=0&ep=0")
    s = fetch(url, co, f"r:{ca}:{cb}:{hh}{mm}", cfg["route"] + "/")
    out = []
    for raw in re.findall(r"mailto:\?subject=[^']*?body=([^']*)'", s):
        body = urllib.parse.unquote(html.unescape(raw)).replace("\r\n", "\n")
        out.append(parse_body(body))
    return [x for x in out if x]


def parse_body(body):
    """mailto: の本文から、乗換回数と区間ごとの（駅・路線・種別・分）を取る

    例:
      池袋-所沢
      所要時間：21分
      乗り換え回数0回
      池袋 14:00発
      ｜池袋線
      ｜急行 飯能行
      ｜21分
      所沢 14:21着
    """
    lines = [x.strip() for x in body.split("\n") if x.strip()]
    tr = re.search(r"乗り換え回数(\d+)回", body)
    tot = re.search(r"所要時間：(?:(\d+)時間)?\s*(\d+)分", body)
    if not tr or not tot:
        return None
    total = (int(tot.group(1)) * 60 if tot.group(1) else 0) + int(tot.group(2))

    legs, cur, stations = [], {}, []
    for ln in lines:
        # 「小平 14:28着 14:35発」のように、乗換駅は着と発が並ぶ。
        # 時刻を全部取り除いた残りが駅名。
        if re.search(r"\d{1,2}:\d{2}(発|着)", ln):
            nm = re.sub(r"\s*\d{1,2}:\d{2}(発|着)", "", ln).strip()
            if nm:
                stations.append(nm)
            continue
        if ln.startswith("｜"):
            v = ln[1:].strip()
            if re.fullmatch(r"(?:\d+時間)?\s*\d+分", v):
                mm = re.search(r"(?:(\d+)時間)?\s*(\d+)分", v)
                cur["min"] = (int(mm.group(1)) * 60 if mm.group(1) else 0) + int(mm.group(2))
                legs.append(cur); cur = {}
            elif "line" not in cur:
                cur["line"] = v          # 路線名（1つ目の｜）
            else:
                cur["kind"] = v.split()[0]   # 「急行 飯能行」→ 急行
    out = []
    for i, lg in enumerate(legs):
        if i + 1 >= len(stations) or not lg.get("min"):
            continue
        out.append((stations[i], stations[i + 1],
                    lg.get("kind") or lg.get("line") or "普通", lg["min"]))
    return {"transfers": int(tr.group(1)), "min": total, "legs": out}


def main():
    global DATE
    co = (sys.argv[1] if len(sys.argv) > 1 else "seibu").lower()
    if co not in COMPANIES:
        sys.exit(f"使える会社: {' / '.join(COMPANIES)}")
    cfg = COMPANIES[co]
    DATE = next_weekday()
    print(f"{cfg['name']} / 検索する日: {DATE[0]}年{DATE[1]}日（平日）")

    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    stations = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    byid = {o["id"]: o for o in stations}
    ls = {i for i, L in enumerate(rt["lines"]) if L.startswith(cfg["prefix"])}
    ids = {i for i, l in rt["stationLines"].items() if ls & set(l) and i in byid}
    print(f"駅: {len(ids)}")

    pairs = set()
    for u, v, w, L in rt["edges"]:
        if L in ls and u in ids and v in ids:
            a, b = byid[u]["name"], byid[v]["name"]
            if a != b:
                pairs.add((min(a, b), max(a, b)))
    names = {byid[i]["name"] for i in ids}
    major = [m for m in cfg["major"] if m in names]
    mpairs = {(min(a, b), max(a, b)) for a in major for b in major if a != b}
    print(f"隣り合う駅のペア: {len(pairs)} / 主要駅どうしのペア: {len(mpairs)}")

    # 駅コードを引く
    code, miss = {}, []
    for n in sorted(names):
        c = station_code(co, cfg, n)
        if c:
            code[n] = c
        else:
            miss.append(n)
    print(f"コードが取れた駅: {len(code)}" + (f" / 取れなかった: {len(miss)} {miss[:8]}" if miss else ""))

    seg = collections.defaultdict(list)
    prs = collections.defaultdict(list)
    adj = {(norm(a), norm(b)) for a, b in pairs}
    ok = ng = 0

    def run(a, b, times):
        nonlocal ok, ng
        if a not in code or b not in code:
            return
        for hh, mm in times:
            try:
                rs = search(co, cfg, a, b, code[a], code[b], hh, mm)
            except Exception as e:
                print(f"  ⚠ {a}→{b} {hh}:{mm}: {e}"); ng += 1; continue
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
    out = {"source": f"{cfg['name']} 公式の乗換検索（駅探）",
           "fetched": time.strftime("%Y-%m-%d"),
           "trains": len(prl), "segments": segs, "pairs": prl}
    path = os.path.join(ROOT, "data", cfg["out"])
    json.dump(out, open(path, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"検索 {ok} 回成功 / {ng} 回失敗 → 区間 {len(segs)} / 検証用ペア {len(prl)}"
          f" → {path}（{os.path.getsize(path):,} バイト）")


if __name__ == "__main__":
    main()
