import { Link } from "react-router-dom";
import { useState } from "react";
import { ArrowUpRight, Grid2X2, List, Plus, Search } from "lucide-react";
import { useTasks } from "./queries";
import { useSession } from "../auth/session";
import {
  Badge,
  Empty,
  ErrorState,
  Loading,
  PageTitle,
  Pagination,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
export function Library() {
  const { user } = useSession();
  const [offset, setOffset] = useState(0);
  const [language, setLanguage] = useState("");
  const [difficulty, setDifficulty] = useState("");
  const [archived, setArchived] = useState(false);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState("");
  const [cards, setCards] = useState(false);
  const params = new URLSearchParams({
    limit: "20",
    offset: String(offset),
    include_archived: String(archived),
  });
  if (language) params.set("language", language);
  if (difficulty) params.set("difficulty", difficulty);
  const query = useTasks(params.toString());
  const items =
    query.data?.items.filter(
      (t) =>
        t.title.toLowerCase().includes(search.toLowerCase()) &&
        (!category || t.categories?.some((c) => c.name === category)),
    ) || [];
  return (
    <>
      <PageTitle
        eyebrow="YOUR ASSESSMENT LIBRARY"
        title="Assessments"
        description="Build thoughtful challenges. Keep every rubric in focus."
        actions={
          user?.role !== "viewer" && (
            <Button asChild>
              <Link to="new">
                <Plus size={16} />
                New assessment
              </Link>
            </Button>
          )
        }
      />
      <div className="panel">
        <div className="toolbar">
          <div className="search-field">
            <Search size={17} />
            <input
              aria-label="Search loaded assessments"
              placeholder="Search this page…"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <input
            className="filter-input"
            aria-label="Filter language"
            placeholder="Language (exact)"
            value={language}
            onChange={(e) => {
              setLanguage(e.target.value);
              setOffset(0);
            }}
          />
          <select
            aria-label="Filter difficulty"
            value={difficulty}
            onChange={(e) => {
              setDifficulty(e.target.value);
              setOffset(0);
            }}
          >
            <option value="">All difficulties</option>
            {["easy", "medium", "hard"].map((d) => (
              <option key={d}>{d}</option>
            ))}
          </select>
          <select
            aria-label="Filter category on this page"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            <option value="">All page categories</option>
            {[
              ...new Set(
                query.data?.items.flatMap(
                  (t) => t.categories?.map((c) => c.name) || [],
                ),
              ),
            ].map((c) => (
              <option key={c}>{c}</option>
            ))}
          </select>
          <Button
            variant="ghost"
            aria-label={cards ? "Show table view" : "Show card view"}
            onClick={() => setCards(!cards)}
          >
            {cards ? <List size={18} /> : <Grid2X2 size={18} />}
          </Button>
        </div>
        <div className="toolbar subtle">
          <label className="checkbox">
            <input
              type="checkbox"
              checked={archived}
              onChange={(e) => {
                setArchived(e.target.checked);
                setOffset(0);
              }}
            />
            Include archived
          </label>
          <small className="muted">
            Search and category filter apply to this loaded page only.
          </small>
        </div>
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} retry={() => void query.refetch()} />
        ) : !items.length ? (
          <Empty title="No matching assessments">
            {user?.role === "viewer"
              ? "Ask an assessment manager to share a challenge with you, or try another filter."
              : "Create your first assessment or try another filter."}
          </Empty>
        ) : cards ? (
          <div className="assessment-grid">
            {items.map((t) => (
              <Link className="assessment-card" to={String(t.id)} key={t.id}>
                <div className="row between">
                  <Badge>{t.language}</Badge>
                  <Badge tone={t.difficulty}>{t.difficulty}</Badge>
                </div>
                <h3>{t.title}</h3>
                <p className="muted clamp">{t.description}</p>
                <small>
                  Revision {t.revision} ·{" "}
                  {t.archived_at ? "Archived" : "Active"}
                </small>
              </Link>
            ))}
          </div>
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Assessment</th>
                  <th>Language</th>
                  <th>Difficulty</th>
                  <th>Revision</th>
                  <th>Status</th>
                  <th>
                    <span className="sr-only">Open</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((t) => (
                  <tr key={t.id}>
                    <td>
                      <Link className="table-title" to={String(t.id)}>
                        {t.title}
                      </Link>
                      <small className="muted block">
                        {t.categories?.map((c) => c.name).join(" · ")}
                      </small>
                    </td>
                    <td>
                      <Badge>{t.language}</Badge>
                    </td>
                    <td>
                      <Badge tone={t.difficulty}>{t.difficulty}</Badge>
                    </td>
                    <td className="mono">r{t.revision}</td>
                    <td>
                      <span
                        className={`status-dot ${t.archived_at ? "inactive" : ""}`}
                      />
                      {t.archived_at ? "Archived" : "Active"}
                    </td>
                    <td>
                      <Link aria-label={`Open ${t.title}`} to={String(t.id)}>
                        <ArrowUpRight size={17} />
                      </Link>
                    </td>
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
            onChange={setOffset}
          />
        )}
      </div>
    </>
  );
}
