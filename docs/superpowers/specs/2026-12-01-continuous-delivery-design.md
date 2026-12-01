# Continuous delivery

## Why

Releases were batched once a day (scheduled `release-merge.yml`, which GitHub sometimes started hours late) and every deployment waited for a manual approval. The maintainer wants every merged change to ship within minutes, while staying safe.

## Decision (maintainer, 2026-12-01)

Fully automatic deployments; only major releases keep a manual step.

## Approaches considered

1. **Automatic, major by hand (chosen).** Every merge → release → `next/` → smoke → root → smoke, automatic rollback. Major releases wait for the maintainer to merge their release PR.
2. Automatic without any manual step. Rejected: big breaking changes deserve one look.
3. Automatic to `next/`, approval for the root. Rejected: keeps the daily click that slowed delivery.

## Design

- `release.yml`: after updating the release PR and approving its CI, it starts `release-merge.yml` unless the level is `release:major`.
- `release-merge.yml`: started by `release.yml` (or by hand); an hourly run picks up a release PR an earlier run gave up on, never a major one. Merges as soon as `check` and `deploy-smoke` are green, as before.
- `deploy.yml`: orchestrates `deploy-upload.yml` (the former deploy + smoke jobs, now reusable): `next` channel, then `stable`. On a failed or cancelled root deploy, the same run uploads the previous stable release that has no failed-deploy issue. Every failure opens an issue.
- The environment `production` drops its required reviewer; it stays limited to `main`. The key is still only reachable from workflow code on protected `main`, the uploaded ZIP must carry a build attestation from `release.yml` on `main`, and the deploy job runs no npm.
- `v2` deploys the same way, straight to `v2/` (no staging, no rollback; it is a preview).

## Safety net

Separate review agent per PR, required CI (`check`, `deploy-smoke`), CodeQL, signed builds, staged smoke test on `next/`, automatic rollback and an issue on every failure.

## Cost

Per release: one build plus two uploads and two smoke tests (Playwright image), a few minutes of Actions time. Releases now follow merges, so busy days cost more than one daily release.
