import type { ReactNode } from "react";
import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  CircleDashed,
  Inbox,
} from "lucide-react";
import { ApiError } from "../services/api";
import { Button } from "./ui/button";
import type { Feedback } from "../types/models";
export function ErrorState({
  error,
  retry,
}: {
  error: unknown;
  retry?: () => void;
}) {
  const e = error instanceof Error ? error : new Error("Something went wrong");
  return (
    <div role="alert" className="error-box">
      <AlertCircle size={18} />
      <div>
        <strong>{e.message}</strong>
        {e instanceof ApiError && (
          <>
            <span className="muted block">
              HTTP {e.status || "network"}
              {e.requestId && ` · Request ${e.requestId}`}
            </span>
            {e.details.map((d, i) => (
              <p key={i}>
                {d.location.join(".")} — {d.message}
              </p>
            ))}
          </>
        )}
        {retry && (
          <Button variant="outline" onClick={retry}>
            Try again
          </Button>
        )}
      </div>
    </div>
  );
}
export function Loading() {
  return (
    <div role="status" aria-label="Loading" className="stack">
      {[1, 2, 3].map((n) => (
        <div key={n} className="skeleton" />
      ))}
    </div>
  );
}
export function Empty({
  title = "Nothing here yet",
  children,
}: {
  title?: string;
  children?: ReactNode;
}) {
  return (
    <div className="empty">
      <Inbox size={28} />
      <h3>{title}</h3>
      <p className="muted">
        {children || "Records you have access to will appear here."}
      </p>
    </div>
  );
}
export function Badge({
  children,
  tone = "",
}: {
  children: ReactNode;
  tone?: string;
}) {
  return <span className={`badge ${tone}`}>{children}</span>;
}
export function PageTitle({
  eyebrow,
  title,
  description,
  actions,
}: {
  eyebrow?: string;
  title: string;
  description: string;
  actions?: ReactNode;
}) {
  return (
    <div className="page-heading">
      <div>
        {eyebrow && <div className="eyebrow">{eyebrow}</div>}
        <h1>{title}</h1>
        <p className="muted">{description}</p>
      </div>
      {actions}
    </div>
  );
}
export function Pagination({
  offset,
  limit = 20,
  total,
  count,
  onChange,
}: {
  offset: number;
  limit?: number;
  total?: number;
  count?: number;
  onChange: (offset: number) => void;
}) {
  return (
    <div className="pagination">
      <span className="muted">
        {total === undefined
          ? `From record ${offset + 1} · total unavailable`
          : `${total ? offset + 1 : 0}–${Math.min(offset + limit, total)} of ${total}`}
      </span>
      <div className="row">
        <Button
          variant="outline"
          aria-label="Previous page"
          disabled={!offset}
          onClick={() => onChange(Math.max(0, offset - limit))}
        >
          <ArrowLeft size={15} />
        </Button>
        <Button
          variant="outline"
          aria-label="Next page"
          disabled={
            total === undefined ? (count || 0) < limit : offset + limit >= total
          }
          onClick={() => onChange(offset + limit)}
        >
          <ArrowRight size={15} />
        </Button>
      </div>
    </div>
  );
}
export function FeedbackList({ feedback }: { feedback: Feedback[] }) {
  return (
    <div className="stack">
      {feedback.map((f, i) => (
        <div key={i} className="feedback-row">
          {f.passed ? (
            <CheckCircle2 className="success" size={20} />
          ) : (
            <CircleDashed className="warning" size={20} />
          )}
          <div className="grow">
            <strong>{f.criterion}</strong>
            <p className="muted">{f.message}</p>
            <small>
              {f.category} · {f.reason}
            </small>
          </div>
          <span className="mono">
            {f.earned_weight}/{f.possible_weight}
          </span>
        </div>
      ))}
    </div>
  );
}
export function Score({ value }: { value: number | null }) {
  if (value === null)
    return (
      <div className="notice">
        Not scored — evaluation infrastructure was unavailable.
      </div>
    );
  return (
    <div className="score">
      <strong className="mono">
        {value}
        <small>/100</small>
      </strong>
      <progress
        value={value}
        max={100}
        aria-label={`Score ${value} out of 100`}
      />
    </div>
  );
}
export function utc(value: string) {
  return new Date(
    /Z$|[+-]\d\d:\d\d$/.test(value) ? value : `${value}Z`,
  ).toLocaleString();
}
