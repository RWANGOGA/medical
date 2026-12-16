import type { Ionicons } from "@expo/vector-icons";

/**
 * Single source of truth for app navigation.
 *
 * The desktop sidebar renders every destination the user may open, grouped by
 * section; the phone bottom bar renders the destinations flagged `primary`
 * plus "More" (the account page lists the rest). Nothing else in the app
 * should hard-code a list of navigation links.
 */

export type Role = "public" | "student" | "clinician" | "lab" | "pending" | "admin";

export interface NavItem {
  key: string;
  label: string;
  /** i18n key; falls back to label */
  i18n?: string;
  icon: keyof typeof Ionicons.glyphMap;
  route: string;
  section: "Clinical" | "Surveillance" | "Reference" | "Administration";
  roles: Role[];
  /** Shown in the phone bottom bar (max 4 per role) */
  primary?: Role[];
  /** Routes that should also highlight this item */
  match?: string[];
}

const CLINICAL: Role[] = ["clinician", "lab", "admin"];
const EVERYONE: Role[] = ["public", "student", "clinician", "lab", "pending", "admin"];

export const NAV_ITEMS: NavItem[] = [
  { key: "home", label: "Home", i18n: "nav.home", icon: "home-outline", route: "/", section: "Clinical",
    roles: EVERYONE, primary: EVERYONE },
  { key: "patients", label: "Patients", i18n: "nav.patients", icon: "people-outline", route: "/patients",
    section: "Clinical", roles: CLINICAL, primary: ["clinician", "admin"],
    match: ["/patient/", "/add-patient"] },
  { key: "lab", label: "Lab results", icon: "flask-outline", route: "/add-lab-result", section: "Clinical",
    roles: CLINICAL, primary: ["lab"] },
  { key: "cds", label: "Decision support", icon: "medkit-outline", route: "/cds", section: "Clinical",
    roles: ["student", "clinician", "lab", "admin"], primary: ["student"] },
  { key: "chat", label: "Clinical discussion", icon: "chatbubbles-outline", route: "/chat", section: "Clinical",
    roles: CLINICAL },

  { key: "resistance", label: "Resistance", i18n: "nav.resistance", icon: "pulse-outline", route: "/resistance",
    section: "Surveillance", roles: EVERYONE, primary: EVERYONE },
  { key: "consumption", label: "Consumption", i18n: "nav.consumption", icon: "bar-chart-outline",
    route: "/consumption", section: "Surveillance", roles: EVERYONE, match: ["/record-use"] },
  { key: "reports", label: "Stewardship report", icon: "document-text-outline", route: "/reports",
    section: "Surveillance", roles: CLINICAL },

  { key: "guidelines", label: "Guidelines", i18n: "nav.guidelines", icon: "book-outline", route: "/guidelines",
    section: "Reference", roles: EVERYONE, primary: ["public", "student", "lab", "pending"] },
  { key: "search", label: "Search", i18n: "nav.search", icon: "search-outline", route: "/search",
    section: "Reference", roles: EVERYONE },
  { key: "publications", label: "Publications", i18n: "nav.publications", icon: "newspaper-outline",
    route: "/publications", section: "Reference", roles: EVERYONE },

  { key: "staff", label: "Staff & approvals", icon: "id-card-outline", route: "/staff", section: "Administration",
    roles: ["admin"] },
  { key: "facilities", label: "Facilities", icon: "business-outline", route: "/facilities", section: "Administration",
    roles: ["admin"] },
  { key: "protocols", label: "Treatment protocols", icon: "git-branch-outline", route: "/protocols", section: "Administration",
    roles: ["admin"] },
  { key: "audit", label: "Activity log", icon: "list-outline", route: "/audit", section: "Administration",
    roles: ["clinician", "admin"] },
];

export const SECTIONS: NavItem["section"][] = ["Clinical", "Surveillance", "Reference", "Administration"];

interface RoleUser {
  role?: string;
  approval_status?: string;
}

/** Map an account to the navigation role that decides what it may open. */
export function navRole(user: RoleUser | null | undefined): Role {
  if (!user) return "public";
  if (user.role === "admin") return "admin";
  if (user.role === "student") return "student";
  if ((user.approval_status ?? "approved") !== "approved") return "pending";
  if (user.role === "lab_attendant") return "lab";
  return "clinician";
}

export function itemsFor(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => item.roles.includes(role));
}

export function primaryFor(role: Role): NavItem[] {
  return NAV_ITEMS.filter((item) => item.primary?.includes(role)).slice(0, 4);
}

export function isActive(item: NavItem, pathname: string): boolean {
  const path = pathname.replace(/^\/medical/, "") || "/";
  if (item.route === "/") return path === "/" || path === "/index";
  if (path === item.route || path.startsWith(item.route + "/")) return true;
  return (item.match ?? []).some((m) => path.startsWith(m));
}

/** Routes that need a verified clinical account. */
export const CLINICAL_ROUTES = ["patients", "patient", "add-patient", "add-lab-result", "record-use", "chat", "reports", "audit"];
/** Routes that need any signed-in account. */
export const SIGNED_IN_ROUTES = ["cds", "profile", "staff", "facilities", "protocols"];
/** Routes only administrators may open. */
export const ADMIN_ROUTES = ["staff", "facilities", "protocols"];

export const ROLE_LABEL: Record<string, string> = {
  doctor: "Doctor",
  nurse: "Nurse",
  pharmacist: "Pharmacist",
  lab_attendant: "Laboratory",
  student: "Student",
  admin: "Administrator",
};
