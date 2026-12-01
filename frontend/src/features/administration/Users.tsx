import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { api, json } from "../../services/api";
import type { User } from "../../types/models";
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
import { Modal } from "../../components/ui/dialog";
export function UsersPage() {
  const { user } = useSession();
  const [offset, setOffset] = useState(0);
  const cache = useQueryClient();
  const query = useQuery({
    queryKey: ["users", offset],
    queryFn: ({ signal }) =>
      api<User[]>(`/users?limit=20&offset=${offset}`, { signal }),
  });
  const [selected, setSelected] = useState<User>();
  const [role, setRole] = useState("viewer");
  const [active, setActive] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  return (
    <>
      <PageTitle
        eyebrow="ADMINISTRATION"
        title="People & permissions"
        description="Manage account roles and access. Role changes invalidate existing user sessions."
      />
      <section className="panel">
        {query.isPending ? (
          <Loading />
        ) : query.error ? (
          <ErrorState error={query.error} />
        ) : !query.data.length ? (
          <Empty title="No users on this page" />
        ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>User</th>
                  <th>ID</th>
                  <th>Role</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {query.data.map((u) => (
                  <tr key={u.id}>
                    <td>
                      <strong>{u.email}</strong>
                      {u.id === user?.id && <Badge>You</Badge>}
                    </td>
                    <td className="mono">#{u.id}</td>
                    <td>
                      <Badge>{u.role}</Badge>
                    </td>
                    <td>
                      <span
                        className={`status-dot ${u.is_active ? "" : "inactive"}`}
                      />
                      {u.is_active ? "Active" : "Inactive"}
                    </td>
                    <td>
                      <Button
                        variant="outline"
                        disabled={u.id === user?.id}
                        onClick={() => {
                          setSelected(u);
                          setRole(u.role);
                          setActive(u.is_active);
                          setError(undefined);
                        }}
                      >
                        Manage
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <Pagination
          offset={offset}
          count={query.data?.length}
          onChange={setOffset}
        />
        <p className="muted padded">
          The API does not return a user total. Administrators cannot demote or
          deactivate themselves.
        </p>
      </section>
      <Modal
        open={!!selected}
        onOpenChange={(value) => {
          if (!busy && !value) setSelected(undefined);
        }}
        title="Manage account"
        description={`Update ${selected?.email || "account"}. Saving revokes existing tokens for this account.`}
      >
        <form
          className="stack"
          onSubmit={async (e) => {
            e.preventDefault();
            setBusy(true);
            setError(undefined);
            try {
              await api(`/users/${selected?.id}`, {
                method: "PUT",
                body: json({ role, is_active: active }),
              });
              await cache.invalidateQueries({ queryKey: ["users"] });
              toast.success("Account updated");
              setSelected(undefined);
            } catch (e) {
              setError(e);
            } finally {
              setBusy(false);
            }
          }}
        >
          <label>
            Account role
            <select value={role} onChange={(e) => setRole(e.target.value)}>
              <option>viewer</option>
              <option>evaluator</option>
              <option>admin</option>
            </select>
          </label>
          <label className="checkbox">
            <input
              type="checkbox"
              checked={active}
              onChange={(e) => setActive(e.target.checked)}
            />
            Account active
          </label>
          {error !== undefined && <ErrorState error={error} />}
          <Button disabled={busy}>Save account</Button>
        </form>
      </Modal>
    </>
  );
}
