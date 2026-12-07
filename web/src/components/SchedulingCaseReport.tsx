import type { ConflictCaseReport } from "@/lib/conflict-cases";

export default function SchedulingCaseReport({ report }: { report: ConflictCaseReport }) {
  return <dl className="scheduling-case-report">
    <div><dt>Request</dt><dd>{report.subject}</dd></div>
    <div><dt>What we found</dt><dd>{report.issue}</dd></div>
    <div><dt>Next step</dt><dd>{report.requestedAction}</dd></div>
    {report.note && <div><dt>Faculty note</dt><dd>{report.note}</dd></div>}
  </dl>;
}
