# ScheduleSync interface simplification

The interface was redesigned in [Google Stitch](https://stitch.google.com/projects/15716017597096249808), then adapted to the existing working React application. The actual desktop home, answer and mobile designs were generated, refined and exported. Only fictional design examples were supplied to Stitch. The export remains in the private local delivery record; its sample records and unsupported actions are not application data.

The three visible starting actions are **Find a room**, **Explain a conflict**, and **Plan rooms**. The same input accepts course searches in Chinese or English. Assistant is now the home; Calendar and Plan stay directly accessible. More opens Courses & data, including the existing annual CSV input, instructor preferences, historical evidence status/search, room evaluations and email permissions. Existing explicit deep links and browser-history navigation remain supported.

The main page has one title, one sentence and one composer. Repeated Agent/Assistant/intro headings, prompt descriptions, persistent sidebar and footer copy were removed. Supporting source information, warnings, activity and explanations are reached through Details. A room answer still visibly qualifies snapshot coverage and the need for a live recheck; private blocks stay neutral. Assignment proposals retain unresolved courses and their visible draft/not-booked notice. Existing exports remain available in Details.

The previous SF/system font and accessible semantic light/dark colors are retained. The implementation follows Stitch's compact navigation and content hierarchy while retaining the existing real handlers, authorization and data boundaries. The development-only Next indicator is disabled so it cannot cover mobile navigation in the local demo. It adds no backend, credentials, dependencies or migrations. The prior real 25Live snapshot and institutional API authorization not yet granted are unchanged.

## Verification

| Check | Observed result |
| --- | --- |
| Initial home/default tests | Expected browser and unit failures before the change |
| Tablet/empty-reset tests | Expected failures before fixing duplicate navigation at 900px and removing the unused empty-state reset button |
| Ordinary unit suite | 958 passed, 6 database-gated skipped |
| Complete ordinary Chromium/Firefox suite | 118 passed, 2 explicitly opt-in provider cases skipped |
| Final simplification checks | 14 passed across Chromium/Firefox, including 375px mobile, 900px tablet, painted source-panel stacking, menu dismissal and usable tools-mode starters |
| Light/dark contrast | Existing body/action 4.5 and heading 7 thresholds retained and passed |
| ESLint, generated types, TypeScript | Exit 0 |
| Webpack production build | Exit 0 on the final implementation, after all review fixes |

Independent final review identified source-panel stacking and stale More overlays. Both were reproduced by failing real-page browser tests and corrected in one fix pass. Tools-mode conflict and planning starters now open their existing usable workflows instead of filling an unsendable chat message. The final complete ordinary browser suite passed after these fixes.

Browser checks used a new disposable database with fictional scheduling seed data and the existing 336-record published-history bundle. Imported history remained pending. No provider quota was consumed by ordinary browser tests, and no school calendar or reservation was written. Native Chrome also verified the live model configuration, desktop/mobile home and mobile source panel. The source panel originally extended below the 812px viewport; after adjustment its bottom was at 670px. Temporary viewport changes were reset.

![Simplified desktop home](ui-screenshots/2026-11-28/home-desktop.png)

[Mobile view](ui-screenshots/2026-11-28/home-mobile.png)

## Expanded core verification

The subsequent [core verification register](CORE_VALIDATION_2026-11-28.md) extends this UI-only record with persisted booking/conflict workflows, all four policies, identity alignment, room metadata/evaluation forms, actual fictional-source availability and a separate actual free-provider run. Imported archive status/search is implemented; archive confirm/reject controls remain an open administrative feature.
