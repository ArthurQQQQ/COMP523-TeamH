import { describe, expect, it } from "vitest";
import bundle from "../../fixtures/history/unc-cs-2026-11-26.json";
import { parseHistoricalEvidenceBundle, type HistoricalEvidenceRecord } from "@/lib/historical-evidence";
import { historicalTargetIsGrounded, hasPendingHistoryConsent, historicalSourceIsGrounded } from "./historical-agent-tools";

const target = { recordId: "history-1", targetTerm: "2027SP", courseCode: "COMP 541", enrollment: 24, days: ["MON", "WED"] as ("MON" | "WED" | "FRI")[], startMinute: 540, endMinute: 590, startDate: "2027-01-11", endDate: "2027-04-30", usePendingHistory: false };
const english = "Preview COMP 541 in 2027SP, 24 students, MON/WED 09:00–09:50, 2027-01-11 to 2027-04-30.";
const row = (patch: Partial<HistoricalEvidenceRecord> = {}): HistoricalEvidenceRecord => ({ id: "history-1", term: "2026SP", courseCode: "COMP 541", courseAliases: ["COMP 541"], section: "001", classNumber: "123", title: "Digital Logic", instructorName: "Recorded Teacher", roomRaw: "FB007", roomName: "FB007", scheduleRaw: "MWF 9:00", notes: null, evidenceKind: "published_course_schedule", reviewStatus: "PENDING", sourceName: "UNC published schedule", sourceUrl: "https://cs.unc.edu/", sourceHash: "abc", sourceRow: 1, retrievedAt: "2026-11-26T00:00:00Z", ...patch });
const scope = (records: HistoricalEvidenceRecord[], complete = true, exposedIds = records.map((record) => record.id)) => ({ records, complete, exposedIds });

describe("exact historical target grounding", () => {
  it.each([english, "预览COMP541，2027年春季，24人，周一/周三09:00至09:50，2027-01-11至2027-04-30。"])("preserves an explicit full schedule in either language (%s)", (message) => {
    expect(historicalTargetIsGrounded(target, [message])).toBe(true);
  });
  it("requires the full stated weekday set", () => {
    const message = english.replace("MON/WED", "MWF");
    expect(historicalTargetIsGrounded({ ...target, days: ["MON"] }, [message])).toBe(false);
    expect(historicalTargetIsGrounded({ ...target, days: ["MON", "WED", "FRI"] }, [message])).toBe(true);
  });
  it("binds both date endpoints rather than collapsing a range to one day", () => {
    expect(historicalTargetIsGrounded({ ...target, endDate: target.startDate }, [english])).toBe(false);
    expect(historicalTargetIsGrounded({ ...target, startDate: target.endDate }, [english])).toBe(false);
  });
  it("honors PM instead of treating it as an AM schedule", () => {
    const message = english.replace("09:00–09:50", "9:00 pm to 9:50 pm");
    expect(historicalTargetIsGrounded(target, [message])).toBe(false);
    expect(historicalTargetIsGrounded({ ...target, startMinute: 1260, endMinute: 1310 }, [message])).toBe(true);
  });
  it("lets the latest weekday and enrollment corrections supersede old values", () => {
    const turns = [english, "Actually use MWF with 30 students."];
    expect(historicalTargetIsGrounded(target, turns)).toBe(false);
    expect(historicalTargetIsGrounded({ ...target, enrollment: 30, days: ["MON", "WED", "FRI"] }, turns)).toBe(true);
  });
  it("rejects ambiguous alternative time pairs and incomplete endpoint corrections", () => {
    expect(historicalTargetIsGrounded(target, [english.replace("09:00–09:50", "09:00–09:50 or 10:00–10:50")])).toBe(false);
    expect(historicalTargetIsGrounded(target, [english, "Actually change the end date to 2027-05-01."])).toBe(false);
  });
  it("binds a complete new schedule from the latest user turn", () => {
    expect(historicalTargetIsGrounded(target, [english, "Actually use 2027FA, 30 students, TUE/THU 14:00–15:15, 2027-08-23 to 2027-12-10."])).toBe(false);
  });
});

describe("affirmative current pending consent", () => {
  it.each(["Use pending published history.", "Please include pending published evidence.", "Yes, use pending published history.", "请使用待审核历史资料。", "同意使用待审核的历史证据。"])("accepts a positive instruction: %s", (message) => expect(hasPendingHistoryConsent([message])).toBe(true));
  it("accepts explicit Chinese permission to reference pending history in a complete preview request", () => {
    const message = "请为 Montek Singh 的 COMP541 预览2027SP教室：20人，周一周三周五，13:25–14:15，2027-01-11至2027-01-15。可以参考待审核的已发布历史记录，保留来源和待审核状态，只生成草案并解释理由。";
    expect(hasPendingHistoryConsent([message])).toBe(true);
  });
  it.each(["可以参考待审核的已发布历史记录吗？", "不可以参考待审核的已发布历史记录。", "如果有必要，可以参考待审核的已发布历史记录。"])("withholds Chinese reference permission for a question, refusal or condition: %s", (message) => {
    expect(hasPendingHistoryConsent(["Use pending published history.", message])).toBe(false);
  });
  it.each(["Can I use pending published history?", "Can I use pending published history", "Should we include pending published evidence?", "是否使用待审核历史资料？", "可以使用待审核历史资料吗？", "If necessary, use pending published history."])("does not treat questions or conditions as consent: %s", (message) => expect(hasPendingHistoryConsent([message])).toBe(false));
  it.each(["Actually, verified only.", "Only confirmed records please.", "Do not use pending published history.", "改成只使用已核实资料。", "不用待审核历史资料。"])("honors a latest revocation: %s", (message) => expect(hasPendingHistoryConsent(["Use pending published history.", message])).toBe(false));
  it("retains affirmative consent across an unrelated follow-up", () => expect(hasPendingHistoryConsent(["Use pending published history.", "Preview COMP 541 in 2027SP."])).toBe(true));
});

describe("user-grounded historical source selection", () => {
  it("does not select an arbitrary special topic or teacher from broad results", () => {
    const records = [row({ courseCode: "COMP 590", courseAliases: ["COMP 590"], title: "Robotics", instructorName: "Alice Teacher" }), row({ id: "history-2", courseCode: "COMP 590", courseAliases: ["COMP 590"], title: "Graphics", instructorName: "Bob Teacher" })];
    const selected = { ...target, courseCode: "COMP 590" };
    expect(historicalSourceIsGrounded(selected, scope(records), [english.replace("COMP 541", "COMP 590")])).toBe(false);
    expect(historicalSourceIsGrounded(selected, scope(records), [english.replace("COMP 541", "COMP 590 Robotics with Alice Teacher")])).toBe(true);
  });
  it("requires a teacher/section choice when same-code sources differ", () => {
    const records = [row(), row({ id: "history-2", section: "002", instructorName: "Other Teacher" })];
    expect(historicalSourceIsGrounded(target, scope(records), [english])).toBe(false);
    expect(historicalSourceIsGrounded(target, scope(records), [english, "Choose Recorded Teacher, section 001."])).toBe(true);
  });
  it("requires an explicitly selected code on a combined alias listing", () => {
    const record = row({ courseCode: null, courseAliases: ["COMP 590", "COMP 790"], title: "Robotics" });
    expect(historicalSourceIsGrounded({ ...target, courseCode: "COMP 790" }, scope([record]), [english.replace("COMP 541", "COMP 590 Robotics")])).toBe(false);
    expect(historicalSourceIsGrounded({ ...target, courseCode: "COMP 790" }, scope([record]), [english.replace("COMP 541", "COMP 790 Robotics")])).toBe(true);
  });
  it("rejects omitted compact rows and incomplete single-row searches without explicit selection", () => {
    expect(historicalSourceIsGrounded(target, scope([row()], true, []), [english])).toBe(false);
    expect(historicalSourceIsGrounded(target, scope([row()], false), [english])).toBe(false);
    expect(historicalSourceIsGrounded(target, scope([row()], false), [english, "Select historical source: history-1."])).toBe(true);
  });
  it("honors the latest source identity correction", () => {
    const records = [row(), row({ id: "history-2", courseCode: "COMP 211", courseAliases: ["COMP 211"] })];
    expect(historicalSourceIsGrounded(target, scope(records), [english, "Actually choose COMP 211."])).toBe(false);
  });
  it("lets a later teacher correction override an earlier exact source selection", () => {
    const records = [row(), row({ id: "history-2", instructorName: "Other Teacher" })];
    expect(historicalSourceIsGrounded(target, scope(records), [english, "Select historical source: history-1; course code: COMP 541.", "Actually choose Other Teacher."])).toBe(false);
    expect(historicalSourceIsGrounded({ ...target, recordId: "history-2" }, scope(records), [english, "Choose Recorded Teacher.", "Select historical source: history-2; course code: COMP 541."])).toBe(true);
  });
  it("preserves actual equivalent Montek COMP 541 observations across terms", () => {
    const records = parseHistoricalEvidenceBundle(bundle).filter((record) => record.courseCode === "COMP 541" && record.evidenceKind === "published_course_schedule");
    expect(records).toHaveLength(3);
    expect(historicalSourceIsGrounded({ ...target, recordId: records[0].id }, scope(records), [english])).toBe(true);
  });
});
