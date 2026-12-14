import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { api, Me, tokenStore } from "./api";

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (u: string, p: string) => Promise<void>;
  logout: () => void;
  setMe: (m: Me | null) => void;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  useEffect(() => {
    if (!tokenStore.get()) return;
    api<Me>("/me").then(setMe).catch(() => tokenStore.clear()).finally(() => setLoading(false));
  }, []);

  const login = async (username: string, password: string) => {
    const r = await api<{ token: string; user: Me }>("/auth/login", { body: { username, password } });
    tokenStore.set(r.token);
    setMe(r.user);
  };
  const logout = () => {
    tokenStore.clear();
    setMe(null);
  };
  return <Ctx.Provider value={{ me, loading, login, logout, setMe }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
