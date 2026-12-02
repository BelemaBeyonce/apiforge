import { FunctionalResult } from "./FunctionalResult";
import { Link, useParams } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
import type { Comparison, Evaluation } from "../../types/models";
import {
  Badge,
  ErrorState,
  FeedbackList,
  Loading,
  PageTitle,
  Score,
  utc,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
import { AIReviews } from "../ai-reviews/AIReviews";
export function useEvaluation(id: string | undefined) {
  return useQuery({
    queryKey: ["evaluation", id],
    queryFn: ({ signal }) => api<Evaluation>(`/evaluations/${id}`, { signal }),
    enabled: !!id,
  });
}
export function ResultPage() {
  const { id } = useParams();
  const query = useEvaluation(id);
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const e = query.data;
  return (
    <>
      <PageTitle
        eyebrow={`EVALUATION #${e.id}`}
        title="Evidence, not just a score."
        description={`${utc(e.created_at)} · Assessment #${e.task_id} · Author ${e.author_id ?? "legacy"}`}
        actions={
          <Button variant="outline" asChild>
            <Link to={`/app/history?task=${e.task_id}`}>
              Assessment history
            </Link>
          </Button>
        }
      />
      <div className="result-grid">
        <section className="panel padded">
          <div className="eyebrow">DETERMINISTIC SCORE</div>
          <Score value={e.score} />
          <div className="row wrap">
            <Badge>{e.status}</Badge>
            <Badge>{e.engine_version}</Badge>
            <Badge>
              Revision {String(e.task_snapshot.revision ?? "legacy")}
            </Badge>
          </div>
          <p className="muted">
            Static/reference checks only. This score does not establish
            functional correctness.
          </p>
        </section>
        <section className="panel padded">
          <h2>Evaluation feedback</h2>
          <FeedbackList feedback={e.feedback} />
          {!e.feedback.length && (
            <p className="muted">
              This configuration produced no scored checks.
            </p>
          )}
        </section>
      </div>
      <section className="panel padded">
        <h2>Submitted response</h2>
        <pre className="submission">
          {e.response ??
            "This submission is visible only to its author and assessment managers."}
        </pre>
        <details>
          <summary>Original assessment snapshot</summary>
          <pre>{JSON.stringify(e.task_snapshot, null, 2)}</pre>
        </details>
      </section>
      <FunctionalResult evaluation={e} />
      <AIReviews evaluation={e} />
    </>
  );
}
export function ComparisonPage() {
  const { left, right } = useParams();
  const query = useQuery({
    queryKey: ["compare", left, right],
    queryFn: ({ signal }) =>
      api<Comparison>(`/evaluations/${left}/compare/${right}`, { signal }),
  });
  const l = useEvaluation(left);
  const r = useEvaluation(right);
  if (query.isPending || l.isPending || r.isPending) return <Loading />;
  const error = query.error || l.error || r.error;
  if (error) return <ErrorState error={error} />;
  if (!query.data || !l.data || !r.data) return null;
  const c = query.data;
  return (
    <>
      <PageTitle
        eyebrow="SIDE-BY-SIDE ANALYSIS"
        title="Compare evaluations"
        description="Understand what changed, with the rubric and engine in context."
      />
      <section className="panel padded">
        <div className="row between wrap">
          <h2>
            Score change{" "}
            <span className="mono">
              {(c.score_delta ?? -1) >= 0 ? "+" : ""}
              {c.score_delta ?? "Not comparable"}
            </span>
          </h2>
          <div className="row wrap">
            <Badge>Same task: {String(c.same_task)}</Badge>
            <Badge>Same rubric: {String(c.same_rubric)}</Badge>
            <Badge>Same engine: {String(c.same_engine)}</Badge>
          </div>
        </div>
        <p className="warning">{c.warning}</p>
      </section>
      <div className="comparison-grid">
        {[l.data, r.data].map((e) => (
          <section className="panel padded" key={e.id}>
            <Link to={`/app/evaluations/${e.id}`}>Evaluation #{e.id}</Link>
            <Score value={e.score} />
            <p className="muted">
              Revision {String(e.task_snapshot.revision ?? "legacy")} ·{" "}
              {e.engine_version}
            </p>
            <FeedbackList feedback={e.feedback} />
            <h3>Submission</h3>
            <pre>
              {e.response ??
                "This submission is visible only to its author and assessment managers."}
            </pre>
            <details>
              <summary>Rubric and snapshot</summary>
              <pre>{JSON.stringify(e.task_snapshot, null, 2)}</pre>
            </details>
          </section>
        ))}
      </div>
    </>
  );
}
