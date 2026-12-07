#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
ペルソナ500人に、1年間このアプリを使ってもらう想定のシミュレーション。

tools/simulate.py が「絞り込みの結果が妥当か」を見るのに対し、
こちらは「使い続けてもらえるか」を見る。

再現しているもの（app.js の現在の実装に合わせる）:
  - 既定条件 DEFAULT_HF（有名な所だけ / 0〜60分 / 行ってない場所を優先）
  - 「その他の絶対条件」は既定で閉じている → 気分を指定しない人が多い
  - applyHard → dedupeByName → sampleBy(10, 0.7^訪問回数)
  - 10件から完全ランダムで1件（気分の重み付けは廃止済み）
  - 「ここは嫌だ」での除外、「引き直す」

評価の軸:
  - 不発      … 候補0件。何も得られずに終わる
  - 事故      … 行き先は出たが、その人の本当の目的に合っていない
  - 退屈      … 前に行った駅ばかり出る
  - 満足      … 目的に合っていて、初めての駅

重要な前提: 人は「頭の中にある目的」を全部アプリに入力しない。
条件に入れていなくても、合っていなければ不満になる。そこを測る。

使い方:
  python3 tools/simulate_ux.py            # 本編（500人×1年）
  python3 tools/simulate_ux.py --quick    # 100人で軽く
"""
import json, os, sys, random, heapq, collections, statistics

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import personas500 as P

STATIONS = json.load(open(os.path.join(ROOT, "data", "stations.json"), encoding="utf-8"))
ADJ = json.load(open(os.path.join(ROOT, "data", "adjacency.json"), encoding="utf-8"))
PRIORITY_SET = {"standard": [1], "hidden": [1, 2], "adventure": [1, 2, 3]}
TIER_LABEL = {"standard": "有名な所だけ", "hidden": "あまり知られてない所も", "adventure": "どんな駅でもOK"}

_dist = {}
SEEN_SHOWN = set()                      # 候補として一度でも表示された駅
SEEN_PICKED = collections.Counter()     # 行き先に決まった駅


def shortest(src):
    if src in _dist:
        return _dist[src]
    d = {src: 0}
    done = set()
    pq = [(0, src)]
    while pq:
        c, u = heapq.heappop(pq)
        if u in done:
            continue
        done.add(u)
        for v, w in ADJ.get(u, []):
            nd = c + w
            if d.get(v) is None or nd < d[v]:
                d[v] = nd
                heapq.heappush(pq, (nd, v))
    _dist[src] = d
    return d


# 「今日のメインは？」の4択（app.js の MAIN_GROUPS と同じ）
MAIN_GROUPS = {
    "eat":    ["gourmet", "drinking"],
    "play":   ["shopping", "entertainment"],
    "green":  ["nature", "outdoor", "scenery"],
    "stroll": ["walk", "relax", "cafe"],
}
MOOD2GROUP = {}
for _g, _ks in MAIN_GROUPS.items():
    for _k in _ks:
        MOOD2GROUP[_k] = _g
# 「今日の事情」のチップ。app.js の SITUATIONS と同じ（お酒を飲む を含む）
SITUATION = {"drinking", "rainyDay", "lateNight", "fullDay", "shortStay"}
COMPANION_OF = {
    "ひとり": "solo", "恋人": "lover", "友人": "friend", "同僚": "friend",
    "家族（子ども）": "kids", "家族": "family", "配偶者": "family",
}


def main_score(st, g):
    return max(st["scores"].get(k, 0) for k in MAIN_GROUPS[g])


def soft_weight2(st, mains, companion):
    w = 1.0
    for g, v in (mains or {}).items():
        if v == "soft":
            w *= 2.2 ** (main_score(st, g) - 3)
    if companion == "lover":
        w *= 2.2 ** (st["scores"].get("romantic", 3) - 3)
    return w


def apply_hard(hf, tmaps, wishes, visited, mains=None, companion=None, home_names=None):
    allowed = PRIORITY_SET[hf["tier"]]
    out = []
    for st in STATIONS:
        if st["searchPriority"] not in allowed:
            continue
        # 出発駅そのものは行き先にならない（app.js と同じ扱い）
        if home_names and st["name"] in home_names:
            continue
        if hf["timeOn"]:
            ok = True
            for m in tmaps:
                t = m.get(st["id"])
                hi = float("inf") if hf["tmax"] >= 120 else hf["tmax"]
                if t is None or t < hf["tmin"] or t > hi:
                    ok = False
                    break
            if not ok:
                continue
        if hf["history"] == "only" and visited.get(st["id"], 0) > 0:
            continue
        bad = False
        for g, v in (mains or {}).items():
            if v == "must" and main_score(st, g) < 4:
                bad = True
                break
        if bad:
            continue
        if companion == "kids" and st["scores"].get("kids", 0) < 4:
            continue
        bad = False
        for k, mode in wishes.items():
            need = 5 if mode == "top" else 4
            if st["scores"].get(k, 0) < need:
                bad = True
                break
        if bad:
            continue
        out.append(st)
    return out


def dedupe(lst, tmaps):
    """app.js と同じく 駅名+エリア で1件に。最短で着ける方を残す。"""
    best = {}
    for st in lst:
        key = st["name"] + "\u0001" + st["area"]
        t = 0
        for m in tmaps:
            v = m.get(st["id"])
            if v is None:
                t = float("inf")
                break
            t = max(t, v)
        if key not in best or t < best[key][0]:
            best[key] = (t, st)
    return [v[1] for v in best.values()]


def sample_by(pool, n, wfn, rng):
    items = list(pool)
    out = []
    while len(out) < n and items:
        w = [max(0.0, wfn(s)) for s in items]
        tot = sum(w)
        if tot <= 0:
            i = rng.randrange(len(items))
        else:
            r = rng.random() * tot
            i = 0
            for i in range(len(items)):
                r -= w[i]
                if r <= 0:
                    break
        out.append(items.pop(i))
    return out


# =====================================================================
# その回の「本当の目的」と、実際にアプリへ入力する条件
# =====================================================================
SCENE_INTENT = {
    "holiday_day":   [],
    "weekday_night": ["drinking"],
    "holiday_night": ["gourmet"],
    "rainy":         ["rainyDay"],
    "sudden":        ["shortStay"],
    "fullday":       ["fullDay"],
    "latenight":     ["lateNight"],
}


def session_conditions(p, scene, rng):
    """その回の条件。『本当の目的(intent)』と『実際に入力した条件(wishes)』は別物。"""
    # 「いつも自然に行きたい人」でも、毎回そう思っているわけではない。
    # その回に頭にある目的を 0〜2 個だけ抜き出す。
    favs = list(p["favs"])
    rng.shuffle(favs)
    k = rng.choice([0, 1, 1, 2])
    strong = set(SCENE_INTENT[scene["key"]])     # その日の事情。はっきり意識している
    weak = set(favs[:k])                          # ふだんの好み。なんとなく
    intent = weak | strong
    # 家族連れは、言語化しないが「子どもが楽しめること」が常に目的にある
    if p["companion"].startswith("家族"):
        intent.add("_kids")
    if p["companion"] == "恋人" and rng.random() < 0.6:
        intent.add("romantic")

    tmin, tmax = p["base_time"]
    if scene["key"] == "weekday_night":
        tmax = min(tmax, 45)
    elif scene["key"] == "sudden":
        tmax = min(tmax, 30)
    elif scene["key"] == "fullday":
        tmax = max(tmax, 90)

    wishes, mains, companion = {}, {}, None

    if os.environ.get("DOKOIKU_UI") == "old":
        # 旧UI: 気分19個が「その他の絶対条件」に折りたたまれていた
        open_rate = {"低": 0.20, "中": 0.50, "高": 0.80}[p["skill"]]
        if rng.random() < open_rate:
            cands = [k for k in intent if not k.startswith("_")]
            rng.shuffle(cands)
            for k in cands[: rng.choice([1, 1, 2])]:
                wishes[k] = "top" if (p["uses_longpress"] and rng.random() < 0.3) else "on"
    else:
        # 新UI: 「誰と」と「今日のメイン4択」は常に見えているので、ほぼ全員が答える。
        # 状況（雨/深夜/一日/少しだけ）もチップで常時出ている。
        companion = COMPANION_OF.get(p["companion"])
        if rng.random() > {"低": 0.15, "中": 0.07, "高": 0.03}[p["skill"]]:
            pass          # ほとんどの人は「誰と」を答える
        else:
            companion = None
        for k in intent:
            if k.startswith("_"):
                continue
            if k in SITUATION:
                # 事情のチップはそのまま絶対条件になる
                if rng.random() < 0.8:
                    wishes[k] = "on"
                continue
            g = MOOD2GROUP.get(k)
            if not g:
                continue
            # はっきりした目的なら「絶対」、なんとなくなら「ちょっと」を選ぶ
            if mains.get(g) == "must":
                continue
            pm = 0.70 if k in strong else 0.25
            mains[g] = "must" if rng.random() < pm else "soft"
    return {
        "hf": {"tier": p["base_tier"], "timeOn": True, "tmin": tmin, "tmax": tmax,
               "history": "prefer"},
        "wishes": wishes, "mains": mains, "companion": companion,
        "intent": intent,
    }


# =====================================================================
# 結果の評価
# =====================================================================
MOOD_JA = {
    "drinking": "飲み", "gourmet": "ご飯", "cafe": "カフェ", "shopping": "買い物",
    "entertainment": "遊び", "nature": "自然", "walk": "街歩き", "scenery": "景色",
    "nightView": "夜景", "relax": "まったり", "active": "アクティブ", "romantic": "デート",
    "unique": "変わった所", "rainyDay": "雨でも", "indoor": "屋内", "outdoor": "外遊び",
    "lateNight": "深夜", "fullDay": "一日", "shortStay": "短時間",
}


def judge(p, st, intent, scene, tmaps):
    """その駅がその人の目的に合っているか。合わない理由を返す。"""
    sc = st["scores"]
    bad = []
    for k in intent:
        if k == "_kids":
            if sc.get("kids", 0) < 4:
                bad.append("子ども向けではない")
            continue
        if sc.get(k, 0) < 3:
            bad.append(f"{MOOD_JA.get(k, k)}を求めていたのに弱い")
    # 場面ごとの地雷
    if scene["when"] == "夜" and max(sc.get("lateNight", 0), sc.get("nightView", 0)) < 3 \
            and max(sc.get("drinking", 0), sc.get("gourmet", 0)) < 4:
        bad.append("夜に行っても開いていない")
    if scene["key"] == "rainy" and max(sc.get("rainyDay", 0), sc.get("indoor", 0)) < 4:
        bad.append("雨をしのげない")
    if scene["key"] == "fullday" and sc.get("fullDay", 0) < 4:
        bad.append("一日は持たない")
    if scene["key"] == "latenight" and sc.get("lateNight", 0) < 4:
        bad.append("終電後は何も無い")
    # 食事は「滞在が長い」「夜」「食べ物が目的」のときだけ不満になる
    food_matters = scene["key"] in ("fullday", "weekday_night", "holiday_night", "latenight") \
        or bool({"gourmet", "drinking", "cafe"} & intent)
    if food_matters and max(sc.get("gourmet", 0), sc.get("drinking", 0), sc.get("cafe", 0)) <= 2:
        bad.append("食べる所が無い")
    if not (st.get("dateFeature") or "").strip():
        bad.append("どんな街か分からない")
    return bad


def run(n_persona=500, months=12, seed=424242):
    people = P.build(n_persona)
    rng = random.Random(seed)
    log = []
    per_person = []

    for p in people:
        tmaps_single = [shortest(p["home_id"])]
        home_names = {p["home"]}
        if p["uses_multi_base"]:
            # 友人と待ち合わせ想定でもう1駅
            other = P._pick(rng, P.HOME_WEIGHTS)
            tmaps_multi = [shortest(p["home_id"]), shortest(P.BY_NAME[other]["id"])]
            home_names.add(other)
        else:
            tmaps_multi = tmaps_single

        visited = {}
        streak_bad = 0
        churned_at = None
        sessions = max(1, int(round(p["freq"] * months)))
        rec = {"p": p, "n": 0, "zero": 0, "bad": 0, "good": 0, "dull": 0,
               "rerolls": 0, "reasons": collections.Counter(), "churn": None}

        for s in range(sessions):
            if churned_at is not None:
                break
            scene = P.scene_for(rng)
            cond = session_conditions(p, scene, rng)
            tmaps = tmaps_multi if p["uses_multi_base"] else tmaps_single
            rec["n"] += 1

            cands = dedupe(apply_hard(cond["hf"], tmaps, cond["wishes"], visited,
                                      cond.get("mains"), cond.get("companion"), home_names), tmaps)
            if not cands:
                # 条件をゆるめる提案に従う人もいる（習熟度が高いほど従う）
                if rng.random() < {"低": 0.25, "中": 0.5, "高": 0.8}[p["skill"]]:
                    cond["wishes"] = {}
                    soft = {g: "soft" for g in (cond.get("mains") or {})}
                    cands = dedupe(apply_hard(cond["hf"], tmaps, {}, visited,
                                              soft, cond.get("companion"), home_names), tmaps)
                    cond["mains"] = soft
                if not cands:
                    rec["zero"] += 1
                    streak_bad += 1
                    rec["reasons"]["候補0件で何も出ない"] += 1
                    if streak_bad >= 4:
                        churned_at = s
                        rec["churn"] = s
                    continue

            shown = sample_by(cands, 10, lambda s_: (0.2 ** visited.get(s_["id"], 0))
                                  * soft_weight2(s_, cond.get("mains"), cond.get("companion")), rng)
            # 「ここは嫌だ」で外す
            keep = [x for x in shown if rng.random() > p["picky"] * 0.25]
            if not keep:
                keep = shown
            # 引き直し（ピンとこなければ）
            tries = 0
            while tries < 2 and rng.random() < p["picky"] * 0.4:
                rec["rerolls"] += 1
                shown = sample_by(cands, 10, lambda s_: (0.2 ** visited.get(s_["id"], 0))
                                  * soft_weight2(s_, cond.get("mains"), cond.get("companion")), rng)
                keep = [x for x in shown if rng.random() > p["picky"] * 0.25] or shown
                tries += 1

            pick = rng.choice(keep)
            SEEN_SHOWN.update(x["name"] for x in shown)
            SEEN_PICKED[pick["name"]] += 1
            seen_before = visited.get(pick["id"], 0) > 0
            bad = judge(p, pick, cond["intent"], scene, tmaps)
            visited[pick["id"]] = visited.get(pick["id"], 0) + 1

            if bad:
                rec["bad"] += 1
                for b in bad:
                    rec["reasons"][b] += 1
                streak_bad += 1
            elif seen_before:
                rec["dull"] += 1
                rec["reasons"]["前に行った駅がまた出た"] += 1
                streak_bad += 0.5      # 退屈だけではやめない。じわじわ効く。
            else:
                rec["good"] += 1
                streak_bad = 0

            log.append({"seg": p["seg_label"], "scene": scene["label"], "skill": p["skill"],
                        "tier": p["base_tier"], "bad": len(bad) > 0, "zero": False,
                        "wishes": len(cond["wishes"]) + len(cond.get("mains") or {}), "companion": p["companion"],
                        "nth": s + 1, "home": p["home"]})
            if streak_bad >= 4:
                churned_at = s
                rec["churn"] = s
        per_person.append(rec)
    return people, per_person, log


def report(people, per_person, log):
    n = len(people)
    tot_s = sum(r["n"] for r in per_person)
    print("=" * 74)
    print(f"ペルソナ {n} 人 / 延べ {tot_s} セッション（1年間の想定）")
    print("=" * 74)

    good = sum(r["good"] for r in per_person)
    bad = sum(r["bad"] for r in per_person)
    dull = sum(r["dull"] for r in per_person)
    zero = sum(r["zero"] for r in per_person)
    print(f"\n【結果の内訳】")
    for lbl, v in [("満足（目的に合う・初めての駅）", good), ("事故（目的に合わない）", bad),
                   ("退屈（前に行った駅）", dull), ("不発（候補0件）", zero)]:
        print(f"  {lbl:30s} {v:6d} ({v/tot_s*100:5.1f}%)")

    churned = [r for r in per_person if r["churn"] is not None]
    print(f"\n【離脱】不満が4回ぶん続いたらやめる想定（退屈は0.5回ぶん）")
    print(f"  やめた人 {len(churned)} / {n} 人 ({len(churned)/n*100:.1f}%)")
    cs = collections.Counter(r["p"]["seg_label"] for r in churned)
    allseg = collections.Counter(p["seg_label"] for p in people)
    for k, v in sorted(cs.items(), key=lambda x: -x[1] / allseg[x[0]]):
        print(f"    {k:28s} {v:3d}/{allseg[k]:3d} ({v/allseg[k]*100:5.1f}%)")

    print(f"\n【不満の理由（多い順）】")
    allr = collections.Counter()
    for r in per_person:
        allr.update(r["reasons"])
    for k, v in allr.most_common(14):
        print(f"  {k:34s} {v:6d} 回 ({v/tot_s*100:5.1f}%)")

    print(f"\n【セグメント別の満足率】")
    byseg = collections.defaultdict(lambda: [0, 0])
    for r in per_person:
        byseg[r["p"]["seg_label"]][0] += r["good"]
        byseg[r["p"]["seg_label"]][1] += r["n"]
    for k, (g, t) in sorted(byseg.items(), key=lambda x: x[1][0] / max(1, x[1][1])):
        print(f"  {k:28s} {g/max(1,t)*100:5.1f}%  ({t}セッション)")

    print(f"\n【習熟度別の満足率】条件を使いこなせるかで差が出るか")
    bysk = collections.defaultdict(lambda: [0, 0])
    for r in per_person:
        bysk[r["p"]["skill"]][0] += r["good"]
        bysk[r["p"]["skill"]][1] += r["n"]
    for k in ("低", "中", "高"):
        g, t = bysk[k]
        print(f"  習熟度{k}  {g/max(1,t)*100:5.1f}%  ({t}セッション)")

    print(f"\n【場面別の満足率】")
    byscene = collections.defaultdict(lambda: [0, 0])
    for e in log:
        byscene[e["scene"]][1] += 1
        if not e["bad"]:
            byscene[e["scene"]][0] += 1
    for k, (g, t) in sorted(byscene.items(), key=lambda x: x[1][0] / max(1, x[1][1])):
        print(f"  {k:16s} {g/max(1,t)*100:5.1f}%  ({t}セッション)")

    print(f"\n【最初の3回で何が起きるか】ここで見限られると戻ってこない")
    for lo, hi, lbl in [(1, 1, "1回目"), (2, 3, "2〜3回目"), (4, 10, "4〜10回目"), (11, 999, "11回目以降")]:
        sub = [e for e in log if lo <= e["nth"] <= hi]
        if not sub:
            continue
        g = sum(1 for e in sub if not e["bad"])
        print(f"  {lbl:12s} 満足率 {g/len(sub)*100:5.1f}%  ({len(sub)}セッション)")
    early = [r for r in per_person if r["churn"] is not None and r["churn"] <= 5]
    print(f"  5回以内にやめた人: {len(early)}/{len(people)} ({len(early)/len(people)*100:.1f}%)")

    print(f"\n【出発駅ごとの満足率】下位8つ")
    byh = collections.defaultdict(lambda: [0, 0])
    for e in log:
        byh[e["home"]][1] += 1
        if not e["bad"]:
            byh[e["home"]][0] += 1
    rows = [(h, g, t) for h, (g, t) in byh.items() if t >= 20]
    for h, g, t in sorted(rows, key=lambda x: x[1] / x[2])[:8]:
        print(f"  {h:22s} {g/t*100:5.1f}%  ({t}セッション)")

    print(f"\n【実際に世に出てくる駅の数】データは1515駅ある")
    print(f"  候補として表示された駅  : {len(SEEN_SHOWN):4d} 駅")
    print(f"  行き先に選ばれた駅      : {len(SEEN_PICKED):4d} 駅")
    top = SEEN_PICKED.most_common(10)
    tot_pick = sum(SEEN_PICKED.values())
    print(f"  上位10駅が占める割合    : {sum(v for _, v in top)/max(1,tot_pick)*100:.1f}%")
    print("  よく出る駅: " + " ".join(f"{k}({v})" for k, v in top))

    print(f"\n【既定の設定で何駅から選ばれるか】出発駅ごとの候補数")
    import statistics as _st
    homes = sorted({p["home"] for p in people})
    counts = []
    for h in homes:
        m = shortest(P.BY_NAME[h]["id"])
        c = len(dedupe(apply_hard({"tier": "standard", "timeOn": True, "tmin": 0, "tmax": 60,
                                   "history": "prefer"}, [m], {}, {}), [m]))
        counts.append((h, c))
    vals = [c for _, c in counts]
    print(f"  中央値 {int(_st.median(vals))}駅 / 最小 {min(vals)}駅 / 最大 {max(vals)}駅")
    worst = sorted(counts, key=lambda x: x[1])[:8]
    print("  少ない出発駅: " + " ".join(f"{h}={c}" for h, c in worst))

    print(f"\n【条件を指定したか】")
    w0 = sum(1 for e in log if e["wishes"] == 0)
    print(f"  気分を1つも指定しなかった: {w0}/{len(log)} ({w0/max(1,len(log))*100:.1f}%)")
    g0 = sum(1 for e in log if e["wishes"] == 0 and not e["bad"])
    g1 = sum(1 for e in log if e["wishes"] > 0 and not e["bad"])
    n1 = len(log) - w0
    print(f"    指定なしの満足率: {g0/max(1,w0)*100:5.1f}%")
    print(f"    指定ありの満足率: {g1/max(1,n1)*100:5.1f}%")


if __name__ == "__main__":
    quick = "--quick" in sys.argv
    people, per_person, log = run(100 if quick else 500, months=12)
    report(people, per_person, log)
