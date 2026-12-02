import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useSearchParams, Link } from "react-router-dom";
import { Sparkles } from "lucide-react";
import { toast } from "sonner";
import { api, json } from "../../services/api";
import type { AI, AIPage, Evaluation } from "../../types/models";
import { useSession } from "../auth/session";
import { useEvaluation } from "../evaluations/Result";
import { TaskPicker } from "../evaluations/History";
import { useHistory } from "../assessments/queries";
import {
  Badge,
  Empty,
  ErrorState,
  Loading,
  PageTitle,
  Pagination,
  utc,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/dialog";
export function AIReviews({ evaluation }: { evaluation: Evaluation }) {
  const { user } = useSession();
  const cache = useQueryClient();
  const [consent, setConsent] = useState(false);
  const [offset, setOffset] = useState(0);
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const query = useQuery({
    queryKey: ["ai", evaluation.id, offset],
    queryFn: ({ signal }) =>
      api<AIPage>(
        `/evaluations/${evaluation.id}/ai?limit=20&offset=${offset}`,
        { signal },
      ),
  });
  return (
    <section className="panel padded">
      <div className="section-heading">
        <div>
          <div className="eyebrow">ADVISORY, ALWAYS</div>
          <h2>
            <Sparkles size={20} /> AI feedback & human review
          </h2>
        </div>
        <Badge>Deterministic score: {evaluation.score ?? "Not scored"}</Badge>
      </div>
      <p className="muted">
        AI never replaces your deterministic score. Availability and provider
        are configured by the backend operator.
      </p>
      {user?.role !== "viewer" && (
        <form
          className="consent-box"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(undefined);
            try {
              const result = await api<AI>(`/evaluations/${evaluation.id}/ai`, {
                method: "POST",
                body: json({ consent_to_external: consent }),
              });
              await cache.invalidateQueries({
                queryKey: ["ai", evaluation.id],
              });
              setConsent(false);
              toast[result.status === "failed" ? "error" : "success"](
                result.status === "failed"
                  ? `AI request failed: ${result.error_code}`
                  : "AI feedback is awaiting independent review",
              );
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label className="checkbox">
            <input
              type="checkbox"
              checked={consent}
              onChange={(e) => setConsent(e.target.checked)}
            />
            I consent to sending this submission, public challenge details and
            redacted evaluation evidence to the operator-configured external AI
            provider.
          </label>
          <p className="muted">
            Consent starts unchecked. External providers require it; a
            development mock may accept a request without external transmission.
          </p>
          <Button disabled={busy || evaluation.score === null}>
            <Sparkles size={15} />
            {busy ? "Requesting feedback…" : "Request AI feedback"}
          </Button>
        </form>
      )}
      {error !== undefined && <ErrorState error={error} />}{" "}
      {query.isPending ? (
        <Loading />
      ) : query.error ? (
        <ErrorState error={query.error} retry={() => void query.refetch()} />
      ) : (
        <>
          {!query.data.items.length && (
            <Empty title="No AI feedback yet">
              AI may be disabled. Requesting feedback will report its actual
              availability.
            </Empty>
          )}
          {query.data.items.map((item) => (
            <AIReviewCard
              key={item.result.id}
              result={item.result}
              delta={item.advisory_score_delta}
              refresh={() =>
                void cache.invalidateQueries({
                  queryKey: ["ai", evaluation.id],
                })
              }
            />
          ))}
          <p className="muted">{query.data.warning}</p>
          <Pagination
            offset={offset}
            count={query.data.items.length}
            onChange={setOffset}
          />
        </>
      )}
    </section>
  );
}
function AIReviewCard({
  result: r,
  delta,
  refresh,
}: {
  result: AI;
  delta: number | null;
  refresh: () => void;
}) {
  const { user } = useSession();
  const [decision, setDecision] = useState<"accepted" | "rejected" | null>(
    null,
  );
  const [note, setNote] = useState("");
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  return (
    <article className="ai-card">
      <div className="row between wrap">
        <div className="row wrap">
          <strong>AI review #{r.id}</strong>
          <Badge>{r.status}</Badge>
          <Badge>
            {r.provider} · {r.model_name}
          </Badge>
        </div>
        <small className="muted">{utc(r.created_at)}</small>
      </div>
      {r.provider === "mock" && (
        <p className="warning">
          Synthetic development mock — no external model or semantic assessment.
        </p>
      )}
      {r.feedback && (
        <>
          <div className="advisory-score">
            Advisory <strong>{r.feedback.score}/100</strong>
            <span className="muted">
              {" "}
              · delta {delta !== null && delta >= 0 ? "+" : ""}
              {delta ?? "unavailable"}
            </span>
          </div>
          <p>{r.feedback.summary}</p>
          <div className="comparison-grid">
            <div>
              <h4>Strengths</h4>
              <ul>
                {r.feedback.strengths.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
            <div>
              <h4>Weaknesses</h4>
              <ul>
                {r.feedback.weaknesses.map((s, i) => (
                  <li key={i}>{s}</li>
                ))}
              </ul>
            </div>
          </div>
          <p className="notice">Uncertainty: {r.feedback.uncertainty}</p>
          {r.feedback.code_quality && (
            <p>
              <strong>Code quality:</strong> {r.feedback.code_quality}
            </p>
          )}
          {!!r.feedback.identified_issues?.length && (
            <>
              <h4>Identified issues</h4>
              <ul>
                {r.feedback.identified_issues.map((issue, index) => (
                  <li key={index}>{issue}</li>
                ))}
              </ul>
            </>
          )}
          {!!r.feedback.suggested_improvements?.length && (
            <>
              <h4>Suggested improvements</h4>
              <ul>
                {r.feedback.suggested_improvements.map((item, index) => (
                  <li key={index}>{item}</li>
                ))}
              </ul>
            </>
          )}
          {r.feedback.reasoning_limitations && (
            <p className="muted">
              Reasoning limits: {r.feedback.reasoning_limitations}
            </p>
          )}
        </>
      )}
      {r.error_code && (
        <p role="alert" className="field-error">
          Provider request failed: {r.error_code}. No advisory score was
          produced.
        </p>
      )}
      {r.review_note && (
        <blockquote>
          {r.review_note}
          <small className="block muted">
            Reviewed by #{r.reviewed_by} · {r.reviewed_at && utc(r.reviewed_at)}
          </small>
        </blockquote>
      )}
      {r.status === "pending_review" &&
        (r.requested_by === user?.id ? (
          <p className="muted">
            A different authorized evaluator must review your request.
          </p>
        ) : (
          user?.role !== "viewer" && (
            <div className="row">
              <Button
                variant="outline"
                onClick={() => {
                  setError(undefined);
                  setDecision("accepted");
                }}
              >
                Accept feedback
              </Button>
              <Button
                variant="outline"
                onClick={() => {
                  setError(undefined);
                  setDecision("rejected");
                }}
              >
                Reject feedback
              </Button>
            </div>
          )
        ))}
      <Modal
        open={!!decision}
        onOpenChange={(value) => {
          if (!busy && !value) setDecision(null);
        }}
        title={`${decision === "accepted" ? "Accept" : "Reject"} AI feedback`}
        description="Record your independent human judgment. This does not change the deterministic score."
      >
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(undefined);
            try {
              await api(`/ai-evaluations/${r.id}/review`, {
                method: "POST",
                body: json({ decision, note: note.trim() }),
              });
              refresh();
              toast.success("Human review recorded");
              setDecision(null);
              setNote("");
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Review notes
            <textarea
              rows={4}
              required
              minLength={1}
              maxLength={2000}
              value={note}
              onChange={(e) => setNote(e.target.value)}
            />
          </label>
          {error !== undefined && <ErrorState error={error} />}
          <Button disabled={busy || !note.trim()}>Submit human review</Button>
        </form>
      </Modal>
    </article>
  );
}
export function AIReviewPage() {
  const [params, setParams] = useSearchParams();
  const task = params.get("task") || "";
  const selected = params.get("evaluation") || "";
  const [offset, setOffset] = useState(0);
  const history = useHistory(task, offset);
  const evaluation = useEvaluation(selected);
  return (
    <>
      <PageTitle
        eyebrow="HUMAN-IN-THE-LOOP"
        title="AI reviews"
        description="Advisory feedback, explicit consent, independent judgment."
      />
      <p className="notice">
        Choose an assessment and submission to view its advisory feedback and
        independent reviews.
      </p>
      <TaskPicker
        value={task}
        onChange={(id) => {
          setParams(id ? { task: id } : {});
          setOffset(0);
        }}
      />
      {task && (
        <section className="panel padded">
          <label>
            Evaluation
            <select
              value={selected}
              onChange={(e) =>
                setParams({
                  task,
                  ...(e.target.value ? { evaluation: e.target.value } : {}),
                })
              }
            >
              <option value="">Select an evaluation</option>
              {selected &&
                !history.data?.items.some((e) => String(e.id) === selected) && (
                  <option value={selected}>Evaluation #{selected}</option>
                )}
              {history.data?.items.map((e) => (
                <option key={e.id} value={e.id}>
                  #{e.id} · {e.score === null ? "Not scored" : `${e.score}/100`}{" "}
                  · {utc(e.created_at)}
                </option>
              ))}
            </select>
          </label>
          {history.isPending && <Loading />}
          {history.error && <ErrorState error={history.error} />}
          <Pagination
            offset={offset}
            total={history.data?.total || 0}
            onChange={setOffset}
          />
        </section>
      )}
      {selected &&
        (evaluation.isPending ? (
          <Loading />
        ) : evaluation.error ? (
          <ErrorState error={evaluation.error} />
        ) : (
          <>
            <Button variant="outline" asChild>
              <Link to={`/app/evaluations/${selected}`}>
                Open deterministic result
              </Link>
            </Button>
            <AIReviews evaluation={evaluation.data} />
          </>
        ))}
    </>
  );
}
