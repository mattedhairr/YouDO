# Screenshots

All of them use made-up people and data.

| Folder | What | Used by |
|---|---|---|
| `store/` | The store set: a banner (`00-banner.jpg`, 1600 × 900) and eight captioned pictures (1080 × 1920) that follow one day of study: morning to evening over the fields (01–04), night, result day and any day over the Himalaya (05–08). | README (all), Orion Store (01–08, addresses pinned to a commit) |
| `app/` | Plain screens of the app in a phone frame (720 px wide), the material the store set is made from. | Reference, and any store that wants plain screenshots |
| `v7-classic/` | The Classic Look from v7. | README (Classic Look link) |

Each store picture says one benefit in a large headline and shows it on real screens. Their backgrounds are painted with the app's own sky (`src/lib/skySim.ts`) over the scene landscapes, one continuous landscape per row of four, so the README puts them side by side with no space between them and they read as one scene.

**The banner's 131** is the number of days from YouDO's first commit (4 August 2026) to v9.9.0 (13 December 2026). It stays fixed. The app screens in 01 and 08 are set to the same 131 days. The widgets in 03 are drawn to match the real ones (dark, during a session), because a real home screen shows real people.

To retake plain screens, frame a capture with `node scripts/frame-screenshots.mjs docs/screenshots/app <name>=<capture>`. The capture and layout pages that build the store set are local only (`docs/mocks/`, never committed).
