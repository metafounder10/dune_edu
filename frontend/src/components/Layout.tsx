import { ReactNode } from "react";
import { NavLink, useNavigate } from "react-router-dom";
import { useAuth } from "../auth";
import { Initials } from "./ui";

const I = {
  home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  classes: "M4 5h7v6H4zM13 5h7v6h-7zM4 13h7v6H4zM13 13h7v6h-7z",
  students: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zm-7 9a7 7 0 0 1 14 0",
  ask: "M4 5h16v11H8l-4 4z",
  uploads: "M12 3v12m0-12-4 4m4-4 4 4M4 17v3h16v-3",
  analytics: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  school: "M3 9 12 4l9 5M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 20h18",
  logout: "M15 4h4v16h-4M10 8l-4 4 4 4M6 12h10",
  key: "M14 10a4 4 0 1 0-3.9 4H11v2h2v2h3v-3l-2.1-2.1A4 4 0 0 0 14 10z",
  marks: "M4 20h4l10-10-4-4L4 16zM13 7l4 4",
  attendance: "M4 5h16v15H4zM4 9h16M8 3v4M16 3v4M8 14l2.5 2.5L16 12",
  setup: "M9 4h6v3H9zM6 6H5v15h14V6h-1M8.5 12l2 2 4-4M8.5 17h7",
  log: "M5 4h11l3 3v13H5zM8 9h8M8 13h8M8 17h5",
  shield: "M12 3 4 6v6c0 4.5 3.4 8 8 9 4.6-1 8-4.5 8-9V6z",
};

function Icon({ d }: { d: string }) {
  return (
    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8"
      strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
  );
}

export function Layout({ children, banner }: { children: ReactNode; banner?: ReactNode }) {
  const { me, logout } = useAuth();
  const nav = useNavigate();
  if (!me) return null;
  const out = () => { const platform = me.role === "superadmin"; logout(); if (platform) nav("/platform"); };
  const links: { to: string; label: string; icon: string; end?: boolean }[] = me.role === "superadmin" ? [
    { to: "/", label: "Schools", icon: I.school, end: true },
    { to: "/changes", label: "Change log", icon: I.log },
    { to: "/admins", label: "Super admins", icon: I.shield },
  ] : [
    { to: "/", label: me.role === "parent" ? "My ward" : "Home", icon: I.home, end: true },
  ];
  if (me.role === "superadmin") { /* the console has no school pages */ } else if (me.role !== "parent") {
    links.push({ to: "/analytics", label: "Analytics", icon: I.analytics });
    links.push({ to: "/classes", label: "Classes", icon: I.classes });
    links.push({ to: "/students", label: "Students", icon: I.students });
    links.push({ to: "/marks", label: "Enter marks", icon: I.marks });
    links.push({ to: "/attendance", label: "Attendance", icon: I.attendance });
  }
  if (me.role !== "superadmin") links.push({ to: "/ask", label: "Ask Dune", icon: I.ask });
  if (me.role === "admin") {
    links.push({ to: "/school", label: "School", icon: I.school });
    links.push({ to: "/setup", label: "Set up", icon: I.setup });
    links.push({ to: "/uploads", label: "Excel upload", icon: I.uploads });
  }
  return (
    <>
      {banner}
      <div className="shell">
        <aside className="side">
          <div className="brand">
            <span className="brand-mark">
              <svg width="22" height="22" viewBox="0 0 32 32"><path d="M3 22c5-7 9-7 13-3s6 2 13-3" stroke="#ffffff" strokeWidth="3" fill="none" strokeLinecap="round" /></svg>
            </span>
            <span><b>Dune Edu</b><small>{me.school}</small></span>
          </div>
          <div className="nav-label">Menu</div>
          <nav className="nav">
            {links.map((l) => (
              <NavLink key={l.to} to={l.to} end={l.end}><Icon d={l.icon} />{l.label}</NavLink>
            ))}
          </nav>
          <div className="side-foot">
            <Initials name={me.name} />
            <span className="who"><b>{me.name}</b><small>{me.title}</small></span>
            <button className="icon-btn" title="Change password" aria-label="Change password" onClick={() => nav("/password")}><Icon d={I.key} /></button>
            <button className="icon-btn" title="Sign out" aria-label="Sign out" onClick={out}><Icon d={I.logout} /></button>
          </div>
        </aside>
        <main className="main">{children}</main>
      </div>
    </>
  );
}
