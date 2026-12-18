// Preview mode: metadatum's super admin console worked out in the browser. The sample school's sign-ins are the
// real preview list; a second made-up school shows how several schools sit on one install. Like the live app,
// a super admin sign-in is refused by every screen that reads students, marks or attendance.
import { ApiError } from "../api";

type Dict = Record<string, any>;
export const HOME = "demo-school";
const now = () => new Date().toISOString();
const ago = (days: number, h = 10) => { const d = new Date(); d.setDate(d.getDate() - days); d.setHours(h, 12, 0, 0); return d.toISOString(); };
const tempPassword = () => `${["mango", "river", "lotus", "tiger", "cloud", "pearl", "maple", "coral"][Math.floor(Math.random() * 8)]}-${1000 + Math.floor(Math.random() * 9000)}`;
const CODE_RE = /^[a-z0-9][a-z0-9-]{2,31}$/;

const ACTIONS: Record<string, string> = {
  "school.created": "Added the school", "school.renamed": "Renamed the school",
  "school.off": "Switched the school's sign-ins off", "school.on": "Switched the school's sign-ins back on",
  "signin.added": "Added a sign-in", "signin.edited": "Changed a sign-in's name or title",
  "signin.off": "Switched a sign-in off", "signin.on": "Switched a sign-in back on",
  "signin.reset": "Gave a new temporary password", "signin.imported": "Made sign-ins from a list",
  "child.linked": "Linked a child to a parent", "child.unlinked": "Removed a child from a parent",
  "superadmin.added": "Added a super admin", "superadmin.off": "Switched a super admin off",
  "superadmin.on": "Switched a super admin back on", "superadmin.reset": "Gave a super admin a new temporary password",
};

interface School { code: string; name: string; active: boolean; created_at: string; created_by: string; list?: Dict[] }
let schools: School[] | null = null;
const admins: Dict[] = [{ id: 1, username: "metadatum", name: "metadatum super admin", active: true, must_change: false, last_login_at: ago(1) }];
const log: Dict[] = [];
let nextLog = 1;
let platform = false;

export const platformSession = () => platform;
export const endPlatform = () => { platform = false; };
export const who = (u: Dict) => `${u.name} (${u.username})`;

/** Adds a line to the preview's change log, for the school screens and the console alike. */
export function record(actor: string, action: string, tenant: string | null, target: string | null, detail: string | null = null, kind = "school") {
  log.unshift({ id: nextLog++, at: now(), actor_kind: kind, actor, school: tenant, action, target, detail });
}

const ME = (a: Dict) => ({ id: a.id, username: a.username, name: a.name, role: "superadmin", title: "metadatum super admin",
  school: "metadatum console", school_code: null, must_change: false });

export function initPlatform(homeName: string) {
  if (schools) return schools;
  const gv = [
    ["Mrs. R. Kalaivani", "Principal", "principal"], ["Mr. S. Arumugam", "Correspondent", "correspondent"],
  ].map(([name, title, username], i) => ({ id: 9001 + i, username, name, role: "admin", title, active: true, must_change: false, phone: null, children: null, last_login_at: ago(2 + i) }));
  ["Mr. K. Senthil", "Ms. P. Divya", "Mr. A. Rahman"].forEach((name, i) =>
    gv.push({ id: 9010 + i, username: `t10${i + 1}`, name, role: "teacher", title: "Teacher", active: true, must_change: i === 2, phone: null, children: null, last_login_at: i === 2 ? null : ago(1 + i) } as any));
  ["9840012345", "9940023456", "8870034567"].forEach((m, i) =>
    gv.push({ id: 9020 + i, username: m, name: ["Mr. V. Prakash", "Mrs. L. Saranya", "Mr. N. Kumar"][i], role: "parent", title: "Parent", active: i !== 2, must_change: false, phone: m, children: i === 1 ? 2 : 1, last_login_at: ago(3) } as any));
  schools = [
    { code: HOME, name: homeName, active: true, created_at: ago(30), created_by: "install command" },
    { code: "green-valley", name: "Green Valley Higher Secondary School (made up)", active: true, created_at: ago(6), created_by: who(admins[0]), list: gv },
  ];
  const rows: [number, string, string, string, string | null, string | null][] = [
    [30, "install command", "school.created", HOME, homeName, "First principal sign-in made on the install machine"],
    [6, who(admins[0]), "school.created", "green-valley", "Green Valley Higher Secondary School (made up) (green-valley)", "Sign-ins made for Mrs. R. Kalaivani (principal), Mr. S. Arumugam (correspondent)"],
    [5, "Mrs. R. Kalaivani (principal)", "signin.imported", "green-valley", null, "3 teacher sign-ins from the staff list"],
    [3, "Mrs. R. Kalaivani (principal)", "signin.off", "green-valley", "Mr. N. Kumar (8870034567)", null],
  ];
  for (const [d, actor, action, sch, target, detail] of rows)
    log.push({ id: nextLog++, at: ago(d), actor_kind: actor === "install command" ? "system" : actor.startsWith("metadatum") ? "platform" : "school", actor, school: sch, action, target, detail });
  log.sort((a, b) => b.at.localeCompare(a.at));
  return schools;
}

export function changes(tenant: string | null, limit = 200) {
  const names = Object.fromEntries((schools ?? []).map((s) => [s.code, s.name]));
  return log.filter((r) => !tenant || r.school === tenant).slice(0, limit)
    .map((r) => ({ ...r, school_name: names[r.school ?? ""] ?? null, what: ACTIONS[r.action] ?? r.action }));
}

export const schoolOff = (code: string) => (schools ?? []).some((s) => s.code === code && !s.active);

/** The console's routes. `home` gives the sample school's own sign-in list. */
export function platformApi(path: string, opts: { method?: string; body?: any }, home: () => Dict[], homeName: string): any {
  const all = initPlatform(homeName);
  const method = opts.method ?? "GET";
  const body = opts.body ?? {};
  const [base, query = ""] = path.split("?");
  const q = new URLSearchParams(query);
  if (base === "/platform/login") {
    const a = admins.find((x) => x.username === String(body.username ?? "").trim().toLowerCase());
    if (!a || body.password !== "demo123") throw new ApiError(401, "Wrong username or password");
    if (!a.active) throw new ApiError(401, "This super admin sign-in is switched off");
    platform = true;
    a.last_login_at = now();
    return { token: `platform:${a.username}`, user: ME(a) };
  }
  if (!platform) throw new ApiError(403, "This screen is for metadatum super admins");
  const me = admins[0];
  const actor = who(me);
  if (base === "/platform/me") return ME(me);
  if (base === "/platform/me/password") {
    if (String(body.new ?? "").length < 10) throw new ApiError(422, "Use at least 10 characters");
    return { ok: true, token: `platform:${me.username}`, note: "The preview keeps demo123 so the sample sign-ins keep working." };
  }
  const listOf = (s: School) => (s.code === HOME ? home() : s.list!);
  const out = (s: School) => {
    const counts: Dict = { admin: 0, teacher: 0, parent: 0, off: 0 };
    let last: string | null = null;
    for (const u of listOf(s)) {
      if (u.active) counts[u.role] = (counts[u.role] ?? 0) + 1; else counts.off += 1;
      if (u.last_login_at && (!last || u.last_login_at > last)) last = u.last_login_at;
    }
    return { code: s.code, name: s.name, active: s.active, created_at: s.created_at, created_by: s.created_by, signins: counts, last_sign_in: last };
  };
  const find = (code: string) => { const s = all.find((x) => x.code === code); if (!s) throw new ApiError(404, "School not found"); return s; };
  const signinOut = (u: Dict) => ({ id: u.id, username: u.username, name: u.name, role: u.role, title: u.title, active: u.active,
    must_change: !!u.must_change, phone: u.phone ?? null, children: u.role === "parent" ? (typeof u.children === "number" ? u.children : (u.children ?? []).length) : null,
    last_login_at: u.last_login_at ?? null });
  const slip = (u: Dict, s: School, pw: string) => ({ name: u.name, title: u.title, username: u.username, password: pw, school: s.name, school_code: s.code });
  const freeName = (list: Dict[], base: string) => { let n = base, i = 1; while (list.some((u) => u.username === n)) n = `${base}-${++i}`; return n; };
  const nextId = () => Math.max(...all.flatMap((s) => listOf(s).map((u) => u.id))) + 1;
  const addAdmin = (s: School, name: string, title: string, base: string) => {
    const list = listOf(s);
    const u = { id: nextId(), username: freeName(list, base), name: name.trim().replace(/\s+/g, " "), role: "admin", title,
      staff_code: null, phone: null, active: true, must_change: true, last_login_at: null };
    list.push(u);
    return u;
  };

  if (base === "/platform/schools" && method === "GET") return [...all].sort((a, b) => a.name.localeCompare(b.name)).map(out);
  if (base === "/platform/schools" && method === "POST") {
    const code = String(body.code ?? "").trim().toLowerCase();
    if (!CODE_RE.test(code)) throw new ApiError(422, "School code needs 3 to 32 small letters, digits or dashes, like sunrise-vellore");
    const name = String(body.name ?? "").trim().replace(/\s+/g, " ");
    if (!name) throw new ApiError(422, "School name is required");
    if (!String(body.principal_name ?? "").trim()) throw new ApiError(422, "The principal's name is required");
    if (all.some((s) => s.code === code)) throw new ApiError(409, `The code ${code} is already used by another school`);
    const s: School = { code, name, active: true, created_at: now(), created_by: actor, list: [] };
    all.push(s);
    const slips = [];
    const p = addAdmin(s, body.principal_name, "Principal", "principal");
    slips.push(slip(p, s, tempPassword()));
    if (String(body.correspondent_name ?? "").trim()) {
      const c = addAdmin(s, body.correspondent_name, "Correspondent", "correspondent");
      slips.push(slip(c, s, tempPassword()));
    }
    record(actor, "school.created", code, `${name} (${code})`, "Sign-ins made for " + slips.map((x) => `${x.name} (${x.username})`).join(", "), "platform");
    return { school: out(s), slips, note: "In the preview the new school's sign-ins can't be used; the live app signs them in with the school code." };
  }
  const sp = base.match(/^\/platform\/schools\/([^/]+)$/);
  if (sp && method === "PATCH") {
    const s = find(sp[1]);
    if (body.name !== undefined && String(body.name).trim() && body.name.trim() !== s.name) {
      record(actor, "school.renamed", s.code, s.name, `Now ${body.name.trim()}`, "platform");
      s.name = body.name.trim();
    }
    if (body.active !== undefined && !!body.active !== s.active) {
      s.active = !!body.active;
      record(actor, s.active ? "school.on" : "school.off", s.code, s.name, null, "platform");
    }
    return out(s);
  }
  const ss = base.match(/^\/platform\/schools\/([^/]+)\/signins(?:\/(\d+)(?:\/(reset-password))?)?$/);
  if (ss) {
    const s = find(ss[1]);
    const list = listOf(s);
    if (!ss[2] && method === "GET") {
      const order: Dict = { admin: 0, teacher: 1, parent: 2 };
      return { school: out(s), signins: [...list].sort((a, b) => (order[a.role] ?? 3) - (order[b.role] ?? 3) || a.name.localeCompare(b.name)).map(signinOut) };
    }
    if (!ss[2] && method === "POST") {
      if (!String(body.name ?? "").trim()) throw new ApiError(422, "Name is required");
      const title = String(body.title || "Principal").trim();
      const u = addAdmin(s, body.name, title, title.toLowerCase().replace(/[^a-z]/g, "") || "admin");
      record(actor, "signin.added", s.code, who(u), title, "platform");
      return { signin: signinOut(u), slip: slip(u, s, tempPassword()) };
    }
    const u = list.find((x) => x.id === Number(ss[2]));
    if (!u) throw new ApiError(404, "Sign-in not found");
    if (!ss[3] && method === "PATCH") {
      if (body.active === false && u.role === "admin" && u.active && !list.some((x) => x !== u && x.role === "admin" && x.active))
        throw new ApiError(409, "This is the school's last principal or correspondent sign-in. Add another first, or switch the whole school off instead");
      if (!!body.active !== u.active) {
        u.active = !!body.active;
        record(actor, u.active ? "signin.on" : "signin.off", s.code, who(u), null, "platform");
      }
      return signinOut(u);
    }
    if (ss[3] && method === "POST") {
      if (u.role !== "admin") throw new ApiError(409, "Teachers and parents get a new password from their school office");
      u.active = true; u.must_change = true;
      record(actor, "signin.reset", s.code, who(u), null, "platform");
      return { slip: slip(u, s, tempPassword()) };
    }
  }
  if (base === "/platform/audit") return changes(q.get("school"), Math.min(Number(q.get("limit") || 200), 500));
  if (base === "/platform/admins" && method === "GET") return admins.map((a) => ({ ...a }));
  if (base === "/platform/admins" && method === "POST") {
    const name = String(body.name ?? "").trim();
    const username = String(body.username ?? "").trim().toLowerCase();
    if (!name) throw new ApiError(422, "Name is required");
    if (!/^[a-z0-9._-]{3,32}$/.test(username)) throw new ApiError(422, "Username needs 3 to 32 letters, digits, dots, dashes or underscores");
    if (admins.some((a) => a.username === username)) throw new ApiError(409, `The username ${username} is taken`);
    const a = { id: Math.max(...admins.map((x) => x.id)) + 1, username, name, active: true, must_change: true, last_login_at: null };
    admins.push(a);
    record(actor, "superadmin.added", null, who(a), null, "platform");
    return { admin: a, temporary_password: tempPassword() };
  }
  const pa = base.match(/^\/platform\/admins\/(\d+)(\/reset-password)?$/);
  if (pa) {
    const a = admins.find((x) => x.id === Number(pa[1]));
    if (!a) throw new ApiError(404, "Super admin not found");
    if (a === me) throw new ApiError(409, pa[2] ? "Change your own password from your name at the top" : "You can't switch off your own sign-in");
    if (pa[2]) { a.must_change = true; a.active = true; record(actor, "superadmin.reset", null, who(a), null, "platform"); return { username: a.username, temporary_password: tempPassword() }; }
    if (!!body.active !== a.active) { a.active = !!body.active; record(actor, a.active ? "superadmin.on" : "superadmin.off", null, who(a), null, "platform"); }
    return { ...a };
  }
  throw new ApiError(404, "Not available in the preview");
}
