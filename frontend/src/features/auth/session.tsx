import {
  createContext,
  useContext,
  useEffect,
  useState,
  useRef,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import {
  api,
  json,
  setToken,
  csrfToken,
  refreshSession,
  authGeneration,
  sessionOperation,
} from "../../services/api";
import type { User } from "../../types/models";
import { toast } from "sonner";
const Context = createContext<{
  user: User | null;
  restoring: boolean;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}>({ user: null, restoring: false, login: async () => {}, logout: () => {} });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const cache = useQueryClient();
  const channel = useRef<BroadcastChannel | null>(null);
  const currentUser = useRef<User | null>(null);
  useEffect(() => {
    if (typeof BroadcastChannel === "undefined") return;
    const bus = new BroadcastChannel("apiforge-session");
    channel.current = bus;
    bus.onmessage = (event) => {
      if (event.data === "logout") {
        setToken(null);
        currentUser.current = null;
        setUser(null);
        void cache.cancelQueries();
        cache.clear();
      }
    };
    return () => {
      channel.current = null;
      bus.close();
    };
  }, [cache]);
  const [restoring, setRestoring] = useState(() => !!csrfToken());
  useEffect(() => {
    let active = true;
    if (!csrfToken()) return;
    void refreshSession()
      .then(async () => {
        const generation = authGeneration();
        const value = await api<User>("/auth/me");
        if (active && generation === authGeneration()) {
          currentUser.current = value;
          setUser(value);
        }
      })
      .catch(() => {
        if (active && !currentUser.current) setUser(null);
      })
      .finally(() => {
        if (active) setRestoring(false);
      });
    return () => {
      active = false;
    };
  }, []);
  function clearLocal() {
    currentUser.current = null;
    setToken(null);
    setUser(null);
    void cache.cancelQueries();
    cache.clear();
  }
  useEffect(() => {
    function expired() {
      setToken(null);
      currentUser.current = null;
      setUser(null);
      void cache.cancelQueries();
      cache.clear();
      toast.error("Your session expired. Please sign in again.");
    }
    function refreshed() {
      if (!currentUser.current) return;
      const generation = authGeneration();
      void api<User>("/auth/me")
        .then((next) => {
          if (generation !== authGeneration()) return;
          const before = currentUser.current;
          if (before && (before.id !== next.id || before.role !== next.role)) {
            void cache.cancelQueries();
            cache.clear();
          }
          currentUser.current = next;
          setUser(next);
        })
        .catch(() => {
          if (generation === authGeneration()) expired();
        });
    }
    window.addEventListener("apiforge:refreshed", refreshed);
    window.addEventListener("apiforge:expired", expired);
    return () => {
      window.removeEventListener("apiforge:expired", expired);
      window.removeEventListener("apiforge:refreshed", refreshed);
    };
  }, [cache]);
  async function login(email: string, password: string) {
    clearLocal();
    return sessionOperation(async () => {
      const result = await api<{ access_token: string; expires_in: number }>(
        "/auth/login",
        { method: "POST", body: json({ email, password }) },
      );
      setToken(result.access_token, result.expires_in);
      try {
        const generation = authGeneration();
        const next = await api<User>("/auth/me");
        if (generation !== authGeneration())
          throw new Error("Session changed during sign in. Please retry.");
        currentUser.current = next;
        setUser(next);
        channel.current?.postMessage("logout");
      } catch (error) {
        setToken(null);
        throw error;
      }
    });
  }
  function logout() {
    channel.current?.postMessage("logout");
    clearLocal();
    const request = sessionOperation(async () => {
      await api("/auth/logout", { method: "POST" });
    });
    void request.catch(() =>
      toast.error(
        "Could not confirm server sign-out. Check your connection before closing this browser.",
      ),
    );
  }
  return (
    <Context.Provider value={{ user, restoring, login, logout }}>
      {children}
    </Context.Provider>
  );
}
export const useSession = () => useContext(Context);
