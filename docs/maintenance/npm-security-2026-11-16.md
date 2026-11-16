# Targeted npm security update — 2026-11-16

## Scope and result

Updated pinned security dependencies and their related transitive packages without `npm audit fix --force`. No Python dependency/provider changes.

| Audit scope | Before | After | High / critical after |
| --- | ---: | ---: | ---: |
| Full workspace tree, including Desktop | 51 | 33 | 0 / 0 |
| Root only (`--workspaces=false`) | 10 | 9 | 0 / 0 |
| Web workspace | 10 | 5 | 0 / 0 |
| TUI workspace | 5 | 0 | 0 / 0 |

Scopes overlap and must not be added. Findings are package entries, not independent exploits. Audits reflect the registry at execution time, not a guarantee against future advisories.

Updates include DOMPurify 3.4.18, concurrently 10.0.7, Vite 8.3.8, Vitest 4.1.12, undici 6.29.1/7.30.1, zod 4.6.7 and compatible transitive patches for axios, follow-redirects, fast-uri, joi and xmldom. The explicit overrides remain pinned.

### Reviewed major-version changes

- **simple-git 4.0.2:** migrate default imports to the named `simpleGit` export. Version 4 moves its permitted-custom-binary notice to its debug logger, so remove the obsolete process-global console.warn filter. Retain the existing narrowly scoped host-resolved custom-binary trust decision. Regression tests still require an untrusted restricted binary to be rejected, Windows tuple/path handling to work, and unrelated warnings to remain visible.
- **Electron 42.11.16:** the audit's suggested 40.10.6 was insufficient for all affected ranges. Update the corresponding allowed-install-script key. Desktop typecheck/build and downloaded Electron runtime invocation passed. This changes source/build dependencies; it does not update separately installed Desktop applications on other machines.

## Verification

- Web production build and Desktop production build: passed.
- TUI bundle and required Ink prerequisite build: passed.
- Web suite: 61 files, 429 tests passed.
- TUI suite: 179 files, 1,631 tests passed after building Ink. The initial missing-Ink failures were a preparation error, not a dependency regression.
- Desktop Git/Windows no-console focused tests: 21 passed. The initial import and console-warning incompatibilities reproduced before the v4 migration.
- Desktop markdown/rendering subset: 23 files, 230 tests passed.
- Desktop typecheck: passed.
- Electron 42.11.16 invoked successfully in run-as-Node mode; native dependency rebuild and staging completed.
- Prepared-Python updater/signing subset: 3 passed after using the prepared interpreter. Initial failures were missing test-environment Python configuration.
- `git diff --check`: passed.

The broad Desktop electron-project test attempt exceeded its 240-second bound and is **not claimed green**. Its focused recheck left two Wayland-launch expectation failures on a proprietary-NVIDIA host: current unchanged `entry.ts` probes the actual driver and selects X11, whereas the tests assume Wayland. A baseline attempt on the existing checkout could not start because that checkout lacked `@rolldown/plugin-babel`; do not call this a measured baseline pass or a proven dependency-induced regression. No tests were disabled or expectation-only changes made for that unrelated case. Full Desktop end-to-end/multi-platform QA was not performed.

## Remaining findings

The full tree retains 24 moderate and 9 low package entries. They include lint/type tooling chains, packaging/native optional chains, and math/markdown dependencies. Some audit suggestions are major downgrades or have no fix candidate; they require separate compatibility review rather than automatic churn. No assertion that all advisories are cleared.
