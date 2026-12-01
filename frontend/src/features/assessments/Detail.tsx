import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Archive, ArrowRight, Pencil, Shield } from "lucide-react";
import { toast } from "sonner";
import { useTask } from "./queries";
import { useSession } from "../auth/session";
import { api, ApiError, json } from "../../services/api";
import {
  Badge,
  ErrorState,
  Loading,
  PageTitle,
  utc,
} from "../../components/shared";
import { Button } from "../../components/ui/button";
import { Modal } from "../../components/ui/dialog";
export function AssessmentDetail() {
  const { id } = useParams();
  const query = useTask(id);
  const { user } = useSession();
  const cache = useQueryClient();
  const [archive, setArchive] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const [userId, setUserId] = useState("");
  const [permission, setPermission] = useState("reader");
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const t = query.data;
  const staff = user?.role !== "viewer";
  const grant = user?.role === "admin" || t.owner_id === user?.id;
  async function changeAccess(revoke: boolean) {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/tasks/${id}/access/${userId}`, {
        method: revoke ? "DELETE" : "PUT",
        ...(revoke ? {} : { body: json({ permission }) }),
      });
      toast.success(revoke ? "Access revoked" : "Access saved");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <PageTitle
        eyebrow={`ASSESSMENT #${t.id} / REVISION ${t.revision}`}
        title={t.title}
        description={`Created ${utc(t.created_at)} · Owner ${t.owner_id ?? "legacy/unassigned"}`}
        actions={
          <div className="row">
            {staff && !t.archived_at && (
              <>
                <Button variant="outline" asChild>
                  <Link to="edit">
                    <Pencil size={15} />
                    Edit
                  </Link>
                </Button>
                <Button asChild>
                  <Link to={`/app/workspace/${id}`}>
                    Evaluate
                    <ArrowRight size={15} />
                  </Link>
                </Button>
              </>
            )}
          </div>
        }
      />
      <div className="row wrap">
        <Badge>{t.language}</Badge>
        <Badge tone={t.difficulty}>{t.difficulty}</Badge>
        <Badge>{t.archived_at ? "Archived" : "Active"}</Badge>
        {t.categories?.map((c) => (
          <Badge key={c.name}>
            {c.name} · weight {c.weight}
          </Badge>
        ))}
      </div>
      {staff && !grant && (
        <p className="notice">
          Shared assessment: the API does not report reader versus editor
          access. Write actions are checked by the backend and may be denied.
        </p>
      )}
      <div className="detail-grid">
        <section className="panel padded">
          <h2>The challenge</h2>
          <p className="pre-wrap">{t.description}</p>
          <h3>Expected outcome</h3>
          <p className="pre-wrap muted">{t.expected_outcome}</p>
          <h3>Evaluation configuration</h3>
          <p className="muted">
            {t.python_assessment
              ? "Python static analysis: rubric text rules are not used for scoring."
              : "Deterministic weighted text rubric."}
          </p>
          {t.python_assessment && (
            <pre>{JSON.stringify(t.python_assessment, null, 2)}</pre>
          )}
          <h3>Reference rubric</h3>
          <p className="warning">
            References are available to authorized API readers. This is not a
            confidential exam.
          </p>
          {t.criteria.map((c) => (
            <div className="rubric-display" key={c.name}>
              <div className="row between">
                <strong>{c.name}</strong>
                <Badge>
                  {c.kind} · weight {c.weight}
                </Badge>
              </div>
              <pre>{c.reference}</pre>
              <small className="muted">
                {c.category} ·{" "}
                {c.case_sensitive ? "Case sensitive" : "Case insensitive"}
              </small>
            </div>
          ))}
        </section>
        <aside className="stack">
          <section className="panel padded">
            <h3>Assessment activity</h3>
            <p className="muted">
              Every submission retains its original assessment snapshot.
            </p>
            <Button variant="outline" asChild>
              <Link to={`/app/history?task=${id}`}>
                View evaluation history
                <ArrowRight size={15} />
              </Link>
            </Button>
          </section>
          {grant && (
            <section className="panel padded">
              <h3>
                <Shield size={17} /> Access management
              </h3>
              <p className="muted">
                Grant or revoke using a known user ID. The API does not provide
                a grant list.
              </p>
              <form
                className="stack"
                onSubmit={(e) => {
                  e.preventDefault();
                  void changeAccess(false);
                }}
              >
                <label>
                  User ID
                  <input
                    type="number"
                    min={1}
                    required
                    value={userId}
                    onChange={(e) => setUserId(e.target.value)}
                  />
                </label>
                <label>
                  Permission
                  <select
                    value={permission}
                    onChange={(e) => setPermission(e.target.value)}
                  >
                    <option>reader</option>
                    <option>editor</option>
                  </select>
                </label>
                <div className="row">
                  <Button disabled={busy || !!t.archived_at}>
                    Grant access
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    disabled={
                      busy || !/^[1-9]\d*$/.test(userId) || !!t.archived_at
                    }
                    onClick={() => void changeAccess(true)}
                  >
                    Revoke
                  </Button>
                </div>
              </form>
              {t.archived_at && (
                <small className="muted">
                  Backend access changes require an active task.
                </small>
              )}
            </section>
          )}
          {staff && !t.archived_at && (
            <section className="panel padded">
              <h3>Archive assessment</h3>
              <p className="muted">
                Close new submissions while retaining evaluation history.
              </p>
              <Button variant="outline" onClick={() => setArchive(true)}>
                <Archive size={15} />
                Archive
              </Button>
            </section>
          )}
        </aside>
      </div>
      {error !== undefined && (
        <>
          <ErrorState error={error} />
          {error instanceof ApiError && error.status === 409 && (
            <Button
              variant="outline"
              onClick={() => {
                setError(undefined);
                void query.refetch();
              }}
            >
              Reload latest revision
            </Button>
          )}
        </>
      )}
      <Modal
        open={archive}
        onOpenChange={setArchive}
        title="Archive this assessment?"
        description="This closes editing and new submissions. Existing evaluations remain accessible."
      >
        <div className="row justify-end">
          <Button variant="outline" onClick={() => setArchive(false)}>
            Cancel
          </Button>
          <Button
            variant="destructive"
            disabled={busy}
            onClick={async () => {
              setBusy(true);
              setError(undefined);
              try {
                await api(`/tasks/${id}`, {
                  method: "DELETE",
                  headers: { "If-Match": String(t.revision) },
                });
                await cache.invalidateQueries({ queryKey: ["tasks"] });
                toast.success("Assessment archived");
              } catch (e) {
                setError(e);
              } finally {
                setArchive(false);
                setBusy(false);
              }
            }}
          >
            Confirm archive
          </Button>
        </div>
      </Modal>
    </>
  );
}
