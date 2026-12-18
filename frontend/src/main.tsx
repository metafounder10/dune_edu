import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, MemoryRouter, Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import { DEMO } from "./api";
import { AuthProvider, useAuth } from "./auth";
import { DemoBar } from "./components/DemoBar";
import { Layout } from "./components/Layout";
import { Loading } from "./components/ui";
import { MetaProvider } from "./meta";
import AnalyticsPage from "./pages/Analytics";
import AskPage from "./pages/Ask";
import AttendancePage, { RegisterPage } from "./pages/Attendance";
import MarksPage from "./pages/Marks";
import ReportCardPage from "./pages/ReportCard";
import { ClassesPage, ClassView } from "./pages/Classes";
import Home from "./pages/Home";
import Login from "./pages/Login";
import StudentsPage from "./pages/Students";
import SchoolPage from "./pages/School";
import SetupPage from "./pages/Setup";
import FirstPassword from "./pages/FirstPassword";
import { AdminsPage, ChangesPage, PlatformLogin, PlatformSchoolPage, SchoolsPage } from "./pages/Platform";
import StudentView from "./pages/StudentView";
import { UploadDetail, UploadsPage } from "./pages/Uploads";
import "./styles.css";

const Router = DEMO ? MemoryRouter : BrowserRouter;

function App() {
  const { me, loading } = useAuth();
  const loc = useLocation();
  const nav = useNavigate();
  if (loading) return <Loading />;
  if (!me) return <Routes><Route path="/platform" element={<PlatformLogin />} /><Route path="*" element={<Login />} /></Routes>;
  if (me.must_change) return <FirstPassword />;
  if (loc.pathname === "/password") return <FirstPassword change onDone={() => nav("/")} />;
  if (me.role === "superadmin") return (
    <Layout banner={DEMO ? <DemoBar /> : undefined}>
      <Routes>
        <Route path="/" element={<SchoolsPage />} />
        <Route path="/schools/:code" element={<PlatformSchoolPage />} />
        <Route path="/changes" element={<ChangesPage />} />
        <Route path="/admins" element={<AdminsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
  return (
    <MetaProvider key={me.id}>
      <Layout banner={DEMO ? <DemoBar /> : undefined}>
        <Routes>
          <Route path="/" element={<Home />} />
          {me.role !== "parent" && <Route path="/analytics" element={<AnalyticsPage />} />}
          {me.role !== "parent" && <Route path="/classes" element={<ClassesPage />} />}
          {me.role !== "parent" && <Route path="/classes/:id" element={<ClassView />} />}
          {me.role !== "parent" && <Route path="/students" element={<StudentsPage />} />}
          <Route path="/students/:adm" element={<StudentView />} />
          <Route path="/students/:adm/report" element={<ReportCardPage />} />
          {me.role !== "parent" && <Route path="/marks" element={<MarksPage />} />}
          {me.role !== "parent" && <Route path="/attendance" element={<AttendancePage />} />}
          {me.role !== "parent" && <Route path="/attendance/:id" element={<RegisterPage />} />}
          <Route path="/ask" element={<AskPage />} />
          {me.role === "admin" && <Route path="/school" element={<SchoolPage />} />}
          {me.role === "admin" && <Route path="/setup" element={<SetupPage />} />}
          {me.role === "admin" && <Route path="/uploads" element={<UploadsPage />} />}
          {me.role === "admin" && <Route path="/uploads/:id" element={<UploadDetail />} />}
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
    </MetaProvider>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <Router>
      <AuthProvider><App /></AuthProvider>
    </Router>
  </StrictMode>,
);
