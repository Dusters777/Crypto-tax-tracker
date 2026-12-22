# A second, independent first-in first-out calculation, using exact decimals
import json, sys
from decimal import Decimal as D, getcontext
from datetime import datetime, timezone
getcontext().prec = 40
worst = 0; data = json.load(open(sys.argv[1]))
day = lambda t: datetime.fromtimestamp(t, timezone.utc).date()
def long_term(a, s):
    a, s = day(a), day(s)
    try: ann = a.replace(year=a.year + 1)
    except ValueError: ann = a.replace(year=a.year + 1, month=3, day=1)
    return s > ann if not (a.month == 2 and a.day == 29) else s >= ann
for case in data:
    lots = {}; gain = {}
    def draw(key, q):
        got = []; L = lots.setdefault(key, []); L.sort(key=lambda l: l[0])
        while q > 0 and L:
            l = L[0]; u = min(l[1], q); c = l[2] * u / l[1]; got.append([l[0], u, c, l[3]]); l[1] -= u; l[2] -= c; q -= u
            if l[1] <= D("1e-12"): L.pop(0)
        return got, q
    def book(t, acq, known, amount):
        k = (day(t).year, known and long_term(acq, t)); gain[k] = gain.get(k, D(0)) + amount
    for s in sorted(case["S"], key=lambda s: s["ts"]):
        q = D(repr(s["q"])); key = (s["pool"], s["a"])
        if s["k"] == "in": lots.setdefault(key, []).append([s["ts"], q, D(repr(s["cost"])), True])
        elif s["k"] == "out":
            got, short = draw(key, q); usd = D(repr(s["usd"]))
            for acq, u, c, known in got: book(s["ts"], acq, known, usd * u / q - c)
            if short > 0: book(s["ts"], 0, False, usd * short / q)
        else:
            got, short = draw(key, q); f = D(repr(s["qIn"])) / q
            if short > D("1e-9") * q: got.append([s["ts"], short, D(0), False])
            for acq, u, c, known in got:
                lots.setdefault((s["to"], s["a"]), []).append([acq, u * f, c * f, known])
                if f < 1: book(s["ts"], acq, known, D(repr(s["feeUsd"])) * u / q - c * (1 - f))
    for i, y in enumerate(range(2022, 2027)):
        for j, L in enumerate((False, True)): worst = max(worst, abs(float(gain.get((y, L), 0)) - case["g"][i][j]))
    worst = max(worst, abs(float(sum((l[2] for L in lots.values() for l in L), D(0))) - case["held"]))
print(json.dumps({"worst": worst, "n": len(data)}))
