// The survey's questions in order, and answers to it, shared by the tests in
// this folder and the admin centre's.
import type { FeedbackAnswers } from "@/features/feedback/rules";

export const ENJOYMENT = "How much are you enjoying Radia?";
export const EASE = "How easy is Radia to use?";
export const RECOMMEND = "How likely are you to invite a friend?";
export const IMPROVEMENT = "What one thing would you add or change?";
export const PROBLEM = "Has anything been broken or annoying?";
export const QUESTIONS = [ENJOYMENT, EASE, RECOMMEND, IMPROVEMENT, PROBLEM];

export const BLANK: FeedbackAnswers = { enjoyment: null, ease: null, recommend: null, improvement: "", problem: "" };
export const FULL: FeedbackAnswers = {
  enjoyment: 4,
  ease: 5,
  recommend: 9,
  improvement: "A dark mode for my cat",
  problem: "The search was slow on Sunday",
};
