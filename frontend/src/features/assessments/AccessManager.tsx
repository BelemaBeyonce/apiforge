import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { api, json } from "../../services/api";
import type { AccessUserPage } from "../../types/models";
import { Button } from "../../components/ui/button";
import { ErrorState, Loading, Pagination } from "../../components/shared";
export function AccessManager({
  id,
  archived,
}: {
  id: number;
  archived: boolean;
}) {
  const cache = useQueryClient();
  const [search, setSearch] = useState("");
  const [offset, setOffset] = useState(0);
  const [searchOffset, setSearchOffset] = useState(0);
  const [selected, setSelected] = useState("");
  const [permission, setPermission] = useState("reader");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>();
  const assignments = useQuery({
    queryKey: ["access", id, offset],
    queryFn: ({ signal }) =>
      api<AccessUserPage>(`/tasks/${id}/access?limit=20&offset=${offset}`, {
        signal,
      }),
  });
  const users = useQuery({
    queryKey: ["eligible-users", id, search, searchOffset],
    queryFn: ({ signal }) =>
      api<AccessUserPage>(
        `/tasks/${id}/eligible-users?search=${encodeURIComponent(search.trim())}&limit=20&offset=${searchOffset}`,
        { signal },
      ),
    enabled: search.trim().length >= 2 && !archived,
  });
  async function save(userId: string, value: string, revoke = false) {
    setBusy(true);
    setError(undefined);
    try {
      await api(`/tasks/${id}/access/${userId}`, {
        method: revoke ? "DELETE" : "PUT",
        ...(revoke ? {} : { body: json({ permission: value }) }),
      });
      await cache.invalidateQueries({ queryKey: ["access", id] });
      toast.success(revoke ? "Access revoked" : "Access saved");
      setSelected("");
    } catch (e) {
      setError(e);
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="panel padded">
      <h3>Assessment access</h3>
      <p className="muted">
        Search active accounts by email to share this assessment. Readers can
        inspect permitted challenge information and history; evaluators with
        editor access can manage assessment content.
      </p>
      {!archived && (
        <form
          className="stack"
          onSubmit={(e) => {
            e.preventDefault();
            void save(selected, permission);
          }}
        >
          <label>
            Search accounts
            <input
              value={search}
              placeholder="At least two email characters"
              onChange={(e) => {
                setSearch(e.target.value);
                setSearchOffset(0);
                setSelected("");
              }}
            />
          </label>
          {users.isFetching && (
            <p role="status" className="muted">
              Searching…
            </p>
          )}
          {users.error && <ErrorState error={users.error} />}
          <label>
            Account
            <select
              value={selected}
              onChange={(e) => setSelected(e.target.value)}
            >
              <option value="">Select an account</option>
              {users.data?.items.map((user) => (
                <option key={user.id} value={user.id}>
                  {user.email} · {user.role}
                </option>
              ))}
            </select>
          </label>
          {users.data && (
            <Pagination
              offset={searchOffset}
              total={users.data.total}
              onChange={setSearchOffset}
            />
          )}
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
          <Button disabled={busy || !selected}>Grant access</Button>
        </form>
      )}
      {assignments.isPending ? (
        <Loading />
      ) : assignments.error ? (
        <ErrorState error={assignments.error} />
      ) : (
        <>
          <h4>Current assignments</h4>
          {!assignments.data.items.length && (
            <p className="muted">No accounts have been granted access yet.</p>
          )}
          {assignments.data.items.map((user) => (
            <div className="access-row" key={user.id}>
              <strong>{user.email}</strong>
              <small className="muted block">
                {user.role} · {user.is_active ? "Active" : "Inactive"} ·{" "}
                {user.permission}
              </small>
              <div className="row wrap">
                <label>
                  Update permission for {user.email}
                  <select
                    disabled={busy || archived || !user.is_active}
                    value={user.permission || "reader"}
                    onChange={(e) => void save(String(user.id), e.target.value)}
                  >
                    <option>reader</option>
                    <option>editor</option>
                  </select>
                </label>
                <Button
                  variant="outline"
                  disabled={busy || archived}
                  onClick={() => void save(String(user.id), "reader", true)}
                >
                  Revoke {user.email}
                </Button>
              </div>
            </div>
          ))}
          <Pagination
            offset={offset}
            total={assignments.data.total}
            onChange={setOffset}
          />
        </>
      )}
      {error !== undefined && <ErrorState error={error} />}
    </section>
  );
}
