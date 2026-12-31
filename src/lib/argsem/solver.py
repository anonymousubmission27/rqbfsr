# MIT License - Copyright (c) 2026 DIMES - Università degli Studi della Calabria
# https://github.com/frankthequeen/argumentation-designer
#
# Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
# documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
# rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
# permit persons to whom the Software is furnished to do so, subject to the following conditions:
# The above copyright notice and this permission notice shall be included in all copies or substantial portions of the
# Software.
# THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
# WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR
# COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
# OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

import json
import math

import clingo
import numpy as np

SWITCH_BACK = False
EUL_MLP_EPS = 0.1


def base_weight(tau):
    return tau if SWITCH_BACK else min(max(tau, EUL_MLP_EPS), 1 - EUL_MLP_EPS)


EXTENDED_ATTACKS = """
reaches(X,Y) :- support(X,Y).
reaches(X,Y) :- support(X,Z), reaches(Z,Y).
cycle(X) :- arg(X), reaches(X,X).
argu(X) :- arg(X), not cycle(X).
atta(X,Y) :- att(X,Y), argu(X), argu(Y).
atta(X,Y) :- att(X,Z), argu(X), argu(Z), support(Z,Y), argu(Y).
"""

LABELS = """
ou(X) :- arg(X), cycle(X).
ou(X) :- argu(Y), atta(Y,X), in(Y).
un(X) :- argu(X), not in(X), not ou(X).

#show in/1.
#show ou/1.
#show un/1.
"""


def quiet_logger(msg, code):
    pass


def compute(graph, encoding):
    ctl = clingo.Control(logger=quiet_logger)
    ctl.configuration.solve.models = 0
    ctl.add("base", [], graph + "\n" + EXTENDED_ATTACKS + encoding + "\n" + LABELS)
    ctl.ground([("base", [])])

    results = []
    with ctl.solve(yield_=True) as handle:
        for m in handle:
            results.append(str(m))
    return results


def parse_qbaf_from_string(input_data):
    initial_scores = {}
    attackers = {}
    supporters = {}
    weights_rel = {}

    lines = [line.strip() for line in input_data.strip().splitlines() if line.strip()]

    for line in lines:
        if line.startswith('arg('):
            inside = line[len('arg('):-2]
            parts = [x.strip() for x in inside.split(',')]
            name = parts[0]
            score = float(parts[1]) if len(parts) > 1 else 1.0

            initial_scores[name] = score
            attackers[name] = []
            supporters[name] = []
            weights_rel[name] = {}

    for line in lines:
        if line.startswith('att(') or line.startswith('support('):
            is_att = line.startswith('att(')
            prefix = 'att(' if is_att else 'support('

            inside = line[len(prefix):-2]
            parts = [x.strip() for x in inside.split(',')]

            source, target = parts[0], parts[1]
            weight = float(parts[2]) if len(parts) > 2 else 1.0

            if is_att:
                if target in attackers:
                    attackers[target].append(source)
            else:
                if target in supporters:
                    supporters[target].append(source)

            if source in weights_rel:
                weights_rel[source][target] = weight

    return initial_scores, attackers, supporters, weights_rel


def parse_means(input_data):
    means = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('mean('):
            f, src, w = [x.strip() for x in line[len('mean('):-2].split(',')]
            means.setdefault(f, []).append((src, float(w)))
    return means


def parse_votes(input_data):
    votes = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('vote('):
            f, src, thr, tie, w, rule = [x.strip() for x in line[len('vote('):-2].split(',')]
            v = votes.setdefault(f, [float(thr), tie == '1', int(rule), []])
            v[3].append((src, float(w)))
    return {f: tuple(v) for f, v in votes.items()}


TIE_EPS = 1e-9


def vote_score(vote, score, t):
    thr, tie, rule, sources = vote
    if not sources:
        return 0.0
    if rule == 2:
        return 1.0 if all(score[x][t] >= thr for x, _ in sources) else 0.0
    if rule == 1:
        d = sum(w * (score[x][t] - thr) for x, w in sources)
    else:
        d = sum(w if score[x][t] >= thr else -w for x, w in sources)
    if abs(d) <= TIE_EPS:
        return 1.0 if tie else 0.0
    return 1.0 if d > 0 else 0.0


def parse_discs(input_data):
    discs = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('disc('):
            f, up, *cuts = [x.strip() for x in line[len('disc('):-2].split(',')]
            discs[f] = (up == '1', [float(c) for c in cuts])
    return discs


def disc_value(disc, v):
    up, cuts = disc
    i = sum(1 for c in cuts if (v >= c if up else v > c))
    return i / len(cuts)


def parse_pqbs(input_data):
    pqbs = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('pqb('):
            f, src, c = [x.strip() for x in line[len('pqb('):-2].split(',')]
            v = pqbs.setdefault(f, [float(c), []])
            v[1].append(src)
    return {f: tuple(v) for f, v in pqbs.items()}


def pqb_score(a, pqb, score, t, sem, params, gamma):
    c, sources = pqb
    strength, att, sup = {a: [score[a][0]]}, [], []
    for i, x in enumerate(sources):
        k = f"__pqb{i}"
        s = score[x][t]
        strength[k] = [min(1.0, 2 * abs(s - c))]
        (att if s < c else sup).append(k)
    rel = {k: {} for k in att + sup}
    return SEMANTICS[sem](a, 0, {a: att}, {a: sup}, strength, rel, params, gamma)


def mean_score(sources, score, t):
    den = sum(w for _, w in sources)
    if den <= 0:
        return sum(score[x][t] for x, _ in sources) / len(sources)
    return sum(w * score[x][t] for x, w in sources) / den


def alpha_plus(a, t, supporters, score, weights_rel, mode):
    r = 1.0 if mode == "product" else 0.0
    for x in supporters[a]:
        w = weights_rel[x].get(a, 1.0)
        if mode == "product":
            r *= (1 - (score[x][t] * w))
        else:
            r += (score[x][t] * w)
    return r


def alpha_minus(a, t, attackers, score, weights_rel, mode):
    r = 1.0 if mode == "product" else 0.0
    for x in attackers[a]:
        w = weights_rel[x].get(a, 1.0)
        if mode == "product":
            r *= (1 - (score[x][t] * w))
        else:
            r += (score[x][t] * w)
    return r


def aggregation(a, t, attackers, supporters, score, weights_rel, mode):
    alpha_m = alpha_minus(a, t, attackers, score, weights_rel, mode)
    alpha_p = alpha_plus(a, t, supporters, score, weights_rel, mode)

    if mode == "product":
        return alpha_m - alpha_p
    if mode == "sum":
        return alpha_p - alpha_m

    alpha = alpha_p - alpha_m
    if alpha_m == 0 and alpha_p == 0:
        return alpha * abs(alpha)
    if mode == "deltamax":
        return alpha * abs(alpha) / max(alpha_p, alpha_m)
    return alpha * abs(alpha) / (alpha_p + alpha_m)


def eul(a, t, attackers, supporters, score, weights_rel, params=None, gamma=None):
    tau_a = base_weight(score[a][0])
    alpha = aggregation(a, t, attackers, supporters, score, weights_rel, "sum")
    return 1 - (1 - tau_a**2) / (1 + tau_a * (math.e**alpha))


def dfq(a, t, attackers, supporters, score, weights_rel, params=None, gamma=None):
    tau_a = score[a][0]
    alpha = aggregation(a, t, attackers, supporters, score, weights_rel, "product")
    return tau_a + tau_a * min(0, alpha) + (1 - tau_a) * max(0, alpha)


def qen(a, t, attackers, supporters, score, weights_rel, params=None, gamma=None):
    tau_a = score[a][0]
    agg = aggregation(a, t, attackers, supporters, score, weights_rel, "sum")
    E = (agg**2) / (1 + (agg**2))
    if agg <= 0:
        return (1 - E) * tau_a
    return E + (1 - E) * tau_a


def mlp(a, t, attackers, supporters, score, weights_rel, params=None, gamma=None):
    tau_a = base_weight(score[a][0])
    alpha = aggregation(a, t, attackers, supporters, score, weights_rel, "sum")
    if tau_a == 0 or tau_a == 1:
        return tau_a
    v = math.log(tau_a / (1 - tau_a)) + alpha
    return 1 / (1 + math.exp(-v))


def drl(a, t, attackers, supporters, score, weights_rel, params, gamma=1.0):
    tau_a = score[a][0]
    delta = aggregation(a, t, attackers, supporters, score, weights_rel, params)
    return (max(-1, min(1, (2 * tau_a - 1 + delta * gamma))) + 1) / 2


def ddr(a, t, attackers, supporters, score, weights_rel, params, gamma=1.0):
    tau_a = score[a][0]
    delta = aggregation(a, t, attackers, supporters, score, weights_rel, params)
    z = (2 * tau_a - 1 + delta * gamma)
    return float((np.logaddexp(0, 100 * (z + 1)) - np.logaddexp(0, 100 * (z - 1))) / 200)


SEMANTICS = {"drl": drl, "ddr": ddr, "eul": eul, "dfq": dfq, "mlp": mlp, "qen": qen}


def to_stop_qbaf(attackers, score, t, epsilon):
    for a in attackers.keys():
        if abs(score[a][t] - score[a][t-1]) > epsilon:
            return False
    return True


MAX_ITER = 2000


def compute_qbaf_with_results(content, sem, params=None, gamma=None, epsilon=1e-2, max_iter=MAX_ITER, exact=False):
    initial_scores, attackers, supporters, weights_rel = parse_qbaf_from_string(content)
    means = {f: src for f, src in parse_means(content).items() if f in attackers and all(x in attackers for x, _ in src)}
    votes = {f: v for f, v in parse_votes(content).items() if f in attackers and all(x in attackers for x, _ in v[3])}
    discs = {f: d for f, d in parse_discs(content).items() if f in attackers}
    pqbs = {f: q for f, q in parse_pqbs(content).items() if f in attackers and all(x in attackers for x in q[1])}

    score = {}
    for a in attackers.keys():
        score[a] = [initial_scores[a]]

    t = 0
    while True:
        for a in attackers.keys():
            if t == 0:
                score[a] = [initial_scores[a]]
            elif a in discs:
                score[a].append(disc_value(discs[a], mean_score(means[a], score, t-1) if a in means else score[a][0]))
            elif a in means:
                score[a].append(mean_score(means[a], score, t-1))
            elif a in votes:
                score[a].append(vote_score(votes[a], score, t-1))
            elif a in pqbs:
                score[a].append(pqb_score(a, pqbs[a], score, t-1, sem, params, gamma))
            else:
                score[a].append(SEMANTICS[sem](a, t-1, attackers, supporters, score, weights_rel, params, gamma))

        converged = t > 2 and to_stop_qbaf(attackers, score, t, epsilon)
        if converged or t >= max_iter:
            break
        t += 1

    if exact:
        return {a: float(score[a][t]) for a in attackers.keys()}, t, converged
    return {a: float(f"{float(score[a][t]):.3f}") for a in attackers.keys()}, t, converged


def run_ext(content, encoding):
    return json.dumps(compute(content, encoding))


def run_gradual(content, sem, params, gamma, epsilon, exact=False):
    scores, iterations, converged = compute_qbaf_with_results(content, sem, params, gamma, epsilon, exact=bool(exact))
    return json.dumps({
        "scores": {k: (None if math.isnan(v) or math.isinf(v) else v) for k, v in scores.items()},
        "iterations": iterations,
        "converged": converged,
    })
