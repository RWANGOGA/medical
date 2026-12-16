/**
 * Antimicrobial susceptibility testing (AST) panels per organism group.
 *
 * The lab enters results against the agents it actually tests for that
 * organism, not against the whole formulary. Panels follow the agents WHO
 * GLASS reports for each pathogen plus common CLSI M100 first-tier agents.
 * Screening agents (cefoxitin for MRSA) are included even though they are not
 * prescribed. Any other agent can still be added on the form.
 */

export interface AstPanel {
  group: string;
  agents: string[];
  /** Agents that only apply to urine isolates */
  urineOnly?: string[];
  note?: string;
}

const ENTEROBACTERALES: AstPanel = {
  group: "Enterobacterales",
  agents: [
    "Ampicillin", "Amoxicillin-Clavulanate", "Ceftriaxone", "Ceftazidime", "Cefepime",
    "Piperacillin-tazobactam", "Meropenem", "Imipenem", "Ciprofloxacin", "Gentamicin",
    "Amikacin", "Co-trimoxazole", "Nitrofurantoin", "Fosfomycin", "Colistin",
  ],
  urineOnly: ["Nitrofurantoin", "Fosfomycin"],
  note: "Ceftriaxone or ceftazidime R suggests ESBL. Any carbapenem R flags CRE.",
};

export const AST_PANELS: Record<string, AstPanel> = {
  ecoli: ENTEROBACTERALES,
  kpneumo: ENTEROBACTERALES,
  ecloacae: { ...ENTEROBACTERALES, agents: ENTEROBACTERALES.agents.filter((a) => a !== "Ampicillin" && a !== "Amoxicillin-Clavulanate") },
  styphi: {
    group: "Salmonella Typhi",
    agents: ["Ampicillin", "Chloramphenicol", "Co-trimoxazole", "Ciprofloxacin", "Ceftriaxone", "Azithromycin", "Meropenem"],
    note: "Resistance to ampicillin, chloramphenicol and co-trimoxazole together means MDR typhoid.",
  },
  shigella: {
    group: "Shigella",
    agents: ["Ampicillin", "Co-trimoxazole", "Ciprofloxacin", "Ceftriaxone", "Azithromycin"],
  },
  pseudo: {
    group: "Pseudomonas aeruginosa",
    agents: ["Piperacillin-tazobactam", "Ceftazidime", "Cefepime", "Meropenem", "Imipenem", "Ciprofloxacin", "Gentamicin", "Amikacin", "Colistin"],
  },
  abaumannii: {
    group: "Acinetobacter",
    agents: ["Ceftazidime", "Cefepime", "Meropenem", "Imipenem", "Ciprofloxacin", "Gentamicin", "Amikacin", "Co-trimoxazole", "Tigecycline", "Colistin"],
  },
  smaltophilia: {
    group: "S. maltophilia",
    agents: ["Co-trimoxazole", "Levofloxacin", "Minocycline"],
    note: "Intrinsically resistant to carbapenems; do not report meropenem.",
  },
  saureus: {
    group: "Staphylococcus aureus",
    agents: ["Cefoxitin", "Oxacillin", "Penicillin", "Erythromycin", "Clindamycin", "Co-trimoxazole", "Doxycycline", "Gentamicin", "Ciprofloxacin", "Vancomycin", "Linezolid"],
    note: "Cefoxitin (or oxacillin) R means MRSA. Report clindamycin only after a D-test.",
  },
  efaecium: {
    group: "Enterococcus",
    agents: ["Ampicillin", "Vancomycin", "Linezolid", "Gentamicin", "Nitrofurantoin"],
    urineOnly: ["Nitrofurantoin"],
    note: "Gentamicin here means high-level (synergy) testing.",
  },
  pneumoniae: {
    group: "Streptococcus pneumoniae",
    agents: ["Penicillin", "Ceftriaxone", "Erythromycin", "Co-trimoxazole", "Levofloxacin", "Chloramphenicol", "Vancomycin"],
    note: "Use meningitis breakpoints for penicillin and ceftriaxone in CSF isolates.",
  },
  gonorrhoeae: {
    group: "Neisseria gonorrhoeae",
    agents: ["Ceftriaxone", "Cefixime", "Azithromycin", "Ciprofloxacin", "Spectinomycin", "Penicillin", "Tetracycline"],
  },
};

/** Extra agents labs commonly test that are not in the formulary list. */
export const EXTRA_AST_AGENTS = [
  "Cefoxitin", "Oxacillin", "Penicillin", "Erythromycin", "Imipenem", "Ertapenem", "Cefotaxime",
  "Cefixime", "Chloramphenicol", "Tetracycline", "Minocycline", "Ampicillin-sulbactam", "Ceftazidime-avibactam",
];

export function panelFor(organismId: string, specimen: string): string[] {
  const panel = AST_PANELS[organismId];
  if (!panel) return [];
  const isUrine = specimen.toLowerCase().startsWith("urine");
  return panel.agents.filter((a) => isUrine || !panel.urineOnly?.includes(a));
}

const THIRD_GEN = ["ceftriaxone", "cefotaxime", "ceftazidime"];
const CARBAPENEMS = ["meropenem", "imipenem", "ertapenem"];
const ENTERO = ["ecoli", "kpneumo", "ecloacae", "styphi", "shigella"];

/** Resistance phenotypes the saved result will trigger, shown before saving. */
export function phenotypeFlags(organismId: string, results: Record<string, string>): { tone: "danger" | "warning"; text: string }[] {
  const r = (list: string[]) => Object.entries(results).some(([d, v]) => v === "R" && list.includes(d.toLowerCase()));
  const flags: { tone: "danger" | "warning"; text: string }[] = [];
  if (ENTERO.includes(organismId) && r(CARBAPENEMS)) {
    flags.push({ tone: "danger", text: "Carbapenem-resistant (CRE). This raises a CRE alert. Isolate the patient and inform infection prevention." });
  }
  if (ENTERO.includes(organismId) && r(THIRD_GEN)) {
    flags.push({ tone: "warning", text: "Third-generation cephalosporin resistant (probable ESBL)." });
  }
  if (organismId === "saureus" && r(["cefoxitin", "oxacillin", "cloxacillin", "methicillin"])) {
    flags.push({ tone: "danger", text: "MRSA. Beta-lactams other than anti-MRSA agents will not work." });
  }
  if (organismId === "efaecium" && r(["vancomycin"])) {
    flags.push({ tone: "danger", text: "Vancomycin-resistant Enterococcus (VRE)." });
  }
  return flags;
}
