# Record the AI Assistant demo

Insert **AI Assistant live demo** after **Then send it out: Calendar and Registrar** in the team deck. Show the slide, then switch to ScheduleSync. Record the three examples below in order. Keep the prompts in the frame and pause on each result before moving on.

## Start the rehearsal

From the updated branch, start Docker Desktop and run these commands once for setup and then whenever you record.

```bash
npm run setup
COMP523_APPEARANCE=light COMP523_DEMO_ASSISTANT=true npm run demo
```

Open [the local demo](http://localhost:3000/demo). The opt-in rehearsal snapshot creates example room availability when the server starts. Restart the demo if the snapshot has expired. A model key is optional for these three queries. Reload the demo role picker to switch roles.

## 1. Find the next opening in a known room

Choose **Continue as demo faculty**. Click **Assistant**. Paste this into **Your request**, then click **Send**.

> When is SN011 next free for 30 minutes?

Show the top **Candidate openings** row. On the rehearsal date, SN011 was first available in the snapshot from **10:00–10:30 a.m. Eastern on December 7**. The date moves when the demo is restarted on another day. Point to the live recheck note.

Voiceover: “I can ask for the next half-hour opening in a room I already know. The Assistant works from the schedule snapshot and tells me to recheck in 25Live before booking.”

## 2. Find rooms by month and capacity

Click **New conversation** to clear the previous scenario. Paste this into **Your request**, then click **Send**.

> Find a room for 35 people in November 2027.

Show the date, time, and seat count on **Rooms for 35+**. In the rehearsal, the first candidate was **SN284**, with **40 seats**, on **November 1 at 9:00–9:30 a.m. Eastern**. The query uses a 30-minute slot during 9 a.m.–5 p.m. Eastern when no duration or hours are supplied.

Voiceover: “If I don’t know the room number, I can give the Assistant the month and headcount. It lists candidate times in rooms that fit.”

## 3. Draft a room for a course

Go back to the [demo role picker](http://localhost:3000/demo). Choose **Continue as demo administrator**, then open **Assistant**. Paste this into **Your request** and click **Send**.

> Find the best classroom for COMP 541 with Montek Singh in Spring 2027. It has 20 students and meets Mondays, Wednesdays, and Fridays from 1:25 PM to 2:15 PM, 2027-01-11 to 2027-01-15. Use pending published history.

On **Proposed rooms**, click **Why this room?**. The fresh rehearsal recommends **FB008**, with **21 seats for 20 students** and **no recorded overlap on the three meeting dates**. The dates and enrollment are inputs for the proposed section. Prior-room history contributes only when there are matching records that the selected policy can use. In this rehearsal the assignment is explained by capacity and the loaded schedule.

Voiceover: “For a proposed course, staff can enter the dates, meeting pattern, and seat count. The Assistant returns a room draft and explains the recommendation. Scheduling staff review and verify before reserving.”
