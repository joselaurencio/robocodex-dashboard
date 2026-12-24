---
name: verify
description: Check a change in this repo actually works before calling it done
---

Try to break the change, don't just confirm it.

## Steps

1. `python3 -m py_compile scripts/fetch.py`
2. `python3 -m http.server 8000`, open the page, check the console and the empty-`ytKey` fallback.
3. check `data/*.json` still parses.

## Report

- what you ran and what it printed
- what you could not test: live API numbers, quota use and the scheduled action
