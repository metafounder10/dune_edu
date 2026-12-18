import { createContext, ReactNode, useContext, useEffect, useState } from "react";
import { api, Me, schoolStore, tokenStore } from "./api";

interface AuthState {
  me: Me | null;
  loading: boolean;
  login: (u: string, p: string, school?: string) => Promise<void>;
  platformLogin: (u: string, p: string) => Promise<void>;
  logout: () => void;
  setMe: (m: Me | null) => void;
}

const Ctx = createContext<AuthState>(null as unknown as AuthState);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [me, setMe] = useState<Me | null>(null);
  const [loading, setLoading] = useState(!!tokenStore.get());

  useEffect(() => {
    if (!tokenStore.get()) return;
    api<Me>(tokenStore.isPlatform() ? "/platform/me" : "/me").then(setMe).catch(() => tokenStore.clear()).finally(() => setLoading(false));
  }, []);

  const login = async (username: string, password: string, school?: string) => {
    const r = await api<{ token: string; user: Me }>("/auth/login", { body: { username, password, school: school || null } });
    tokenStore.set(r.token);
    if (school) schoolStore.set(school.trim().toLowerCase());
    setMe(r.user);
  };
  const platformLogin = async (username: string, password: string) => {
    const r = await api<{ token: string; user: Me }>("/platform/login", { body: { username, password } });
    tokenStore.set(r.token, "platform");
    setMe(r.user);
  };
  const logout = () => {
    tokenStore.clear();
    setMe(null);
  };
  return <Ctx.Provider value={{ me, loading, login, platformLogin, logout, setMe }}>{children}</Ctx.Provider>;
}

export const useAuth = () => useContext(Ctx);
