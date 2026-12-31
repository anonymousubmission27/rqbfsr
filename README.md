# Rebuttal Tool

A static site to read the peer-review discussions of ICLR 2025 and 2026 from five perspectives: external viewer,
author, reviewer, meta-reviewer (the area chair, who writes the meta-review) and program chair (who decides). Every perspective opens on a replay of the discussion, turn by turn, next
to its argument graphs: the external viewer reads it from outside, the others in the first person (as one reviewer or all of
them, the authors reply to "you"). Arguments, strengths and relations were annotated automatically by Qwen2.5-32B and can be wrong.

    npm ci
    npm run dev        # local server
    npm run build      # static site in dist/

## Publish on GitHub Pages

This folder is the root of the repository. In Settings → Pages choose "GitHub Actions" as the source: every push to `main`
runs `.github/workflows/deploy.yml`, which builds and publishes the site. All paths are relative, so the repository can
have any name.

## Opening

The first page opens on a short animation (`src/components/Intro.tsx`, `src/lib/descent.ts`): real sentences of one discussion,
their arguments and relations, then the stance of the reviewer. It plays once per tab, a click or a key skips it, and it is off
on small screens and with reduced motion. Pointing at ICLR 2025 or 2026 shows the outline of the host
city behind the page (`src/lib/skyline.ts`).

## Data

`public/data/<year>/` is a sample of the 2,000 papers per edition that we evaluate: 50 drawn at random (25 accepted, 25
rejected), plus those cited in our paper (3 for 2025, 4 for 2026). `index.json` is the list used by the search, `p/<id>.bin` is
one paper (gzipped JSON).

Names of authors and public commenters, email addresses and personal accounts are hidden. OpenReview IDs, which are
already anonymous, and the names of third parties in citations are kept.

## License of the texts and removal requests

Reviews, meta-reviews and comments come from OpenReview, under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The first page
and every paper name the source, the license and the changes made to the texts (`src/components/SourceNote.tsx`): names, email addresses and
personal accounts hidden, passages of the meta-reviews that reveal the decision replaced by [...], arguments marked. Although the license allows this
reuse, anyone can request the immediate removal of a discussion, or of a single thread, by opening an issue in this repository,
without giving a reason. Email addresses are added to that note once the paper is accepted.

## The two graphs

The site shows the graphs of the evaluation, never linked to each other:

- the graph of the reviewers: one thread per reviewer, with the authors' replies and the reviewer's own soundness,
  presentation and contribution. The authors' general comments are in the discussion, not in the graph;
- the graph of the meta-review: its arguments and its own three criteria.

Every argument starts at its annotated strength and every criterion at 0.5; the DReLU semantics (δsum, γ 1, ε 0.01) gives
the final values. The stance of a thread is 0.4 soundness + 0.2 presentation + 0.4 contribution. Acceptance is half the
mean stance of the reviewers and half the stance of the meta-review; from 0.5 up the predicted outcome is Accept. The replay shows all
the reviewers and the meta-review together, the reviewers in parallel and one turn at a time (consecutive messages of the same side
are one turn), and solves the graph again after each turn (one thread can also be replayed alone). Nobody declared these values: they are computed from the annotations.

## Pages of a perspective

Replay, Overview (the paper in one page: scores, stances, criticisms and their status; for the authors
also why the graphs reach their outcome, see `src/lib/why.ts`) and Discussion (the full text).

## Colours

Green is always support and red is always attack. In the replay, the nodes also go from red
(strength 0) to green (strength 1). The rest of the interface is blue.
Accept is always green and Reject always red. In the text, an argument is highlighted in the colour of who writes it (reviewer
blue, authors amber, meta-review violet, as in the figures of the paper, grey if it is not in the graph), in two tints that alternate.
