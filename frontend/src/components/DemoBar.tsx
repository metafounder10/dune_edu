import { useNavigate } from "react-router-dom";
import { useAuth } from "../auth";

const PEOPLE = [
  { u: "principal", label: "Principal" },
  { u: "correspondent", label: "Correspondent" },
  { u: "ganesh", label: "Maths teacher" },
  { u: "kalaiselvi", label: "Botany & Zoology teacher" },
  { u: "parent1", label: "Parent of twins" },
  { u: "parent2", label: "Parent (12-B)" },
];

export function DemoBar() {
  const { me, login, platformLogin } = useAuth();
  const nav = useNavigate();
  return (
    <div className="demo-bar">
      <span><b>Preview</b> · made-up school data · view as:</span>
      {PEOPLE.map((p) => (
        <button key={p.u} className={me?.username === p.u && me.role !== "superadmin" ? "on" : ""}
          onClick={async () => { await login(p.u, "demo123"); nav("/"); }}>{p.label}</button>
      ))}
      <button className={me?.role === "superadmin" ? "on" : ""}
        onClick={async () => { await platformLogin("metadatum", "demo123"); nav("/"); }}>Super admin (metadatum)</button>
    </div>
  );
}
