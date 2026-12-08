#!/usr/bin/env python3
"""問題データの形式チェック（標準ライブラリのみ）。

使い方（data/questions/ フォルダで実行）:
    python3 tools/check_data.py

チェックする内容:
  ../words.csv          ... 列（豆知識 tip をふくむ）、空欄、level が 1/3/5、レベルごとの語数、単語の重複、
                            レベル×品詞ごとの語数（4択の誤答を作るため 4 以上）
  questions_math_test.csv ... 列、id の重複、level が 1/3/5、4つの選択肢が全部異なる、
                            answer が 1〜4、解説が空でない、
                            「12 × 5 =」「1/2 + 1/3 =」のような単純な計算問題は独立に計算して照合
"""
import csv
import re
import sys
from collections import Counter
from fractions import Fraction
from pathlib import Path

BASE = Path(__file__).resolve().parent.parent
LEVELS = {"1", "3", "5"}
WORD_COLS = ["word", "meaning_ja", "pos", "example_en", "example_ja", "level", "tip"]
Q_COLS = ["id", "subject", "level", "unit", "q", "c1", "c2", "c3", "c4", "answer", "exp"]
errors = []


def err(msg):
    errors.append(msg)


def read(path, cols):
    if not path.exists():
        err(f"{path.name}: ファイルがありません")
        return []
    with path.open(encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        if reader.fieldnames != cols:
            err(f"{path.name}: 列が違います {reader.fieldnames}")
            return []
        return list(reader)


def check_words(rows, name):
    seen = set()
    per_level = Counter()
    per_level_pos = Counter()
    for i, r in enumerate(rows, start=2):
        for c in WORD_COLS:
            if not r[c].strip():
                err(f"{name}:{i} {c} が空です")
        if r["level"] not in LEVELS:
            err(f"{name}:{i} level は 1/3/5 のどれか（{r['level']}）")
        if r["word"] in seen:
            err(f"{name}:{i} 単語が重複: {r['word']}")
        seen.add(r["word"])
        per_level[r["level"]] += 1
        per_level_pos[(r["level"], r["pos"])] += 1
    for (lv, pos), n in sorted(per_level_pos.items()):
        if n < 4:
            err(f"{name}: level {lv} の {pos} が {n} 語しかありません（4択の誤答用に4語以上）")
    return per_level


ARITH = re.compile(r"^[0-9+\-×÷()./ ]+ =$")


def check_questions(rows, name):
    seen = set()
    per_level = Counter()
    answers = Counter()
    for i, r in enumerate(rows, start=2):
        if r["id"] in seen:
            err(f"{name}:{i} id が重複: {r['id']}")
        seen.add(r["id"])
        if r["level"] not in LEVELS:
            err(f"{name}:{i} level は 1/3/5 のどれか（{r['level']}）")
        per_level[r["level"]] += 1
        choices = [r[f"c{k}"] for k in range(1, 5)]
        if any(not c.strip() for c in choices):
            err(f"{name}:{i} 空の選択肢があります")
        if len(set(choices)) != 4:
            err(f"{name}:{i} 選択肢が重複しています: {choices}")
        if r["answer"] not in {"1", "2", "3", "4"}:
            err(f"{name}:{i} answer は 1〜4（{r['answer']}）")
            continue
        answers[r["answer"]] += 1
        if not r["exp"].strip():
            err(f"{name}:{i} 解説が空です")
        # 単純な計算問題だけ、独立に計算して照合する
        q = r["q"].strip()
        if ARITH.match(q):
            try:
                value = eval(q[:-2].replace("×", "*").replace("÷", "/"), {"__builtins__": {}})
                chosen = choices[int(r["answer"]) - 1]
                if abs(float(Fraction(chosen)) - value) > 1e-9:
                    err(f"{name}:{i} 計算が合いません: {q} → {value}、選択肢は {chosen}")
            except Exception:
                pass  # 「あまり」「分数」などの形は照合の対象外
    return per_level, answers


def main():
    words = read(BASE.parent / "words.csv", WORD_COLS)
    wl = check_words(words, "data/words.csv") if words else {}
    print("英単語  レベル別の語数 :", dict(sorted(wl.items())))
    for subject, label in [("math", "数学"), ("science", "理科"), ("social", "社会")]:
        name = f"questions_{subject}_test.csv"
        qs = read(BASE / name, Q_COLS)
        if not qs:
            continue
        for i, r in enumerate(qs, start=2):
            if r["subject"] != subject:
                err(f"{name}:{i} subject が {subject} ではありません（{r['subject']}）")
        ql, ans = check_questions(qs, name)
        print(f"{label}    レベル別の問題数:", dict(sorted(ql.items())),
              " 正解番号の分布:", dict(sorted(ans.items())))
    if errors:
        print(f"\n問題が {len(errors)} 件あります:")
        for e in errors:
            print(" -", e)
        sys.exit(1)
    print("\nOK: 問題は見つかりませんでした")


if __name__ == "__main__":
    main()
