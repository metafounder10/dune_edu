import { createContext, ReactNode, useContext } from "react";
import { setExamNames } from "./api";
import { useData } from "./useData";

export interface Meta {
  academic_year: string;
  pass_pct: number;
  exams: { exam_code: string; name: string; sequence: number }[];
  subjects: { subject_code: string; name: string }[];
  sections: { section_id: string; grade: number; stream: string | null }[];
  assignments: { staff_code: string; section_id: string; subject_code: string; teacher: string | null }[];
  all_exams: { exam_code: string; name: string; sequence: number; max_marks: number }[];
  class_teachers: { section_id: string; staff_code: string; teacher: string | null }[];
  class_of?: string[];
  teachers?: { staff_code: string; name: string; active: boolean }[];
}

const Ctx = createContext<Meta | null>(null);

export function MetaProvider({ children }: { children: ReactNode }) {
  const { data, reload } = useData<Meta>("/meta");
  metaBus.reload = reload;
  if (data?.all_exams) setExamNames(data.all_exams);
  return <Ctx.Provider value={data}>{children}</Ctx.Provider>;
}

export const useMeta = () => useContext(Ctx);

/** Lets a page ask for fresh school details after it changes exams, classes or teachers. */
export const metaBus = { reload: () => {} };

export const streamOf = (meta: Meta | null, section: string) =>
  meta?.sections.find((s) => s.section_id === section)?.stream ?? "";
