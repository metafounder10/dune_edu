export type Role = "admin" | "teacher" | "parent";

export interface Me {
  id: number;
  username: string;
  name: string;
  role: Role;
  title: string | null;
  school: string;
  assignments?: { staff_code: string; section_id: string; subject_code: string }[];
  children?: string[];
}

const TOKEN = "dune_edu_token";

export const DEMO = import.meta.env.VITE_DEMO === "1";

let memToken: string | null = DEMO ? "principal" : null;
const safe = <T,>(f: () => T, fallback: T) => { try { return f(); } catch { return fallback; } };
export const tokenStore = {
  get: () => (DEMO ? memToken : safe(() => localStorage.getItem(TOKEN), null)),
  set: (t: string) => { memToken = t; if (!DEMO) safe(() => localStorage.setItem(TOKEN, t), undefined); },
  clear: () => { memToken = null; if (!DEMO) safe(() => localStorage.removeItem(TOKEN), undefined); },
};

export class ApiError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  if (DEMO) {
    const { demoApi } = await import("./demo/mock");
    return demoApi(path, { method: opts.method ?? (opts.body ? "POST" : "GET"), body: opts.body }) as Promise<T>;
  }
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const t = tokenStore.get();
  if (t) headers.Authorization = `Bearer ${t}`;
  const r = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers,
    body: opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && path !== "/auth/login") {
    tokenStore.clear();
    window.location.href = "/login";
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, typeof data.detail === "string" ? data.detail : "Something went wrong");
  return data as T;
}

export const examName = (code?: string | null) =>
  ({ UNIT_1: "Unit Test 1", QUARTERLY: "Quarterly", UNIT_2: "Unit Test 2", HALF_YEARLY: "Half-Yearly",
     PRE_BOARD_1: "Pre-Board 1", PRE_BOARD_2: "Pre-Board 2" } as Record<string, string>)[code ?? ""] ?? code ?? "";

export const fmtPct = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "–" : `${Number(v).toFixed(digits)}%`;

export const riskLabel = (r: string) =>
  ({ below_pass: "Below pass", big_drop: "Big drop", absent_latest: "Absent" } as Record<string, string>)[r] ?? r;
