import { Link } from "react-router-dom";
import { useQuery } from "@tanstack/react-query";
import {
  ArrowDownRight,
  ArrowRight,
  BookOpen,
  CheckCheck,
  Plus,
  Target,
  Terminal,
} from "lucide-react";
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { useSession } from "../auth/session";
import { api } from "../../services/api";
import type { Evaluation, Page, Task } from "../../types/models";
import {
  Badge,
  Empty,
  ErrorState,
  Loading,
  PageTitle,
  utc,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
export async function loadOverview(signal: AbortSignal) {
  const tasks = await api<Page<Task>>(
    "/tasks?limit=100&offset=0&include_archived=true",
    { signal },
  );
  const evaluations: Evaluation[] = [];
  let truncated = tasks.total > tasks.items.length;
  // Bound concurrency and count. This is intentionally scoped, never a global total.
  for (let i = 0; i < tasks.items.length; i += 5) {
    const pages = await Promise.all(
      tasks.items
        .slice(i, i + 5)
        .map((t) =>
          api<Page<Evaluation>>(
            `/tasks/${t.id}/evaluations?limit=100&offset=0`,
            { signal },
          ),
        ),
    );
    for (const page of pages) {
      evaluations.push(...page.items);
      truncated ||= page.total > page.items.length;
    }
  }
  return {
    tasks,
    evaluations: evaluations.sort(
      (a, b) => Date.parse(a.created_at) - Date.parse(b.created_at),
    ),
    truncated,
  };
}
export function Dashboard() {
  const { user } = useSession();
  const query = useQuery({
    queryKey: ["overview"],
    queryFn: ({ signal }) => loadOverview(signal),
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: ({ signal }) => api<{ status: string }>("/ready", { signal }),
    refetchInterval: 60000,
  });
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const { tasks, evaluations, truncated } = query.data;
  const average = evaluations.some((e) => e.score !== null)
    ? Math.round(
        (evaluations
          .filter((e) => e.score !== null)
          .reduce((sum, e) => sum + (e.score ?? 0), 0) /
          evaluations.length) *
          10,
      ) / 10
    : null;
  const difficulty = ["easy", "medium", "hard"].map((name) => ({
    name,
    count: tasks.items.filter((t) => t.difficulty === name).length,
  }));
  const languages = [...new Set(tasks.items.map((t) => t.language))].map(
    (name) => ({
      name,
      count: tasks.items.filter((t) => t.language === name).length,
    }),
  );
  const modes = ["text", "static", "functional", "hybrid"].map((name) => ({
    name,
    count: tasks.items.filter(
      (task) =>
        (task.evaluation_mode ||
          (task.language === "python" && task.python_assessment ? "static" : "text")) === name,
    ).length,
  }));
  const checks = evaluations.flatMap((e) => e.test_results || []);
  const passedChecks = checks.filter((test) => test.status === "passed").length;
  const trend = evaluations
    .slice(-20)
    .map((e) => ({ name: `#${e.id}`, score: e.score }));
  return (
    <>
      <PageTitle
        eyebrow="WORKSPACE OVERVIEW"
        title={`Welcome back, ${user?.email.split("@")[0]}.`}
        description="A clearer view of your assessments and evaluation activity."
        actions={
          user?.role !== "viewer" && (
            <Button asChild>
              <Link to="/app/assessments/new">
                <Plus size={16} />
                Create assessment
              </Link>
            </Button>
          )
        }
      />
      <div className="overview-banner">
        <div className="row">
          <span className="banner-icon">
            <Terminal size={22} />
          </span>
          <div>
            <strong>Your next insight starts with a good assessment.</strong>
            <p className="muted">
              Design the challenge. Define the evidence. Learn from the result.
            </p>
          </div>
        </div>
        <Link to="/app/assessments">
          Explore library <ArrowRight size={17} />
        </Link>
      </div>
      <div className="scope-note">
        <Badge tone={truncated ? "warning" : ""}>
          {truncated ? "Partial dataset" : "Loaded dataset"}
        </Badge>
        <span>
          Metrics cover the first {tasks.items.length} of {tasks.total}{" "}
          accessible assessments (including archived) and up to 100 evaluations
          per assessment. Categories, languages and trends use those loaded
          records.
        </span>
        <span className={health.data ? "success" : "warning"}>
          {health.isPending
            ? "Checking API…"
            : health.error
              ? "API not ready"
              : "API ready"}
        </span>
      </div>
      <div className="stats-grid">
        {[
          {
            label: "Accessible assessments",
            value: tasks.total,
            foot: `${tasks.items.filter((t) => !t.archived_at).length} active in loaded set`,
            icon: BookOpen,
          },
          {
            label: "Loaded evaluations",
            value: evaluations.length,
            foot: "Recorded evaluations, not necessarily passing results",
            icon: CheckCheck,
          },
          {
            label: "Average loaded score",
            value: average === null ? "—" : `${average}%`,
            foot: "Deterministic scores only",
            icon: Target,
          },
          {
            label: "Loaded categories",
            value: new Set(
              tasks.items.flatMap(
                (t) => t.categories?.map((c) => c.name) || [],
              ),
            ).size,
            foot: "Across loaded assessments",
            icon: ArrowDownRight,
          },
        ].map((s) => (
          <section className="panel stat" key={s.label}>
            <div className="row between">
              <span className="muted">{s.label}</span>
              <s.icon size={17} />
            </div>
            <strong className="mono">{s.value}</strong>
            <small className="muted">{s.foot}</small>
          </section>
        ))}
      </div>
      <section className="panel padded">
        <h2>Evaluation modes</h2>
        <div className="row wrap">
          {modes.map((mode) => (
            <Badge key={mode.name}>
              {mode.name}: {mode.count}
            </Badge>
          ))}
        </div>
        <p className="muted">
          {checks.length
            ? `${passedChecks} of ${checks.length} functional checks passed in the loaded evaluation records.`
            : "No functional test results in the loaded records."}{" "}
          Evaluation completion means analysis finished; it does not establish
          correctness.
        </p>
      </section>
      <div className="dashboard-charts">
        <section className="panel padded">
          <div className="section-heading">
            <div>
              <h2>Evaluation trend</h2>
              <p className="muted">
                Most recent 20 loaded evaluations · different rubrics may not be
                comparable
              </p>
            </div>
            <Badge>Score / 100</Badge>
          </div>
          {trend.length ? (
            <>
              <div
                className="chart"
                role="img"
                aria-label="Loaded evaluation scores over time"
              >
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={trend}>
                    <CartesianGrid vertical={false} stroke="var(--border)" />
                    <XAxis
                      dataKey="name"
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tick={{ fill: "var(--muted)", fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      contentStyle={{
                        background: "var(--surface)",
                        border: "1px solid var(--border)",
                        color: "var(--text)",
                      }}
                    />
                    <Line
                      dataKey="score"
                      stroke="#818cf8"
                      strokeWidth={2}
                      dot={{ r: 3 }}
                      isAnimationActive={false}
                    />
                  </LineChart>
                </ResponsiveContainer>
              </div>
              <details>
                <summary>Score data in text</summary>
                {trend.map((t) => (
                  <p key={t.name}>
                    {t.name}:{" "}
                    {t.score === null ? "Not scored" : `${t.score}/100`}
                  </p>
                ))}
              </details>
            </>
          ) : (
            <Empty title="Your evaluation story starts here">
              Submit a response to see real score trends.
            </Empty>
          )}
        </section>
        <section className="panel padded">
          <h2>Assessment difficulty</h2>
          <p className="muted">Loaded assessments</p>
          <div
            className="chart small"
            role="img"
            aria-label="Assessment count by difficulty"
          >
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={difficulty}>
                <XAxis
                  dataKey="name"
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <YAxis
                  allowDecimals={false}
                  tick={{ fill: "var(--muted)", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                />
                <Tooltip
                  contentStyle={{
                    background: "var(--surface)",
                    borderColor: "var(--border)",
                  }}
                />
                <Bar
                  dataKey="count"
                  fill="#6366f1"
                  radius={[3, 3, 0, 0]}
                  isAnimationActive={false}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <div className="row wrap">
            {difficulty.map((d) => (
              <Badge key={d.name}>
                {d.name}: {d.count}
              </Badge>
            ))}
          </div>
        </section>
      </div>
      <div className="dashboard-charts">
        <section className="panel">
          <div className="section-heading padded">
            <div>
              <h2>Recent evaluation activity</h2>
              <p className="muted">Latest in the loaded dataset</p>
            </div>
            <Link to="/app/history">View history →</Link>
          </div>
          {!evaluations.length ? (
            <Empty title="No activity yet" />
          ) : (
            evaluations
              .slice(-5)
              .reverse()
              .map((e) => (
                <Link
                  key={e.id}
                  to={`/app/evaluations/${e.id}`}
                  className="activity-row"
                >
                  <span className="activity-icon">
                    <CheckCheck size={18} />
                  </span>
                  <div className="grow">
                    <strong>Evaluation #{e.id}</strong>
                    <small className="muted block">
                      Assessment #{e.task_id} · {utc(e.created_at)}
                    </small>
                  </div>
                  <span className="mono">
                    {e.score === null ? "Not scored" : `${e.score}/100`}
                  </span>
                  <ArrowRight size={15} />
                </Link>
              ))
          )}
        </section>
        <section className="panel padded">
          <h2>Language distribution</h2>
          <p className="muted">From your loaded assessment library</p>
          {languages.length ? (
            languages.map((l) => (
              <div className="language-row" key={l.name}>
                <div className="row between">
                  <span>{l.name}</span>
                  <span className="mono">{l.count}</span>
                </div>
                <progress
                  value={l.count}
                  max={tasks.items.length}
                  aria-label={`${l.name}: ${l.count} assessments`}
                />
              </div>
            ))
          ) : (
            <Empty title="No assessments yet" />
          )}
          <p className="notice">
            AI advisory review status is available per evaluation.{" "}
            <Link to="/app/ai-reviews">Open AI reviews →</Link>
          </p>
        </section>
      </div>
    </>
  );
}
