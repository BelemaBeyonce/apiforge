import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import { api, json, setToken } from "../../services/api";
import type { User } from "../../types/models";
import { toast } from "sonner";
const Context = createContext<{
  user: User | null;
  login: (email: string, password: string) => Promise<void>;
  logout: () => void;
}>({ user: null, login: async () => {}, logout: () => {} });
export function SessionProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const cache = useQueryClient();
  function logout() {
    setToken(null);
    setUser(null);
    void cache.cancelQueries();
    cache.clear();
  }
  useEffect(() => {
    function expired() {
      setUser(null);
      void cache.cancelQueries();
      cache.clear();
      toast.error("Your session expired. Please sign in again.");
    }
    window.addEventListener("apiforge:expired", expired);
    return () => window.removeEventListener("apiforge:expired", expired);
  }, [cache]);
  async function login(email: string, password: string) {
    logout();
    const result = await api<{ access_token: string; expires_in: number }>(
      "/auth/login",
      { method: "POST", body: json({ email, password }) },
    );
    setToken(result.access_token, result.expires_in);
    try {
      setUser(await api<User>("/auth/me"));
    } catch (error) {
      setToken(null);
      throw error;
    }
  }
  return (
    <Context.Provider value={{ user, login, logout }}>
      {children}
    </Context.Provider>
  );
}
export const useSession = () => useContext(Context);
