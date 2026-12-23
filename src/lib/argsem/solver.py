# Semantics computation logic of argumentation-designer (backend/solveBAF.py), run in the browser by Pyodide.
# Only the computation is taken: the ASP program of the BAF (extended attacks + encoding + labels) solved with clingo,
# and the gradual semantics of QBAF. Left out: Flask API, temporary files, constraint filters.
#
# Changes to the original, and why:
# - compute(): the program is passed to clingo as a string instead of a temporary file. In the browser there is no
#   server folder to write to (the original writes to /var/www/compute/apxtemp/), and the program is the same text.
# - aggregation(): the guard compares alpha_p. The original compares the function alpha_plus with 0, which is never
#   true: every argument without attackers and supporters (every leaf of the graph) then divides 0 by 0 with params
#   max / deltamax / deltasum. It is a typo: alpha_p is the value computed two lines above, beside alpha_m. With the
#   original, DReLU · max fails with ZeroDivisionError on every graph of the papers (100 out of 100), and since the
#   comparison asks for all its semantics in one request, the comparison would give no value at all.
# - ddr(): the same function computed with logaddexp: log((1 + e^a) / (1 + e^b)) = logaddexp(0, a) - logaddexp(0, b).
#   The original computes exp(100 * (z + 1)), which overflows when z > ~6 (an argument with many strong supporters)
#   and gives inf / inf = NaN. Same values wherever the original works.
# - to_stop_qbaf(): stops when no score moves by more than epsilon in either direction. The original looks only at
#   increases, so it stops at the 3rd iteration while scores are still decreasing: a value reaches the end of a chain
#   one step per iteration, so Acceptance, at the end of chains longer than 3, kept wrong values. Epsilon is a
#   convergence threshold, which needs the change in both directions.
# - compute_qbaf_with_results(): at most MAX_ITER iterations, and it also returns the number of iterations and
#   whether the scores converged. With the stopping rule above a semantics may never converge on a cyclic graph (it
#   can oscillate): the original would loop for ever and freeze the page. The interface says which papers did not
#   converge and shows the values of the last iteration.
# - compute_qbaf_with_results(): the facts mean(F, S, w) of the viewer, a node whose strength is the weighted mean of
#   other nodes (the final criteria as the mean of the reviewers' meta-nodes; the criteria mix of the Test view),
#   the facts vote(F, S, thr, tie, w, rule), a node that is a vote of other nodes, and disc(F, up, c1, ..., ck), a
#   node whose mean is discretized into classes, and pqb(F, S, c), a node that is the decision QBAF of PeerArg over
#   other nodes (custom graph).
#   They are features of the viewer that the original does not have; without such facts nothing changes.
# - eul() / mlp(): the initial weight is kept within [EUL_MLP_EPS, 1 - EUL_MLP_EPS], see SWITCH_BACK below.
#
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

# Euler and MLP-based: an initial weight of exactly 0 or 1 is a fixed point of their formulas (Euler gives 1 - 1 = 0
# or 1 - 0 = 1 whatever the attacks and supports; MLP-based returns it as it is), so a node starting at 0 or 1 never
# moves: with the default weights (criteria 1, Acceptance 0) the two semantics give the criteria 1 and Acceptance 0 on
# every paper, and they could not be compared with the others. Here the initial weight is kept within
# [EUL_MLP_EPS, 1 - EUL_MLP_EPS].
# SWITCH_BACK = True goes back to the original formulas of argumentation-designer.
SWITCH_BACK = False
EUL_MLP_EPS = 0.1


def base_weight(tau):
    """Initial weight used by eul() and mlp(): as it is with SWITCH_BACK, else kept away from 0 and 1."""
    return tau if SWITCH_BACK else min(max(tau, EUL_MLP_EPS), 1 - EUL_MLP_EPS)

# ---------- extension-based semantics (BAF), in ASP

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
    """Labelings of the BAF `graph` (arg/1, att/2, support/2) under the semantics `encoding` (the .dl text)."""
    ctl = clingo.Control(logger=quiet_logger)
    ctl.configuration.solve.models = 0
    ctl.add("base", [], graph + "\n" + EXTENDED_ATTACKS + encoding + "\n" + LABELS)
    ctl.ground([("base", [])])

    results = []
    with ctl.solve(yield_=True) as handle:
        for m in handle:
            results.append(str(m))
    return results

# ---------- gradual semantics (QBAF)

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
    """mean(F, S, w).: the strength of F is the mean of the strengths of its sources S, weighted by w (viewer: the final
    criteria of the 3-A view as the mean of the reviewers' meta-nodes). Returns {F: [(S, w), ...]}."""
    means = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('mean('):
            f, src, w = [x.strip() for x in line[len('mean('):-2].split(',')]
            means.setdefault(f, []).append((src, float(w)))
    return means


def parse_votes(input_data):
    """vote(F, S, thr, tie, w, rule).: F is a vote of its sources S (viewer, custom graph), each source a voter with
    weight w. rule 0, weighted majority: a source votes accept when its strength is >= thr, F is 1 when the weight of
    the accept votes is above that of the reject votes; rule 1, sum of the scores: F is 1 when sum(w * (strength - thr))
    is above 0 (with discretized sources the five-level majority of PeerArg); rule 2, unanimity: F is 1 when every
    voter accepts. A tie (equal weights, a sum of 0) gives 1 only when tie is 1. Returns {F: (thr, tie, rule, [(S, w)])}."""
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
    """disc(F, up, c1, ..., ck).: the mean of F (its mean facts) falls in one of k + 1 classes split by the ascending
    cuts c1..ck; F takes the value i / k of its class i (0 the lowest). A mean equal to a cut goes to the class above
    when up is 1, below otherwise. Returns {F: (up, [c1, ...])}."""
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
    """pqb(F, S, c).: F is the decision QBAF of PeerArg (arXiv 2409.16813) over its sources S (viewer, custom graph):
    every source is an argument of base 2|s - c| (at most 1) that attacks F when its strength s is below c and supports
    it otherwise; F keeps its own base. Returns {F: (c, [S, ...])}."""
    pqbs = {}
    for line in input_data.strip().splitlines():
        line = line.strip()
        if line.startswith('pqb('):
            f, src, c = [x.strip() for x in line[len('pqb('):-2].split(',')]
            v = pqbs.setdefault(f, [float(c), []])
            v[1].append(src)
    return {f: tuple(v) for f, v in pqbs.items()}


def pqb_score(a, pqb, score, t, sem, params, gamma):
    """One step of the semantics on the decision QBAF of PeerArg: the arguments of the sources are leaves, so their
    strength is their base and one step gives the final strength of the decision (with the strengths of time t)."""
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

# SEMANTICS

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

# ---------- entry points of the viewer

def run_ext(content, encoding):
    return json.dumps(compute(content, encoding))


def run_gradual(content, sem, params, gamma, epsilon, exact=False):
    scores, iterations, converged = compute_qbaf_with_results(content, sem, params, gamma, epsilon, exact=bool(exact))
    return json.dumps({
        "scores": {k: (None if math.isnan(v) or math.isinf(v) else v) for k, v in scores.items()},
        "iterations": iterations,
        "converged": converged,
    })
