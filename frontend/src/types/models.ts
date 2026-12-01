import type { components } from "./api";
export type User = components["schemas"]["UserRead"];
export type Task = components["schemas"]["TaskRead"];
export type TaskInput = components["schemas"]["TaskInput"];
export type Evaluation = components["schemas"]["EvaluationRead"];
export type Feedback = components["schemas"]["Feedback"];
export type AI = components["schemas"]["AIRead"];
export type Page<T> = {
  items: T[];
  total: number;
  limit: number;
  offset: number;
};
// These two backend routes intentionally lack response_model declarations. Audited
// against app/api/ai.py and app/api/routes.py; never inferred from mock fixtures.
export type AIPage = {
  deterministic_score: number;
  engine_version: string;
  items: { result: AI; advisory_score_delta: number | null }[];
  limit: number;
  offset: number;
  warning: string;
};
export type Comparison = {
  left_id: number;
  right_id: number;
  left_score: number;
  right_score: number;
  score_delta: number;
  same_task: boolean;
  same_rubric: boolean;
  same_engine: boolean;
  left_feedback: Feedback[];
  right_feedback: Feedback[];
  warning: string;
};
