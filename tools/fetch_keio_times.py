#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""京王電鉄の公式時刻表から、駅間の実所要時間を集める。

なぜこの作り方か
  京王の時刻表は「駅の発車時刻表」しか公開されていない（1本の列車の
  停車駅一覧が無い）。ただし列車番号はその列車が停まる全駅の時刻表に
  現れるので、全駅ぶんの発車時刻表を集めて列車番号でまとめれば、
  停車順と時刻を復元できる。

  JR東日本と同じく、隣り合う停車駅の区間だけを経路データに使う
  （任意の2駅の最小値をつなぐと、1本の列車では出せない速さになるため）。

出典: 京王電鉄 時刻表（https://transfer-train.navitime.biz/keio/）
使い方: python3 tools/fetch_keio_times.py
"""
import json, os, re, time, collections, statistics, unicodedata, hashlib, urllib.request, urllib.parse

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "keio_times.json")
CACHE = os.path.join(ROOT, ".cache", "keio")
BASE = "https://transfer-train.navitime.biz/api/keio"
UA = "Mozilla/5.0 (compatible; traveltime-check/1.0)"
SLEEP = 0.8


def norm(s):
    s = unicodedata.normalize("NFKC", s)
    s = re.sub(r"[（(〈\[].*?[）)〉\]]", "", s)
    return s.replace("ヶ", "ケ").strip()


def get(url, key):
    os.makedirs(CACHE, exist_ok=True)
    # 駅名は日本語なので、そのままだとファイル名から消えて全部同じキーになる
    safe = re.sub(r"[^0-9a-zA-Z]+", "_", key)[:40]
    path = os.path.join(CACHE, f"{safe}_{hashlib.md5(key.encode()).hexdigest()[:10]}.json")
    if os.path.exists(path):
        return json.load(open(path, encoding="utf-8"))
    req = urllib.request.Request(url, headers={"User-Agent": UA})
    with urllib.request.urlopen(req, timeout=30) as r:
        data = json.loads(r.read().decode("utf-8"))
    json.dump(data, open(path, "w", encoding="utf-8"), ensure_ascii=False)
    time.sleep(SLEEP)
    return data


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


# 京王電鉄の路線。これ以外（都営新宿線など乗り入れ先）は取らない。
KEIO_LINES = {"京王線", "京王新線", "井の頭線", "相模原線", "高尾線",
              "競馬場線", "動物園線"}


def main():
    stations = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
    rt = json.load(open(os.path.join(ROOT, "data", "routing.json"), encoding="utf-8"))
    byid = {o["id"]: o for o in stations}
    keio_lines = {i for i, L in enumerate(rt["lines"]) if L.startswith("京王電鉄|")}
    names = sorted({byid[i]["name"] for i, ls in rt["stationLines"].items()
                    if keio_lines & set(ls) and i in byid})
    print(f"手持ちの京王の駅: {len(names)}")

    # ① 駅名 → 京王のサイトでの駅ID
    ids = {}
    for n in names:
        # 「ヶ/ケ」の表記がこちらと相手で違うので、両方で引く
        words = [n, n.replace("ケ", "ヶ"), n.replace("ヶ", "ケ")]
        found = None
        for w in dict.fromkeys(words):
            try:
                d = get(f"{BASE}/spot/list/search/?lang=ja&word={urllib.parse.quote(w)}", f"search_{w}")
            except Exception as e:
                print(f"  ⚠ {n}: {e}"); continue
            for it in d.get("train", []):
                if norm(it["name"]) == norm(n):
                    found = it["id"]; break
            if found:
                break
        if found:
            ids[n] = found
        else:
            print(f"  ⚠ 見つからない: {n}")
    print(f"IDが取れた駅: {len(ids)}")

    # ② 各駅の発車時刻表を集め、列車番号ごとにまとめる
    trains = collections.defaultdict(dict)    # train_no → {駅名: (分, 種別)}
    got = 0
    for n, sid in ids.items():
        try:
            lines = get(f"{BASE}/station/{sid}/lines?lang=ja", f"lines_{sid}")
        except Exception as e:
            print(f"  ⚠ {n} lines: {e}"); continue
        for ln in lines.get("lines", []):
            # 京王の路線だけを対象にする。路線名に「京王」が入らないものも多い
            # （井の頭線・相模原線・高尾線・競馬場線・動物園線）ので、名前で持つ。
            if ln.get("name", "") not in KEIO_LINES:
                continue              # 乗り入れ先（都営新宿線など）は対象外
            for di in ln.get("directions", []):
                url = f"{BASE}/timetable/{sid}/{ln['id']}/{di['id']}?lang=ja"
                try:
                    tt = get(url, f"tt_{sid}_{ln['id']}_{di['id']}")
                except Exception:
                    continue
                got += 1
                for tb in tt.get("timetables", []):
                    if tb.get("target") != "weekday":
                        continue      # 平日のみ
                    for op in tb.get("operations", []):
                        for m in op.get("minutes", []):
                            t = m.get("time")
                            no = m.get("train_no")
                            if not t or not no:
                                continue
                            hh, mm = int(t[11:13]), int(t[14:16])
                            trains[no][n] = (hh * 60 + mm, m.get("type") or "普通")
    print(f"取得した時刻表: {got} / 列車番号: {len(trains)}")

    # ③ 列車ごとに時刻順に並べ、隣り合う停車駅の区間を取り出す
    seg = {}
    pairs = {}
    used = 0
    for no, stops in trains.items():
        if len(stops) < 2:
            continue
        order = sorted(stops.items(), key=lambda x: x[1][0])
        # 日をまたぐ列車を直す
        fixed, add = [], 0
        prev = None
        for nm, (mi, kd) in order:
            if prev is not None and mi + add < prev:
                add += 24 * 60
            fixed.append((nm, mi + add, kd)); prev = mi + add
        used += 1
        cls = stop_class([(x[0], x[1]) for x in fixed])
        for i in range(len(fixed) - 1):
            a, b, mins = fixed[i][0], fixed[i + 1][0], fixed[i + 1][1] - fixed[i][1]
            if not (0 < mins < 120):
                continue
            k0 = fixed[i][2]
            k = (a, b, (k0 + "/" + cls) if k0 in ("普通", "各駅停車") else k0)
            seg.setdefault(k, []).append(mins)
        for i in range(len(fixed)):
            for j in range(i + 1, len(fixed)):
                mins = fixed[j][1] - fixed[i][1]
                if not (0 < mins < 300):
                    continue
                k = (fixed[i][0], fixed[j][0])
                if k not in pairs or mins < pairs[k]["min"]:
                    pairs[k] = {"min": mins, "kind": fixed[i][2]}

    # 区間の代表値は最小値ではなく中央値（最速どうしをつなぐと実在しない速さになる）
    segs = [{"from": a, "to": b, "kind": k, "min": int(statistics.median(v))}
            for (a, b, k), v in sorted(seg.items())]
    prs = [{"from": a, "to": b, "min": v["min"], "kind": v["kind"]} for (a, b), v in sorted(pairs.items())]
    json.dump({"source": "京王電鉄 時刻表 https://transfer-train.navitime.biz/keio/",
               "trains": used, "segments": segs, "pairs": prs},
              open(OUT, "w", encoding="utf-8"), ensure_ascii=False)
    print(f"\n列車 {used} 本 → 区間 {len(segs)} / 検証用ペア {len(prs)}"
          f" → {OUT} ({os.path.getsize(OUT):,} バイト)")


if __name__ == "__main__":
    main()
