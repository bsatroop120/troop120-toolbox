# Merit badge study aids

Use original study cues only. Keep private TXT and raw references outside the repository. Rebuild locally with node scripts/build_mb_study.cjs PRIVATE_FOLDER. Match edition, badge, date, row ID and printed number before display. Changes require platform review. Official Scouting America requirements govern.

Edition structure and supplementary cues adapted from [Open Scout API](https://github.com/sethmay/open-scout-api) under [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/). The adapted data retains this license.

## Official refresh

Use Check for Updates and select Run workflow. Review the generated source PR. The timestamp and pending count reflect the last merged scan. Only a repository administrator should accept reviewed proposals. On the review branch, verify the title, date, numbering and each cue against the official page. To stage a distinct edition run node scripts/stage_mb_edition.cjs badge-id YYYY-MM-DD "Reviewed title". Inspect the four data diffs before committing. Resolve renames, retirements and same-year conflicts manually. Never treat an absent listing as a cutoff. Merge only after Release Readiness passes. The guarded main workflow publishes the approved assets.
