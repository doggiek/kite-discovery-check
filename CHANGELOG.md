# Changelog

## 0.4.0 · 2026-12-09

- Add an installable merchant CI example with offline quality gates, explicitly approved baselines and evidence handoff.
- Bound each gate stage and reject inconsistent exit codes and reports. Exercise the installed consumer in CI and archive only verdict summaries and manifests.

## 0.3.0 · 2026-12-03

- Add offline discovery diagnostics with shared evidence findings, affected query roles, and same-recording echo observations.

## 0.2.0 · 2026-11-27

- Added offline discovery metrics, per-operation policy checks and aggregate baseline differences. Included two minimized multi-query observations.

- Report dropped query tokens in evidence errors.

## 0.1.0 · 2026-11-26 maintenance

- Verify repeated search words against the ksearch query echo and reject equivalent primary and control queries. Recordings retain the original command arguments.

## 0.1.0 · initial public source release

- Added JSON configuration, bounded public ksearch capture and immutable recordings.
- Added offline per-query acceptance, exact row/detail checks and baseline comparison with text and JSON reports.
- Included minimized Agent402 and Oblique observations, synthetic fault tests and offline installed-package verification.
