#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
data/stations.json の dateFeature（街の特徴）と scores を補完・修正する。

背景
  - pr=3 の 1246 駅は dateFeature が空で、スコアも全項目1のプレースホルダ。
    そのままだと「気分」を1つでも選んだ瞬間に必ず候補から外れる。
  - ここでは「実在の特徴を確実に説明できる駅」だけを手作業でキュレーションし、
    特徴文とスコアの両方を与える。推測で埋めることはしない。

使い方
  python3 tools/enrich_features.py --dry-run   # 差分の確認だけ
  python3 tools/enrich_features.py             # data/stations.json を更新
"""
import json, argparse, os, sys
from collections import Counter as collections_Counter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PATH = os.path.join(ROOT, "data", "stations.json")
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from curated_features import CURATED, SCORE_FIXES, PROFILES, KEYS, BASE
from curated_core import CORE, FIVES, FOURS, PRIORITY_FIX, ICONIC, LATE_NIGHT, KIDS, CAPS


def build_scores(profile, over):
    s = dict(BASE)
    if profile:
        s.update(PROFILES[profile])
    s.update(over or {})
    return s


def key_variants(st):
    """(駅名, エリア) 優先、無ければ駅名のみで引く"""
    return [(st["name"], st["area"]), st["name"]]


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--dry-run", action="store_true")
    args = ap.parse_args()

    data = json.load(open(PATH, encoding="utf-8"))

    filled, rescored, fixed, unmatched = 0, 0, 0, []
    used = set()

    cored = 0
    for st in data:
        # ① 中核駅(pr=1,2)は CORE で特徴文もスコアも書き直す
        if st["name"] in CORE:
            feature, scores = CORE[st["name"]]
            st["dateFeature"] = feature
            st["scores"] = dict(scores)
            cored += 1
            used.add(st["name"])
            continue

        # ② それ以外は、プレースホルダ状態(pr=3)の駅だけ補完する
        for k in key_variants(st):
            if k in CURATED:
                used.add(k)
                if (st.get("dateFeature") or "").strip():
                    break
                feature, profile, over = CURATED[k]
                st["dateFeature"] = feature
                st["scores"] = build_scores(profile, over)
                filled += 1
                rescored += 1
                break

        # ③ CORE の対象外で、記述とスコアが矛盾しているものを補正
        for k in key_variants(st):
            if k in SCORE_FIXES:
                st["scores"].update(SCORE_FIXES[k])
                fixed += 1
                used.add(k)
                break

    # ①.5 種別(searchPriority)の分類漏れを補正。CORE適用より先に効かせる必要は無いが、
    #      pr が変わると CORE の対象範囲も変わるため、ここで反映する。
    prfix = 0
    for st in data:
        if st["name"] in PRIORITY_FIX and st["searchPriority"] != PRIORITY_FIX[st["name"]]:
            st["searchPriority"] = PRIORITY_FIX[st["name"]]
            prfix += 1
    print(f"中核駅(pr=1,2)を書き直し: {cored} 駅 / 種別の分類を補正: {prfix} 駅")

    # ④ 「5」の較正：長押し(★最優先)で残るのは代表格だけにする。
    #    ホワイトリストに載っていれば 5 に、載っていない 5 は 4 に落とす。
    promoted = demoted = 0
    for st in data:
        for mood, names in FIVES.items():
            cur = st["scores"].get(mood, 0)
            if st["name"] in names:
                if cur < 5:
                    st["scores"][mood] = 5
                    promoted += 1
            elif cur >= 5:
                st["scores"][mood] = 4
                demoted += 1
    # ⑤ 「4」の下限保証：その気分で十分成立する駅は最低4にする
    floored = 0
    for st in data:
        for mood, names in FOURS.items():
            if st["name"] in names and st["scores"].get(mood, 0) < 4:
                st["scores"][mood] = 4
                floored += 1
    print(f"5に格上げ: {promoted} 件 / 5→4に格下げ: {demoted} 件 / 4に底上げ: {floored} 件")

    # ⑤.5 lateNight（深夜）はここで一括して決める。
    #     この項目は「夕方から出かける」ではなく「終電を逃しても遊べる」を指す。
    #     飲みの強さとは別物（立石や西荻窪のように、名店はあっても
    #     早じまいする飲み屋街は深夜には向かない）ので、他のスコアからは
    #     導かず、LATE_NIGHT の名指しだけを根拠にする。
    #     載っていない駅は「終電後は何も無い」とみなして 2 以下に抑える。
    ln5 = ln4 = 0
    for st in data:
        v = LATE_NIGHT.get(st["name"])
        if v is None:
            st["scores"]["lateNight"] = min(st["scores"].get("lateNight", 2), 2)
        else:
            st["scores"]["lateNight"] = v
            if v >= 5:
                ln5 += 1
            else:
                ln4 += 1
    print(f"深夜: 朝まで(5) {ln5} 駅 / 終電後も開いている(4) {ln4} 駅")
    for n in set(LATE_NIGHT) - {s["name"] for s in data}:
        unmatched.append(f"LATE_NIGHT の {n}")

    # ⑤.7 子ども連れ適性(kids)。KIDS に無い駅は 3（＝絞り込みでは残らない）。
    #      ただし pr=3 は数が多く個別に調べきれないので、遊べる施設がはっきり
    #      ある駅だけ 4 に上げる（公園だけの駅は遊具が無いことも多いので、
    #      自然と外遊びの両方が揃っている場合に限る）。
    kd = collections_Counter()
    for st in data:
        v = KIDS.get(st["name"])
        if v is None:
            sc = st["scores"]
            # 「自然4＋外遊び4」で拾うと、田園や河川敷の駅が軒並み子ども向けに
            # なってしまう（遊具も施設も無い）。遊べる施設がある駅だけに限る。
            if st["searchPriority"] == 3 and sc.get("entertainment", 0) >= 4:
                v = 4
            else:
                v = 3
        st["scores"]["kids"] = v
        kd[v] += 1
    print("子ども連れ適性: " + " / ".join(f"{k}:{kd[k]}駅" for k in sorted(kd, reverse=True)))
    for n in set(KIDS) - {s["name"] for s in data}:
        unmatched.append(f"KIDS の {n}")

    # ⑤.8 スコアの上限。ウェブで確かめた実態に合わせて過大な値を抑える。
    #      FIVES/FOURS の較正より後に置くことで、ホワイトリストの底上げも上書きする。
    capped = 0
    for st in data:
        for mood, hi in CAPS.get(st["name"], {}).items():
            if st["scores"].get(mood, 0) > hi:
                st["scores"][mood] = hi
                capped += 1
    print(f"上限を適用: {capped} 項目")
    for n in set(CAPS) - {s["name"] for s in data}:
        unmatched.append(f"CAPS の {n}")

    # ⑥ 王道度(iconic)を付与。未指定は種別から決める。
    #    「定番だけ」で一様抽選になり、渋谷と高幡不動が同確率になる問題への対処。
    icn = collections_Counter()
    for st in data:
        v = ICONIC.get(st["name"])
        if v is None:
            v = {1: 3, 2: 2, 3: 1}[st["searchPriority"]]
        st["iconic"] = v
        icn[v] += 1
    print("王道度の分布: " + " / ".join(f"{k}:{icn[k]}駅" for k in sorted(icn, reverse=True)))
    for n in set(ICONIC) - {s["name"] for s in data}:
        unmatched.append(f"ICONIC の {n}")

    allnames_f = {s["name"] for s in data}
    for mood, names in FOURS.items():
        for n in names - allnames_f:
            unmatched.append(f"FOURS[{mood}] の {n}")

    # ホワイトリストにあるのにデータに無い駅名を警告
    allnames = {s["name"] for s in data}
    for mood, names in FIVES.items():
        for n in names - allnames:
            unmatched.append(f"FIVES[{mood}] の {n}")

    for k in list(CORE) + list(CURATED) + list(SCORE_FIXES):
        if k not in used:
            unmatched.append(k)

    print(f"特徴を補完: {filled} 駅")
    print(f"スコアを設定: {rescored} 駅")
    print(f"既存スコアの矛盾を補正: {fixed} 駅")
    if unmatched:
        print(f"\n⚠ データに見つからなかったキー ({len(unmatched)}):")
        for k in unmatched:
            print("   ", k)

    still = [s for s in data if not (s.get("dateFeature") or "").strip()]
    print(f"\n残りの未設定: {len(still)} 駅")

    if args.dry_run:
        print("\n(--dry-run のため書き込みませんでした)")
        return

    with open(PATH, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False, indent=2)
    print(f"\n書き込みました: {PATH}")


if __name__ == "__main__":
    main()
