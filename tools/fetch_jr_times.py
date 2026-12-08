#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""JR東日本の公式時刻表から、駅間の実所要時間を集める。

なぜ必要か
  アプリの所要時間が実際とどれだけズレるかを測りたいが、検索で1ペアずつ調べると
  取りこぼしが多く（6件中2件が失敗か別ルートの数字）、しかも「最短ルート」なのか
  「直通だが各駅停車」なのかが混ざる。

  JR東日本の「時刻表（停車駅一覧）」は1本の列車の全停車駅と発着時刻が載っている。
  1ページで数百ペアぶんの正確な時刻が取れ、どの列車種別かもはっきりする。

やること
  主要駅の方面別時刻表から列車を選び、その停車駅一覧を読んで
  (駅A, 駅B, 実所要時間, 列車種別) を貯める。同じペアは最短のものを残す。

出典: JR東日本 駅の時刻表（https://timetables.jreast.co.jp/）
使い方: python3 tools/fetch_jr_times.py [1方面あたりの列車数]
"""
import json, os, re, sys, time, html, random, statistics, urllib.request, collections

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "jr_times.json")
BASE = "https://timetables.jreast.co.jp"
UA = "Mozilla/5.0 (compatible; traveltime-check/1.0)"   # 個人情報は入れない
SLEEP = 0.7            # 相手のサーバに負担をかけないための間隔
TRAINS_PER_DIR = int(sys.argv[1]) if len(sys.argv) > 1 else 14

# 集める駅。主要ターミナルから各方面を辿れば、関東のJRはおおむね覆える。
STATION_PAGES = {
    "新宿": "list0866.html", "東京": "list1039.html", "上野": "list0204.html",
    "横浜": "list1638.html", "大宮": "list0350.html", "千葉": "list0869.html",
    "立川": "list1018.html", "八王子": "list1600.html", "大船": "list0257.html",
    "川崎": "list0625.html", "錦糸町": "list0632.html", "赤羽": "list0096.html",
    "府中本町": "list1471.html", "高尾": "list1137.html", "成田": "list0466.html",
}


def get(url, cache_dir):
    os.makedirs(cache_dir, exist_ok=True)
    key = re.sub(r"[^0-9a-zA-Z]+", "_", url)[-120:] + ".html"
    path = os.path.join(cache_dir, key)
    if os.path.exists(path):
        return open(path, encoding="utf-8", errors="replace").read()
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        body = r.read().decode("utf-8", "replace")
    open(path, "w", encoding="utf-8").write(body)
    time.sleep(SLEEP)
    return body


def parse_train(hdoc):
    """停車駅一覧のページから (列車種別, [(駅名, 分)]) を取り出す"""
    t = re.sub(r"<script.*?</script>", "", hdoc, flags=re.S)
    t = re.sub(r"<(br|/tr|/td|/th|/li|/h\d|/p)[^>]*>", "\n", t)
    t = re.sub(r"<[^>]+>", " ", t)
    t = html.unescape(t)
    lines = [l.strip() for l in t.split("\n") if l.strip()]
    kind = None
    for i, l in enumerate(lines):
        if l == "列車種別" and i + 1 < len(lines):
            kind = lines[i + 1]; break
    stops = []
    for i, l in enumerate(lines):
        m = re.fullmatch(r"(\d{1,2}):(\d{2})\s*[発着]", l)
        if m and i > 0:
            name = lines[i - 1].strip()
            if 1 <= len(name) <= 14 and not re.search(r"[0-9:：]", name):
                stops.append((name, int(m.group(1)) * 60 + int(m.group(2))))
    # 日をまたぐ列車を直す
    fixed, add = [], 0
    for i, (n, mm) in enumerate(stops):
        if i and mm + add < fixed[-1][1]:
            add += 24 * 60
        fixed.append((n, mm + add))
    return kind, fixed


def stop_class(stops):
    """その列車がどれくらい駅を飛ばすかで系統を分ける。
       JRの総武線は各駅停車も快速も種別が「普通」と出るため、種別だけで分けると
       各停の区間と快速の区間が同じ系統になり、乗り継ぎ扱いにならないまま
       自由につながってしまう（大宮→千葉が実際93分のところ64分になっていた）。
       1区間あたりの所要時間で、各停／快速／速達に分ける。"""
    if len(stops) < 2:
        return "各停"
    span = stops[-1][1] - stops[0][1]
    avg = span / (len(stops) - 1)
    return "各停" if avg < 3.0 else ("快速" if avg < 5.0 else "速達")


def main():
    cache = os.path.join(ROOT, ".cache", "jreast")
    best = {}          # (駅A,駅B) → {"min":分, "kind":種別}（検証用）
    seg = {}           # (駅A,駅B,種別) → [分, ...]（隣り合う停車駅。経路データ用）
    trains_read = 0
    rng = random.Random(7)

    for st, page in STATION_PAGES.items():
        try:
            top = get(f"{BASE}/timetable/{page}", cache)
        except Exception as e:
            print(f"  ⚠ {st}: {e}"); continue
        dirs = re.findall(r'href="\.\./(\d{4}/timetable/tt\d+/\d+\.html)"', top)
        dirs = [d for d in dict.fromkeys(dirs) if d.endswith("0.html")]   # 平日のみ
        print(f"{st}: {len(dirs)} 方面")
        for d in dirs:
            try:
                tt = get(f"{BASE}/{d}", cache)
            except Exception as e:
                print(f"    ⚠ {d}: {e}"); continue
            links = list(dict.fromkeys(re.findall(r'href="\.\./\.\./(train/\d+/\d+\.html)"', tt)))
            if not links:
                continue
            ym = d.split("/")[0]
            pick = links if len(links) <= TRAINS_PER_DIR else rng.sample(links, TRAINS_PER_DIR)
            for ln in pick:
                try:
                    kind, stops = parse_train(get(f"{BASE}/{ym}/{ln}", cache))
                except Exception:
                    continue
                if len(stops) < 2:
                    continue
                trains_read += 1
                # 種別が「普通」のときだけ停車の粗さで分ける。特急や急行まで
                # 分けると、同じ種別が平均停車間隔のわずかな差で別系統になり、
                # ありもしない乗換が増える。
                k0 = (kind or "普通").strip()
                kd = (k0 + "/" + stop_class(stops)) if k0 == "普通" else k0
                # ① 隣り合う停車駅の区間。経路データを作るのに使う。
                #    1本の列車の走りをそのまま足せるよう、連続する区間だけを持つ。
                for i in range(len(stops) - 1):
                    a, b = stops[i][0], stops[i + 1][0]
                    mins = stops[i + 1][1] - stops[i][1]
                    if not (0 < mins < 200) or a == b:
                        continue
                    seg.setdefault((a, b, kd), []).append(mins)
                # ② 任意の2駅の組。検証（突き合わせ）に使う。
                for i in range(len(stops)):
                    for j in range(i + 1, len(stops)):
                        a, b = stops[i][0], stops[j][0]
                        mins = stops[j][1] - stops[i][1]
                        if not (0 < mins < 400):
                            continue
                        k = (a, b)
                        if k not in best or mins < best[k]["min"]:
                            best[k] = {"min": mins, "kind": kind}
        print(f"   ここまで 列車 {trains_read} 本 / 区間 {len(seg)} / ペア {len(best)}")

    out = [{"from": a, "to": b, "min": v["min"], "kind": v["kind"]} for (a, b), v in best.items()]
    out.sort(key=lambda x: (x["from"], x["to"]))
    # 区間の代表値は最小値ではなく中央値。列車ごとの最速をつなぐと、
    # どの列車でも出せない速さになってしまう（大宮→千葉で実際より15分短くなった）。
    segs = [{"from": a, "to": b, "kind": k, "min": int(statistics.median(v))}
            for (a, b, k), v in sorted(seg.items())]
    json.dump({"source": "JR東日本 駅の時刻表 https://timetables.jreast.co.jp/",
               "trains": trains_read, "segments": segs, "pairs": out},
              open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"\n列車 {trains_read} 本 → 区間 {len(segs)} / 検証用ペア {len(out)}"
          f" → {OUT} ({os.path.getsize(OUT):,} バイト)")


if __name__ == "__main__":
    main()
