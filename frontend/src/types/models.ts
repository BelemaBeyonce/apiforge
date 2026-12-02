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
  deterministic_score: number | null;
  engine_version: string;
  items: { result: AI; advisory_score_delta: number | null }[];
  limit: number;
  offset: number;
  warning: string;
};
export type Comparison = {
  left_id: number;
  right_id: number;
  left_score: number | null;
  right_score: number | null;
  score_delta: number | null;
  same_task: boolean;
  same_rubric: boolean;
  same_engine: boolean;
  left_feedback: Feedback[];
  right_feedback: Feedback[];
  warning: string;
};

export type Capabilities = {
  functional_execution: boolean;
  execution_scope: string;
  ai_enabled: boolean;
  modes: string[];
  message: string;
};
export type FunctionalConfig = components["schemas"]["FunctionalConfig"];
export type AccessUserPage = components["schemas"]["AccessUserPage"];
