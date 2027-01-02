import { shiftDay } from "@/features/admin/dates";
import type { ReportWords } from "./shape";

// Made-up words for previews and for computers without a key. Pure.
export const testWords = (revealDate: string): ReportWords => ({
  headline: "This is a test report: its figures are real, but its words are made up.",
  summary: ["Claude isn’t called here, so nothing below was found out.", "On the live site, these would be the week’s main points.", "The figures are from the test project."],
  actions: [
    {
      title: "Try marking this one",
      what: "Press “Mark done” or “Mark dropped”, and add a note.",
      evidence: "This is where the figures behind a suggestion go.",
      measure: "At least 1 recommendation is marked",
      check_on: shiftDay(revealDate, 14),
      area: "Product",
      effort: "Low",
      confidence: "High",
    },
  ],
  follow_ups: [],
  insights: { retention: ["An insight about retention would be here."], engagement: ["An insight about engagement would be here."], growth: ["An insight about growth would be here."] },
  tables: [{ title: "A made-up table", columns: ["Group", "People"], rows: [["The first", "12"], ["The second", "8"]] }],
});
