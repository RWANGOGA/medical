/**
 * Clinical design tokens for the Antimicrobial Stewardship Platform.
 * Palettes are defined for light and dark mode and consumed via useTheme().
 */

export interface Palette {
  background: string;
  surface: string;
  surfaceAlt: string;
  text: string;
  subtext: string;
  border: string;
  primary: string;
  primarySoft: string;
  onPrimary: string;
  access: string;
  watch: string;
  reserve: string;
  dangerSoft: string;
  /** Semantic status colours (text/icon) and their soft backgrounds. */
  success: string;
  successSoft: string;
  warning: string;
  warningSoft: string;
  danger: string;
  info: string;
  infoSoft: string;
  /** Navigation chrome. */
  sidebar: string;
  sidebarText: string;
  sidebarActive: string;
}

export const PALETTES: Record<"light" | "dark", Palette> = {
  light: {
    background: "#F8FAFC",   // Slate 50
    surface: "#FFFFFF",
    surfaceAlt: "#F1F5F9",   // Slate 100
    text: "#0F172A",         // Slate 900
    subtext: "#64748B",      // Slate 500
    border: "#E2E8F0",       // Slate 200
    primary: "#0369A1",      // Clinical blue (Sky 700, AA on white)
    primarySoft: "#E0F2FE",  // Sky 100
    onPrimary: "#FFFFFF",
    access: "#047857",       // AWaRe Access
    watch: "#B45309",        // AWaRe Watch
    reserve: "#BE123C",      // AWaRe Reserve
    dangerSoft: "#FFF1F2",   // Rose 50
    success: "#047857",
    successSoft: "#ECFDF5",
    warning: "#B45309",
    warningSoft: "#FFFBEB",
    danger: "#BE123C",
    info: "#0369A1",
    infoSoft: "#F0F9FF",
    sidebar: "#FFFFFF",
    sidebarText: "#334155",
    sidebarActive: "#E0F2FE",
  },
  dark: {
    background: "#0B1120",   // Slate 950
    surface: "#1E293B",      // Slate 800
    surfaceAlt: "#0F172A",   // Slate 900
    text: "#F1F5F9",         // Slate 100
    subtext: "#94A3B8",      // Slate 400
    border: "#334155",       // Slate 700
    primary: "#38BDF8",      // Sky 400
    primarySoft: "#0C4A6E",  // Sky 900
    onPrimary: "#0B1120",
    access: "#34D399",       // Emerald 400
    watch: "#FBBF24",        // Amber 400
    reserve: "#FB7185",      // Rose 400
    dangerSoft: "#3B1220",   // Dark rose tint
    success: "#34D399",
    successSoft: "#052E25",
    warning: "#FBBF24",
    warningSoft: "#3A2A06",
    danger: "#FB7185",
    info: "#38BDF8",
    infoSoft: "#0C2A3E",
    sidebar: "#0F172A",
    sidebarText: "#CBD5E1",
    sidebarActive: "#0C4A6E",
  },
};

export const BRANDING = {
  appName: "AMR",
  officialName: "Antimicrobial Resistance Surveillance & Stewardship",
  origin: "Independent clinical antimicrobial stewardship platform",
  /** Kept for compatibility; resolves to the light palette. Use useTheme() instead. */
  colors: PALETTES.light,
};
