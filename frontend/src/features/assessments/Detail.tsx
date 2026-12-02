import { ConfigurationSummary } from "./ConfigurationSummary";
import { AccessManager } from "./AccessManager";
import { Link, useParams } from "react-router-dom";
import { useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { Archive, ArrowRight, Pencil } from "lucide-react";
import { toast } from "sonner";
import { useTask } from "./queries";
import { useSession } from "../auth/session";
import { api, ApiError } from "../../services/api";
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
  if (query.isPending) return <Loading />;
  if (query.error)
    return (
      <ErrorState error={query.error} retry={() => void query.refetch()} />
    );
  const t = query.data;
  const staff = !!t.can_edit;
  const grant =
    user?.role === "admin" ||
    (user?.role === "evaluator" && t.owner_id === user?.id);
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
          This shared assessment is available with your assigned access
          permissions.
        </p>
      )}
      <div className="detail-grid">
        <section className="panel padded">
          <h2>The challenge</h2>
          <p className="pre-wrap">{t.description}</p>
          {!t.confidential_fields_redacted && (
            <>
              <h3>Expected outcome</h3>
              <p className="pre-wrap muted">{t.expected_outcome}</p>
            </>
          )}
          <ConfigurationSummary task={t} />
          {!t.confidential_fields_redacted && <h3>Private reference rubric</h3>}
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
          {grant && <AccessManager id={t.id} archived={!!t.archived_at} />}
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
