export type Role = "admin" | "teacher" | "parent" | "superadmin";

export interface Me {
  id: number;
  username: string;
  name: string;
  role: Role;
  title: string | null;
  school: string;
  school_code?: string;
  must_change?: boolean;
  assignments?: { staff_code: string; section_id: string; subject_code: string }[];
  children?: string[];
  class_of?: string[];
}

const TOKEN = "dune_edu_token";
const KIND = "dune_edu_kind";   // "platform" for a metadatum super admin's sign-in
const SCHOOL = "dune_edu_school";

export const DEMO = import.meta.env.VITE_DEMO === "1";

let memToken: string | null = DEMO ? "principal" : null;
const safe = <T,>(f: () => T, fallback: T) => { try { return f(); } catch { return fallback; } };
let memKind: string | null = null;
export const tokenStore = {
  get: () => (DEMO ? memToken : safe(() => localStorage.getItem(TOKEN), null)),
  set: (t: string, kind: "school" | "platform" = "school") => {
    memToken = t; memKind = kind;
    if (!DEMO) safe(() => { localStorage.setItem(TOKEN, t); localStorage.setItem(KIND, kind); }, undefined);
  },
  clear: () => { memToken = null; memKind = null; if (!DEMO) safe(() => { localStorage.removeItem(TOKEN); localStorage.removeItem(KIND); }, undefined); },
  isPlatform: () => (DEMO ? memKind : safe(() => localStorage.getItem(KIND), null)) === "platform",
};

/** The school code typed at sign-in, kept on this phone or computer so it is asked only once. */
export const schoolStore = {
  get: () => (DEMO ? "" : safe(() => localStorage.getItem(SCHOOL) ?? "", "")),
  set: (c: string) => { if (!DEMO) safe(() => localStorage.setItem(SCHOOL, c), undefined); },
};

export class ApiError extends Error {
  constructor(public status: number, message: string, public detail?: any) {
    super(message);
  }
}

export async function api<T = any>(path: string, opts: { method?: string; body?: any } = {}): Promise<T> {
  if (DEMO) {
    const { demoApi } = await import("./demo/mock");
    return demoApi(path, { method: opts.method ?? (opts.body ? "POST" : "GET"), body: opts.body }) as Promise<T>;
  }
  const form = typeof FormData !== "undefined" && opts.body instanceof FormData;
  const headers: Record<string, string> = form ? {} : { "Content-Type": "application/json" };
  const t = tokenStore.get();
  if (t) headers.Authorization = `Bearer ${t}`;
  const r = await fetch(`/api${path}`, {
    method: opts.method ?? (opts.body ? "POST" : "GET"),
    headers,
    body: form ? opts.body : opts.body ? JSON.stringify(opts.body) : undefined,
  });
  if (r.status === 401 && path !== "/auth/login" && path !== "/platform/login") {
    const platform = tokenStore.isPlatform();
    tokenStore.clear();
    window.location.href = platform ? "/platform" : "/login";
  }
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new ApiError(r.status, typeof data.detail === "string" ? data.detail : data.detail?.message ?? "Something went wrong", data.detail);
  return data as T;
}

const EXAM_NAMES: Record<string, string> = { UNIT_1: "Unit Test 1", QUARTERLY: "Quarterly", UNIT_2: "Unit Test 2",
  HALF_YEARLY: "Half-Yearly", PRE_BOARD_1: "Pre-Board 1", PRE_BOARD_2: "Pre-Board 2" };
export const setExamNames = (xs: { exam_code: string; name: string }[]) => xs.forEach((x) => { EXAM_NAMES[x.exam_code] = x.name; });
export const examName = (code?: string | null) => EXAM_NAMES[code ?? ""] ?? code ?? "";

/** Today's date in the school's time zone, as YYYY-MM-DD. */
export const todayIso = () => new Date(Date.now() + 5.5 * 3600e3).toISOString().slice(0, 10);
export const fmtDay = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Date(iso + "T12:00:00Z").toLocaleDateString("en-IN", { ...opts, timeZone: "UTC" });

export const fmtPct = (v: number | null | undefined, digits = 1) =>
  v === null || v === undefined ? "–" : `${Number(v).toFixed(digits)}%`;

export const riskLabel = (r: string) =>
  ({ below_pass: "Below pass", big_drop: "Big drop", absent_latest: "Absent" } as Record<string, string>)[r] ?? r;
