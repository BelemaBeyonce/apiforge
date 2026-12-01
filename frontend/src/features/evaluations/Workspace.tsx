import { lazy, Suspense, useEffect, useRef, useState } from "react";
import { Link, useNavigate, useParams, useBlocker } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { Maximize2, Minimize2, RotateCcw, Send } from "lucide-react";
import { toast } from "sonner";
import { useTask } from "../assessments/queries";
import { TaskPicker } from "./History";
import { useSession } from "../auth/session";
import { usePreferences } from "../../lib/preferences";
import { api, json } from "../../services/api";
import type { Evaluation } from "../../types/models";
import {
  Badge,
  ErrorState,
  FeedbackList,
  Loading,
  PageTitle,
  Score,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/dialog";
const CodeEditor = lazy(() => import("./editor"));
export function WorkspacePage() {
  const { id } = useParams();
  const navigate = useNavigate();
  return id ? (
    <Workspace key={id} id={id} />
  ) : (
    <>
      <PageTitle
        eyebrow="THE EVALUATION LAB"
        title="Evaluation workspace"
        description="Focus on the problem. Submit your response for transparent evaluation."
      />
      <TaskPicker
        value=""
        onChange={(value) => {
          if (value) navigate(`/app/workspace/${value}`);
        }}
      />
    </>
  );
}
function Workspace({ id }: { id: string }) {
  const query = useTask(id);
  const { user } = useSession();
  const { theme, fontSize, setFontSize } = usePreferences();
  const cache = useQueryClient();
  const [response, setResponse] = useState("");
  const [saved, setSaved] = useState("");
  const [result, setResult] = useState<Evaluation>();
  const [error, setError] = useState<unknown>();
  const [busy, setBusy] = useState(false);
  const [reset, setReset] = useState(false);
  const [full, setFull] = useState(false);
  const [width, setWidth] = useState(38);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape") setFull(false);
    }
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, []);
  const dirty = response !== saved;
  const blocker = useBlocker(dirty);
  useEffect(() => {
    function beforeUnload(e: BeforeUnloadEvent) {
      if (dirty) {
        e.preventDefault();
        e.returnValue = "";
      }
    }
    window.addEventListener("beforeunload", beforeUnload);
    return () => window.removeEventListener("beforeunload", beforeUnload);
  }, [dirty]);
  if (query.isPending) return <Loading />;
  if (query.error) return <ErrorState error={query.error} />;
  const t = query.data;
  const writable = user?.role !== "viewer" && !t.archived_at;
  return (
    <>
      <PageTitle
        eyebrow={`WORKSPACE / ASSESSMENT #${id}`}
        title={t.title}
        description="Submit for static/reference evaluation. No arbitrary code is executed."
        actions={
          <Button variant="outline" asChild>
            <Link to={`/app/assessments/${id}`}>Assessment details</Link>
          </Button>
        }
      />
      {!writable && (
        <p className="notice">
          {t.archived_at
            ? "This assessment is archived. History remains accessible."
            : "Viewer access is read-only. Ask an administrator for evaluator access."}
        </p>
      )}
      <div
        ref={container}
        className={`workspace-split ${full ? "editor-fullscreen" : ""}`}
        style={{
          gridTemplateColumns: full ? "1fr" : `${width}% 8px minmax(0, 1fr)`,
        }}
      >
        {!full && (
          <>
            <section className="panel instructions">
              <div className="row wrap">
                <Badge>{t.language}</Badge>
                <Badge tone={t.difficulty}>{t.difficulty}</Badge>
                <Badge>r{t.revision}</Badge>
              </div>
              <h2>The challenge</h2>
              <p className="pre-wrap">{t.description}</p>
              <h3>Evaluation mode</h3>
              <p className="muted">
                {t.python_assessment
                  ? "Python syntax and required concepts. This does not execute your code."
                  : "Weighted text/reference matching. Matches do not prove correctness."}
              </p>
              {t.python_assessment && (
                <>
                  <h3>Required concepts</h3>
                  <div className="row wrap">
                    {t.python_assessment.required_concepts?.map((c) => (
                      <Badge key={c}>{c.replaceAll("_", " ")}</Badge>
                    ))}
                  </div>
                  <p className="muted">
                    Syntax check:{" "}
                    {t.python_assessment.syntax_check ? "enabled" : "disabled"}
                  </p>
                </>
              )}
              <h3>Categories</h3>
              {t.categories?.map((c) => (
                <p className="muted" key={c.name}>
                  {c.name} · weight {c.weight}
                </p>
              ))}
              <p className="notice">
                Reference answers are omitted here for focus, but are exposed to
                authorized readers by the backend. This is not a confidential
                exam.
              </p>
            </section>
            <div
              className="splitter"
              role="separator"
              aria-label="Resize workspace panels"
              aria-orientation="vertical"
              aria-valuenow={width}
              aria-valuemin={25}
              aria-valuemax={65}
              tabIndex={0}
              onKeyDown={(e) => {
                if (["ArrowLeft", "ArrowRight"].includes(e.key)) {
                  e.preventDefault();
                  setWidth(
                    Math.max(
                      25,
                      Math.min(65, width + (e.key === "ArrowRight" ? 2 : -2)),
                    ),
                  );
                }
              }}
              onPointerDown={(e) => {
                e.currentTarget.setPointerCapture(e.pointerId);
              }}
              onPointerMove={(e) => {
                if (
                  e.currentTarget.hasPointerCapture(e.pointerId) &&
                  container.current
                ) {
                  const rect = container.current.getBoundingClientRect();
                  setWidth(
                    Math.max(
                      25,
                      Math.min(
                        65,
                        ((e.clientX - rect.left) / rect.width) * 100,
                      ),
                    ),
                  );
                }
              }}
            />
          </>
        )}
        <section className="panel editor-panel">
          <div className="editor-toolbar">
            <div className="row">
              <span className="status-dot" />
              <span className="mono">
                response.{t.language === "python" ? "py" : "txt"}
              </span>
              {dirty && <Badge>Unsaved</Badge>}
            </div>
            <div className="row">
              <label className="sr-only" htmlFor="font-size">
                Editor font size
              </label>
              <select
                id="font-size"
                value={fontSize}
                onChange={(e) => setFontSize(Number(e.target.value))}
              >
                {[12, 14, 16, 18, 20, 24].map((s) => (
                  <option key={s} value={s}>
                    {s}px
                  </option>
                ))}
              </select>
              <Button
                variant="ghost"
                aria-label={
                  full ? "Exit fullscreen editor" : "Fullscreen editor"
                }
                onClick={() => setFull(!full)}
              >
                {full ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
              </Button>
            </div>
          </div>
          <div className="code-editor">
            <Suspense fallback={<Loading />}>
              <CodeEditor
                value={response}
                onChange={setResponse}
                language={t.language}
                theme={theme}
                fontSize={fontSize}
              />
            </Suspense>
          </div>
          <div className="editor-footer">
            <small className="muted">
              {response.length.toLocaleString()} / 50,000 characters
            </small>
            <div className="row">
              <Button variant="ghost" onClick={() => setReset(true)}>
                <RotateCcw size={14} />
                Reset
              </Button>
              <Button
                disabled={
                  !writable ||
                  busy ||
                  !response.trim() ||
                  response.trim().length > 50000
                }
                onClick={async () => {
                  setBusy(true);
                  setError(undefined);
                  const submitted = response;
                  try {
                    const e = await api<Evaluation>(
                      `/tasks/${id}/evaluations`,
                      { method: "POST", body: json({ response: submitted }) },
                    );
                    setResult(e);
                    setSaved(submitted);
                    await cache.invalidateQueries({
                      queryKey: ["history", id],
                    });
                    await cache.invalidateQueries({ queryKey: ["overview"] });
                    toast.success("Evaluation complete");
                  } catch (e) {
                    setError(e);
                  } finally {
                    setBusy(false);
                  }
                }}
              >
                <Send size={15} />
                {busy ? "Evaluating…" : "Submit response"}
              </Button>
            </div>
          </div>
        </section>
      </div>
      {error !== undefined && <ErrorState error={error} />}{" "}
      {result && (
        <section className="panel padded">
          <div className="row between">
            <h2>Evaluation #{result.id}</h2>
            <Button variant="outline" asChild>
              <Link to={`/app/evaluations/${result.id}`}>
                View full result & AI feedback
              </Link>
            </Button>
          </div>
          <Score value={result.score} />
          <div className="row">
            <Badge>{result.status}</Badge>
            <Badge>{result.engine_version}</Badge>
          </div>
          <FeedbackList feedback={result.feedback} />
        </section>
      )}
      <Modal
        open={reset}
        onOpenChange={setReset}
        title="Reset your response?"
        description="This clears the editor. Submitted evaluations are retained."
      >
        <Button
          variant="destructive"
          onClick={() => {
            setResponse("");
            setReset(false);
          }}
        >
          Clear response
        </Button>
      </Modal>
      <Modal
        open={blocker.state === "blocked"}
        onOpenChange={(value) => {
          if (!value && blocker.state === "blocked") blocker.reset();
        }}
        title="Leave with unsaved changes?"
        description="Your response is kept only in this workspace tab. Navigating away discards unsubmitted edits."
      >
        <div className="row">
          <Button
            variant="outline"
            onClick={() => blocker.state === "blocked" && blocker.reset()}
          >
            Keep editing
          </Button>
          <Button
            variant="destructive"
            onClick={() => blocker.state === "blocked" && blocker.proceed()}
          >
            Discard and leave
          </Button>
        </div>
      </Modal>
    </>
  );
}
