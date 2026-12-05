# Room evaluations and historical handoff

Open **Courses → Room evaluations and history** with an authorized scheduling account. Linked faculty accounts use **My room feedback** and can see only their linked instructor's observations. Choose a room and record a dated observation, its source, an overall score from 1–5, and any observed equipment, acoustics, layout or accessibility scores. Optional dimensions remain **Unrecorded**, rather than becoming zero or an assumed rating.

Scores are observations for review. They do not override capacity, required equipment, exact meeting dates or recorded room occupancy. A past booking is not automatically converted into a positive room evaluation.

## Confirmation and corrections

Observations start unconfirmed. An authorized scheduler must check the source before selecting **Confirmed observation**. The server records the signed-in actor and save time; the request cannot supply a different actor.

Faculty submissions always use the profile linked to their signed-in email and remain unconfirmed. Faculty cannot submit for another instructor or correct another actor's or an already-confirmed observation. These checks run on the server, including inside the correction transaction, rather than relying on hidden form controls.

Use **Observation to record → Correct …** to fix a record. A correction creates a new row linked to the prior version. The original row is retained. Another correction to an already-corrected version is rejected; reload and select the latest version. Concurrent corrections cannot silently replace each other.

The summary uses only current, confirmed observations. Superseded versions are not counted twice, unconfirmed observations are excluded, and an unknown dimension is excluded from that dimension's mean. If a current correction has not been confirmed, that observation contributes no score until its source is checked. The summary displays confirmed/unconfirmed counts and the latest confirmed observation date, not a claim that a room is universally good or currently available.

## Handoff

Select a room, then choose **Export room history CSV** or **Export room history JSON**. Both authenticated downloads preserve original and corrected records, observation dates, term, linked instructor, scores, source, confirmation state, actor, save time and correction links. Faculty downloads are filtered on the server to their linked instructor and labeled with `scope: own`; authorized schedulers can export workspace history. JSON additionally includes the current summary, room/instructor reference lists and the export time. CSV escapes cells that spreadsheet software could interpret as formulas.

The page shows the latest 100 observations for the chosen room; downloads include the complete history. An oversized export is rejected with an instruction to choose a room, rather than silently returning an incomplete handoff. Keep these administrative exports in the department's approved storage; do not publish faculty-linked comments and actor emails on the public project website.

API:

```text
GET  /api/planning/room-evaluations
GET  /api/planning/room-evaluations?roomId=<id>&format=csv
GET  /api/planning/room-evaluations?roomId=<id>&format=json
POST /api/planning/room-evaluations
```

All operations require the server's scheduling authorization. New observations and corrections use the same POST endpoint. There is no destructive delete endpoint and no automatic change to a room's confirmed equipment inventory.

Teaching-assignment history is a separate factual dataset. The Courses view exports it in CSV or JSON, retaining its course/topic identity and verification provenance. See [the account and teaching-history guide](UNC_ACCOUNTS_AND_TEACHING_HISTORY.md). Room observation scores currently support review and historical handoff; they are not an automatic room-allocation scoring term.
