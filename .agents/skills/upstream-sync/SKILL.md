---
name: upstream-sync
description: Check the official Rakazo repository for updates, summarize them, forecast how they merge into this fork, and merge after the user approves. Use when asked to check, analyze, or merge official or upstream updates.
---

# Upstream sync

1. Launch the `upstream-sync` agent with mode `analyze`. Wait for its report.
2. Show the user the report as returned: summary, operator actions, merge forecast, recommendation.
3. If it says up to date, stop. Otherwise ask the user (AskUserQuestion) whether to merge the exact
   upstream SHA from the report: options "Merge", "Don't merge". Never treat silence or earlier
   approval as approval.
4. On "Merge", launch the `upstream-sync` agent with mode `merge <sha>` and the branch to push to
   (in cloud sessions, the session's designated development branch; never `main`). Add "open a
   pull request" only if the user asked for one.
5. Relay the merge report: conflicts and resolutions, test results, and the operator actions
   (migrations, env vars, backups) still needed before deploying.
