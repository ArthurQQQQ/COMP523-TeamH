# Yearly CSV import

Open **More → Administration → Yearly CSV import** using an approved administrator or scheduler account. Select the **calendar year**, choose the school's ITS/25Live **Reservations by Date** CSV or a normalized department course table, and select **Preview CSV**. The headers select the format automatically. Review the actual source kind, date range, included courses/events/rooms and omitted rows. Then select **Import reviewed CSV**. A different file or year requires a new preview.

This is a CSV upload into this application's database. It does not need a 25Live API account and does not call Google Calendar or Google Sheets. The database retains the imported course/room occurrences, so staff and the Agent can query stored courses, review conflicts and prepare room drafts without attaching the CSV to each question. Normal Agent conversations still require an available model configuration.

## Annual updates and provenance

The year is a calendar-year label: January through December, not an August-to-May academic year. All dated rows must belong to the selected year. A snapshot covering only some dates is allowed; the displayed bounds describe observed rows and do not certify complete yearly coverage or current availability.

Re-upload a revised file for the same year when needed. Source course/section identities and exact meeting dates are reconciled with the stored data. Prior years are retained; records absent from the new file are not automatically deleted. Local meeting changes, linked instructors, preferences, assignment history, room metadata overrides and evaluations are preserved. Records removed by the school need explicit scheduler review rather than disappearing because a partial CSV omitted them.

The latest 20 successful imports show year, original file name, import time, signed-in actor, content digest and summary. The audit is saved in the same database transaction as the imported data. Raw CSV contents are not written to the audit log or browser storage. Retain original approved files in department-controlled storage if long-term source-file retention is required.

## Supported file format

Use UTF-8 CSV, at most **10,000,000 bytes** and **50,000 nonblank data rows**. Download the clearly fictional example from the upload panel to see the format. Required headers are:

```text
Event Name,Day,Setup,Event Start,Event End,Takedown,Location,Exp. Head Count,Reg. Head Count,Event Title,Event Type,Organization
```

`Formal Name` is optional; the existing export's additional columns can remain in the file. Quoted commas, doubled quotes and multiline quoted text are supported. Malformed quoting, duplicate headers, mismatched row widths, invalid dates/times and invalid head counts are rejected before import.

- `Day`: a real date in `M/D/YYYY` format.
- Times: `h:mm AM` or `h:mm PM`, with hour 1–12 and minute 00–59. Setup/takedown may be empty; when present they must contain the event interval. Non-course bookings retain the full setup/takedown hold. Course rows with extra setup/takedown buffers are rejected until those holds are supplied as separate booking rows, so known blocked minutes are not silently lost.
- Head counts: blank or a nonnegative integer. Expected head count falls back to registered count as in the existing ITS reader.
- Course `Event Name`: for example `COMP 211 001 01234 2269`; the five-digit-like Class Number remains a digit string, preserving leading zeros. Special topics retain their event title and term/section identity.
- `Location`: existing room codes such as `SN-FB009` or `SN-SN011`. Only configured CS rooms are scheduled. Missing locations and rooms outside the managed inventory are counted as omitted; the preview explains the scope.

Spring and fall source codes normalize to `YYYYSP` and `YYYYFA`. Summer I and II retain their distinct original term codes rather than sharing a potentially colliding `YYYY SU` identity. The current term-planning input accepts its existing SP/SU/FA syntax; separate raw summer-session course terms require further planning support. Their imported occurrences can still appear in the calendar. UNC's [Graduate School payment guide](https://gradschool.unc.edu/pdf/GradStarStudentPaymentsPoliciesGuideandFAQs.pdf) documents the source term-code suffixes.

CSV occupancy does not establish a teacher's UNC start date, confirmed teaching history, room preference or room-performance rating. Those facts continue to use the sourced, confirmed records in the [account and teaching-history workflow](UNC_ACCOUNTS_AND_TEACHING_HISTORY.md).

## Department course table format

The original ITS export remains supported without reformatting. When an authorized department maintains its own course spreadsheet, export an approved copy as UTF-8 CSV using this optional format (also available as **Department table template** in the upload panel):

```text
Term,Class Number,Course Code,Section,Title,Date,Start,End,Room,Enrollment,Instructor
2026FA,00123,COMP 790,901,Fictional robotics topic,2026-11-02,09:00,09:50,FB009,20,Fictional Teacher
```

`Instructor` is optional. Other columns are required. Header case and spaces/underscores/hyphens are normalized, so `classNumber` and `Class Number` select the same field; duplicate normalized names are rejected. Each row is one explicit course occurrence. Use `YYYY-MM-DD` dates and 24-hour `HH:MM` times (`24:00` is accepted only for End). Term must be `YYYYSP`, `YYYYSU` or `YYYYFA` in the selected calendar year. Term labels do not establish the official teaching calendar. Format Class Number and Section cells as text before exporting to retain leading zeros.

Repeated identical occurrences are folded into one occupied date and all original CSV row numbers are retained. One term/Class Number cannot refer to conflicting course codes, sections, topics or instructors. Different terms and special-topic sections remain distinct. A known combined-section alias that would conflict with an existing primary course identity requires scheduler review; a department table does not silently infer cross-listing. ITS combined-section exports retain their existing explicit mapping. Missing or unmanaged rooms are counted as omitted, including in date/year validation; the upload is rejected if nothing belongs to the managed room inventory. Non-course bookings and setup/takedown buffers continue to use the ITS export format.

Imported department occurrences are labeled **Department table snapshot**, with filename, SHA-256 digest, original row numbers and upload time in Calendar and Agent source details. They record a separate department import time rather than a 25Live sync. Raw CSV contents are not added to Agent evidence. A local course edit is retained on re-upload. Every source remains a dated snapshot: absence from a yearly table does not certify that a room is currently free.

ONYEN can protect access to the application and its staff upload endpoint once UNC registers the application. This does not grant access to a source Google Sheet, SharePoint workbook or other school service. The existing `GOOGLE_SHEET_ID` integration is an **outbound Events tab writer**; do not point it at the department's source table. Authorized CSV export/upload works independently of a continuous spreadsheet connector or 25Live API.
