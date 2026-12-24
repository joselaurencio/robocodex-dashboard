# robocodex-dashboard

## About

RoboCodex social stats dashboard. static page plus a nightly GitHub Action running `scripts/fetch.py`.

## Rules

- `data/history.json` and `data/latest.json` are written by the action, don't hand-edit.
- never commit an unrestricted API key; `ytKey` must be referrer-restricted.
- the action commits to the repo, so pull before pushing.
- before saying a change is done, run the `verify` skill and say what you could not test.
