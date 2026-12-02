import { Link, useSearchParams } from "react-router-dom";
import { useHistory, useTasks } from "../assessments/queries";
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
import { useState } from "react";
export function TaskPicker({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) {
  const [offset, setOffset] = useState(0);
  const query = useTasks(`include_archived=true&limit=20&offset=${offset}`);
  return (
    <div className="panel padded">
      <label>
        Select assessment
        <select value={value} onChange={(e) => onChange(e.target.value)}>
          <option value="">Choose an accessible assessment</option>
          {value && !query.data?.items.some((t) => String(t.id) === value) && (
            <option value={value}>Assessment #{value}</option>
          )}
          {query.data?.items.map((t) => (
            <option key={t.id} value={t.id}>
              {t.title}
              {t.archived_at ? " (archived)" : ""}
            </option>
          ))}
        </select>
      </label>
      {query.isPending && <Loading />}
      {query.error && <ErrorState error={query.error} />}
      <Pagination
        offset={offset}
        total={query.data?.total || 0}
        onChange={setOffset}
      />
    </div>
  );
}
export function HistoryPage() {
  const [params, setParams] = useSearchParams();
  const id = params.get("task") || "";
  const [offset, setOffset] = useState(0);
  const query = useHistory(id, offset);
  const [status, setStatus] = useState("");
  const [compare, setCompare] = useState<number[]>([]);
  return (
    <>
      <PageTitle
        eyebrow="AN AUDITABLE LEARNING TRAIL"
        title="Evaluation history"
        description="Inspect submissions in their original assessment context."
      />
      <TaskPicker
        value={id}
        onChange={(value) => {
          setParams(value ? { task: value } : {});
          setOffset(0);
          setCompare([]);
        }}
      />
      <p className="muted">
        History is task-specific. Status filtering and comparison selection
        apply to the current page.
      </p>
      {id && (
        <section className="panel">
          <div className="toolbar">
            <select
              aria-label="Filter evaluation status"
              value={status}
              onChange={(e) => setStatus(e.target.value)}
            >
              <option value="">All page statuses</option>
              <option>completed</option>
              <option>completed_with_limits</option>
            </select>
            {compare.length === 2 && (
              <Button asChild>
                <Link to={`/app/compare/${compare[0]}/${compare[1]}`}>
                  Compare selected evaluations
                </Link>
              </Button>
            )}
          </div>
          {query.isPending ? (
            <Loading />
          ) : query.error ? (
            <ErrorState error={query.error} />
          ) : !query.data.items.length ? (
            <Empty title="No evaluations yet" />
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Select two</th>
                    <th>Evaluation</th>
                    <th>Score</th>
                    <th>Engine</th>
                    <th>Status</th>
                    <th>Created</th>
                  </tr>
                </thead>
                <tbody>
                  {query.data.items
                    .filter((e) => !status || e.status === status)
                    .map((e) => (
                      <tr key={e.id}>
                        <td>
                          <input
                            type="checkbox"
                            aria-label={`Compare evaluation ${e.id}`}
                            checked={compare.includes(e.id)}
                            disabled={
                              !compare.includes(e.id) && compare.length === 2
                            }
                            onChange={() =>
                              setCompare(
                                compare.includes(e.id)
                                  ? compare.filter((n) => n !== e.id)
                                  : [...compare, e.id],
                              )
                            }
                          />
                        </td>
                        <td>
                          <Link to={`/app/evaluations/${e.id}`}>
                            Evaluation #{e.id}
                          </Link>
                        </td>
                        <td className="mono">
                          {e.score === null ? "Not scored" : `${e.score}/100`}
                        </td>
                        <td>
                          <Badge>{e.engine_version}</Badge>
                        </td>
                        <td>{e.status}</td>
                        <td className="muted">{utc(e.created_at)}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          )}
          {query.data && (
            <Pagination
              offset={offset}
              total={query.data.total}
              onChange={(n) => {
                setOffset(n);
                setCompare([]);
              }}
            />
          )}
        </section>
      )}
    </>
  );
}
