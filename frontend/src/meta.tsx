import { createContext, ReactNode, useContext } from "react";
import { useData } from "./useData";

export interface Meta {
  academic_year: string;
  pass_pct: number;
  exams: { exam_code: string; name: string; sequence: number }[];
  subjects: { subject_code: string; name: string }[];
  sections: { section_id: string; grade: number; stream: string | null }[];
  assignments: { staff_code: string; section_id: string; subject_code: string; teacher: string | null }[];
}

const Ctx = createContext<Meta | null>(null);

export function MetaProvider({ children }: { children: ReactNode }) {
  const { data } = useData<Meta>("/meta");
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export const useMeta = () => useContext(Ctx);

export const streamOf = (meta: Meta | null, section: string) =>
  meta?.sections.find((s) => s.section_id === section)?.stream ?? "";
