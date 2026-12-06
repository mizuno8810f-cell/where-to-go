#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
現実のユーザーを想定したペルソナ500人。

tools/simulate.py のペルソナは「条件の組み合わせ」を網羅するための人工的なもので、
実在の人の使い方とはズレている（全員が同じ頻度で、同じように条件を使う）。
こちらは「どんな人が、どんな場面で、どれくらいの頻度で開くか」を再現する。

属性の考え方:
  - 世帯/ライフステージ … 行き先の好みと時間予算を決める最大の要因
  - 同行者             … 一人/恋人/友人/家族で、求めるものが変わる
  - 利用シーン         … 同じ人でも「平日夜の飲み」と「休日の遠出」では条件が違う
  - 操作の習熟度       … 長押し・設定・複数出発駅に気づくかどうか
  - 頻度               … 離脱の判定に効く
出発駅は実際の沿線人口に近い重みで分布させる。
"""
import json, os, random

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIONS = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
BY_NAME = {}
for _s in STATIONS:
    BY_NAME.setdefault(_s["name"], _s)

# --- 住んでいそうな駅（重み＝だいたいの人口規模／利用者の多さ） -----------------
HOME_WEIGHTS = [
    # 東京23区
    ("北千住", 5), ("錦糸町", 4), ("蒲田", 4), ("赤羽", 4), ("大井町", 4), ("中野", 5),
    ("高円寺", 4), ("三軒茶屋", 4), ("下北沢", 3), ("自由が丘", 3), ("二子玉川", 3),
    ("池袋", 5), ("新宿", 4), ("渋谷", 3), ("品川", 3), ("上野", 3), ("日暮里", 3),
    ("五反田", 3), ("恵比寿", 3), ("中目黒", 3), ("門前仲町", 2), ("清澄白河", 2),
    ("西荻窪", 3), ("荻窪", 4), ("阿佐ケ谷", 3), ("大塚", 2), ("十条", 2), ("王子", 3),
    ("葛西", 3), ("市川", 3), ("本八幡", 3),
    # 東京多摩
    ("吉祥寺", 5), ("三鷹", 4), ("国分寺", 4), ("立川", 5), ("八王子", 5), ("町田", 5),
    ("調布", 4), ("府中", 4), ("武蔵小金井", 2), ("高幡不動", 2), ("聖蹟桜ヶ丘", 2),
    ("武蔵境", 2), ("東久留米", 2), ("所沢", 4),
    # 神奈川
    ("横浜", 6), ("川崎", 5), ("武蔵小杉", 4), ("溝の口", 4), ("たまプラーザ", 3),
    ("青葉台", 3), ("日吉", 3), ("上大岡", 4), ("戸塚", 4), ("大船", 3), ("藤沢", 4),
    ("本厚木", 3), ("海老名", 3), ("相模大野", 3), ("新百合ヶ丘", 3), ("鶴見", 3),
    ("関内", 2), ("桜木町", 2), ("新横浜", 2), ("橋本", 3), ("小田原", 2), ("平塚", 2),
    # 埼玉
    ("大宮(埼玉)", 5), ("浦和", 4), ("川口", 4), ("川越", 4), ("越谷レイクタウン", 2),
    ("新越谷", 3), ("朝霞", 2), ("志木", 2), ("草加", 3), ("熊谷", 2), ("ふじみ野", 2),
    ("和光市", 2), ("上尾", 2),
    # 千葉
    ("千葉", 5), ("船橋", 5), ("柏", 4), ("松戸", 4), ("津田沼", 3), ("海浜幕張", 2),
    ("新浦安", 3), ("木更津", 2), ("八千代中央", 2), ("流山おおたかの森", 3),
]
HOME_WEIGHTS = [(n, w) for n, w in HOME_WEIGHTS if n in BY_NAME]

# --- ライフステージ ------------------------------------------------------------
# weight: 出現比率 / time: よく使う所要時間の上限の候補 / tier: 冒険度の出やすさ
SEGMENTS = [
    {
        "key": "student", "label": "大学生", "weight": 11,
        "budget": "低", "companions": [("友人", 5), ("ひとり", 3), ("恋人", 2)],
        "times": [(0, 30, 2), (0, 45, 3), (0, 60, 3), (0, 90, 1)],
        "tiers": [("standard", 4), ("hidden", 4), ("adventure", 2)],
        "moods": [("drinking", 4), ("cafe", 4), ("gourmet", 4), ("entertainment", 3),
                  ("walk", 3), ("unique", 3), ("shopping", 2), ("lateNight", 2)],
        "freq_per_month": 3.0, "skill": [("低", 2), ("中", 5), ("高", 3)],
    },
    {
        "key": "single20", "label": "20代ひとり暮らし", "weight": 14,
        "budget": "中", "companions": [("ひとり", 5), ("友人", 4), ("恋人", 3)],
        "times": [(0, 30, 3), (0, 45, 3), (0, 60, 3), (0, 90, 1)],
        "tiers": [("standard", 5), ("hidden", 4), ("adventure", 1)],
        "moods": [("gourmet", 5), ("drinking", 4), ("cafe", 4), ("walk", 3),
                  ("shopping", 3), ("relax", 2), ("unique", 2), ("lateNight", 2)],
        "freq_per_month": 2.5, "skill": [("低", 2), ("中", 5), ("高", 3)],
    },
    {
        "key": "couple", "label": "20〜30代カップル", "weight": 15,
        "budget": "中", "companions": [("恋人", 9), ("友人", 1)],
        "times": [(0, 45, 2), (0, 60, 4), (0, 90, 3), (0, 120, 1)],
        "tiers": [("standard", 6), ("hidden", 3), ("adventure", 1)],
        "moods": [("romantic", 6), ("gourmet", 4), ("cafe", 3), ("scenery", 3),
                  ("nightView", 3), ("walk", 2), ("shopping", 2), ("relax", 2)],
        "freq_per_month": 2.0, "skill": [("低", 3), ("中", 5), ("高", 2)],
    },
    {
        "key": "family_small", "label": "子育て世帯（未就学〜小学生）", "weight": 16,
        "budget": "中", "companions": [("家族（子ども）", 10)],
        "times": [(0, 30, 3), (0, 45, 4), (0, 60, 3)],
        "tiers": [("standard", 8), ("hidden", 2)],
        "moods": [("entertainment", 5), ("nature", 5), ("outdoor", 4), ("shopping", 3),
                  ("rainyDay", 3), ("fullDay", 3), ("indoor", 2)],
        "freq_per_month": 2.0, "skill": [("低", 4), ("中", 5), ("高", 1)],
    },
    {
        "key": "family_teen", "label": "家族（中高生）", "weight": 7,
        "budget": "中", "companions": [("家族", 10)],
        "times": [(0, 45, 3), (0, 60, 4), (0, 90, 3)],
        "tiers": [("standard", 7), ("hidden", 3)],
        "moods": [("shopping", 4), ("gourmet", 4), ("entertainment", 3), ("walk", 3),
                  ("fullDay", 2)],
        "freq_per_month": 1.2, "skill": [("低", 4), ("中", 5), ("高", 1)],
    },
    {
        "key": "midlife", "label": "40〜50代夫婦", "weight": 13,
        "budget": "高", "companions": [("配偶者", 7), ("ひとり", 2), ("友人", 1)],
        "times": [(0, 60, 3), (0, 90, 4), (0, 120, 3)],
        "tiers": [("standard", 5), ("hidden", 4), ("adventure", 1)],
        "moods": [("gourmet", 5), ("walk", 4), ("nature", 4), ("relax", 4),
                  ("scenery", 3), ("unique", 3), ("cafe", 2)],
        "freq_per_month": 1.5, "skill": [("低", 5), ("中", 4), ("高", 1)],
    },
    {
        "key": "senior", "label": "シニア", "weight": 8,
        "budget": "中", "companions": [("配偶者", 5), ("友人", 3), ("ひとり", 2)],
        "times": [(0, 45, 3), (0, 60, 4), (0, 90, 2)],
        "tiers": [("standard", 8), ("hidden", 2)],
        "moods": [("walk", 5), ("nature", 4), ("relax", 4), ("gourmet", 3),
                  ("scenery", 3), ("unique", 2)],
        "freq_per_month": 1.2, "skill": [("低", 7), ("中", 3)],
    },
    {
        "key": "worker_night", "label": "仕事帰りに飲む人", "weight": 9,
        "budget": "中", "companions": [("同僚", 6), ("友人", 3), ("ひとり", 1)],
        "times": [(0, 30, 5), (0, 45, 3), (0, 60, 2)],
        "tiers": [("standard", 6), ("hidden", 4)],
        "moods": [("drinking", 7), ("gourmet", 4), ("lateNight", 3)],
        "freq_per_month": 3.5, "skill": [("低", 3), ("中", 5), ("高", 2)],
    },
    {
        "key": "solo_explore", "label": "ひとり散歩・街歩き好き", "weight": 7,
        "budget": "低", "companions": [("ひとり", 10)],
        "times": [(0, 45, 2), (0, 60, 3), (0, 90, 3), (0, 120, 2)],
        "tiers": [("standard", 2), ("hidden", 5), ("adventure", 3)],
        "moods": [("walk", 6), ("unique", 5), ("cafe", 3), ("scenery", 3),
                  ("nature", 3), ("relax", 2)],
        "freq_per_month": 2.5, "skill": [("中", 4), ("高", 6)],
    },
]

# --- 利用シーン（同じ人でも回ごとに変わる） -------------------------------------
# key, 比率, 時間帯, 追加で付きやすい条件
SCENES = [
    {"key": "holiday_day", "label": "休日の昼", "w": 34, "when": "昼"},
    {"key": "weekday_night", "label": "平日の夜", "w": 20, "when": "夜"},
    {"key": "holiday_night", "label": "休日の夜", "w": 10, "when": "夜"},
    {"key": "rainy", "label": "雨の日", "w": 12, "when": "昼"},
    {"key": "sudden", "label": "急に空いた時間", "w": 12, "when": "昼"},
    {"key": "fullday", "label": "一日まるごと", "w": 8, "when": "昼"},
    {"key": "latenight", "label": "終電後", "w": 4, "when": "深夜"},
]


def _pick(rng, pairs):
    total = sum(w for _, w in pairs)
    r = rng.random() * total
    for v, w in pairs:
        r -= w
        if r <= 0:
            return v
    return pairs[-1][0]


def _pick_time(rng, times):
    total = sum(t[2] for t in times)
    r = rng.random() * total
    for lo, hi, w in times:
        r -= w
        if r <= 0:
            return (lo, hi)
    return (times[-1][0], times[-1][1])


def build(n=500, seed=20261206):
    """現実の分布に寄せた n 人のペルソナを返す"""
    rng = random.Random(seed)
    segs = [(s, s["weight"]) for s in SEGMENTS]
    out = []
    for i in range(n):
        seg = _pick(rng, segs)
        home = _pick(rng, HOME_WEIGHTS)
        comp = _pick(rng, seg["companions"])
        skill = _pick(rng, seg["skill"])
        # その人が「よく選ぶ気分」を1〜3個、セグメントの傾向から決める
        pool = list(seg["moods"])
        favs = []
        for _ in range(rng.choice([1, 1, 2, 2, 3])):
            if not pool:
                break
            m = _pick(rng, pool)
            pool = [(k, w) for k, w in pool if k != m]
            favs.append(m)
        out.append({
            "id": i + 1,
            "seg": seg["key"],
            "seg_label": seg["label"],
            "home": home,
            "home_id": BY_NAME[home]["id"],
            "companion": comp,
            "skill": skill,                       # 低/中/高：UIの細かい機能に気づくか
            "budget": seg["budget"],
            "favs": favs,                         # よく選ぶ気分
            "base_time": _pick_time(rng, seg["times"]),
            "base_tier": _pick(rng, seg["tiers"]),
            "freq": seg["freq_per_month"] * rng.uniform(0.6, 1.5),
            # 使い方の癖
            "uses_longpress": skill == "高" and rng.random() < 0.6,   # 長押し(★)に気づく
            "uses_multi_base": rng.random() < (0.30 if comp in ("友人", "同僚") else 0.05),
            "picky": rng.uniform(0.0, 1.0),       # 「ここは嫌だ」で外す度合い
            "registers": rng.random() < (0.75 if skill != "低" else 0.45),  # アカウント登録するか
        })
    return out


def scene_for(rng):
    return _pick(rng, [(s, s["w"]) for s in SCENES])


if __name__ == "__main__":
    import collections
    ps = build()
    print(f"ペルソナ {len(ps)} 人")
    c = collections.Counter(p["seg_label"] for p in ps)
    for k, v in c.most_common():
        print(f"  {k:28s} {v:3d}人 ({v/len(ps)*100:4.1f}%)")
    print()
    print("同行者:", dict(collections.Counter(p["companion"] for p in ps).most_common()))
    print("習熟度:", dict(collections.Counter(p["skill"] for p in ps).most_common()))
    print("既定の冒険度:", dict(collections.Counter(p["base_tier"] for p in ps).most_common()))
    print("長押しを使う:", sum(1 for p in ps if p["uses_longpress"]))
    print("複数出発駅を使う:", sum(1 for p in ps if p["uses_multi_base"]))
    print("アカウント登録する:", sum(1 for p in ps if p["registers"]))
    print("月あたり利用回数 平均:", round(sum(p["freq"] for p in ps)/len(ps), 2))
