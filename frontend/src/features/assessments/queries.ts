import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
import type { Task, Page, Evaluation } from "../../types/models";
export function useTask(id: string | undefined) {
  return useQuery({
    queryKey: ["tasks", id],
    queryFn: ({ signal }) =>
      api<Task>(`/tasks/${id}?include_archived=true`, { signal }),
    enabled: !!id,
  });
}
export function useTasks(params = "limit=20&offset=0") {
  return useQuery({
    queryKey: ["tasks", params],
    queryFn: ({ signal }) => api<Page<Task>>(`/tasks?${params}`, { signal }),
  });
}
export function useHistory(id: string | undefined, offset = 0) {
  return useQuery({
    queryKey: ["history", id, offset],
    queryFn: ({ signal }) =>
      api<Page<Evaluation>>(
        `/tasks/${id}/evaluations?limit=20&offset=${offset}`,
        { signal },
      ),
    enabled: !!id,
  });
}
