import type { PatientRecord } from "../../services/api";

const THIRD_GEN = ["ceftriaxone", "cefotaxime", "ceftazidime"];
const CARBAPENEMS = ["meropenem", "imipenem", "ertapenem"];
const ENTERO = ["ecoli", "kpneumo", "ecloacae", "styphi", "shigella"];

export interface CdsInputs {
  organism: string;
  site: string;
  allergy: boolean;
  pregnant: boolean;
  renal: boolean;
  severe: boolean;
  esbl: boolean;
  carbapenemase: boolean;
  mrsa: boolean;
  results: Record<string, "S" | "I" | "R">;
  specimen: string;
}

export function siteKey(text: string): string {
  const site = (text || "").toLowerCase();
  if (site.includes("pyelo") || site.includes("kidney")) return "pyelonephritis";
  if (site.includes("urin")) return "urinary";
  if (site.includes("blood") || site.includes("sepsis") || site.includes("bacter")) return "blood";
  if (site.includes("resp") || site.includes("lung") || site.includes("pneum")) return "respiratory";
  if (site.includes("skin") || site.includes("wound") || site.includes("soft")) return "skin";
  if (site.includes("abdom")) return "intra-abdominal";
  if (site.includes("cns") || site.includes("mening")) return "cns";
  return "";
}

/** Derive CDS inputs from the patient record and its latest isolate. */
export function inputsFromRecord(record: PatientRecord): CdsInputs {
  const p = record.patient;
  const lab: any = record.labs[0];
  const sus: Record<string, string> = lab?.susceptibility ?? {};
  const isR = (drugs: string[]) => Object.entries(sus).some(([d, v]) => v === "R" && drugs.includes(d.toLowerCase()));
  const entero = ENTERO.includes(lab?.organism_id ?? "");
  const results: Record<string, "S" | "I" | "R"> = {};
  for (const [d, v] of Object.entries(sus)) if (v === "S" || v === "I" || v === "R") results[d] = v;
  return {
    organism: lab?.organism_id ?? "",
    site: siteKey(p.infection_site || lab?.specimen || ""),
    allergy: (p.allergies ?? []).some((a: string) => /penicillin|beta|amoxi|ampi/i.test(a)),
    pregnant: (p.pregnancy_status || "").toLowerCase() === "pregnant",
    renal: !/normal/i.test(p.renal_function || "Normal"),
    severe: false,
    esbl: entero && isR(THIRD_GEN),
    carbapenemase: entero && isR(CARBAPENEMS),
    mrsa: lab?.organism_id === "saureus" && isR(["oxacillin", "cefoxitin", "cloxacillin", "methicillin"]),
    results,
    specimen: lab?.specimen ?? "",
  };
}
