import React from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api, Indicator, SurveillanceAlert } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { Callout, Grid, StatTile, Tone } from "../../components/ui";
import { Select, SelectOption } from "../../components/select";

const ALL = "All hospitals";

/**
 * Hospital filter shared by every surveillance view ("" means all). A
 * drop-down rather than a row of pills, so a network of many hospitals does
 * not push the content down the page.
 */
export function HospitalPicker({ value, onChange, label = true }: { value: string; onChange: (h: string) => void; label?: boolean }) {
  const { colors } = useTheme();
  const { data } = useQuery({ queryKey: ["hospitals", "all"], queryFn: () => api.getHospitals(false) });
  const hospitals = data ?? [];
  if (hospitals.length <= 1) return null; // one hospital: nothing to choose
  const options: SelectOption[] = [
    { value: ALL, label: ALL, description: `${hospitals.length} facilities` },
    ...hospitals.map((h) => ({ value: h, label: h })),
  ];
  return (
    <View style={{ minWidth: 220, flexGrow: 1, flexBasis: 220 }}>
      {label ? <Text style={{ fontSize: 12, fontWeight: "600", color: colors.subtext, marginBottom: 6 }}>Facility</Text> : null}
      <Select value={value || ALL} options={options} onChange={(h) => onChange(h === ALL ? "" : h)}
        searchable={hospitals.length > 6} title="Facility" accessibilityLabel="Facility" />
    </View>
  );
}

/** A row of filters (drop-downs) that wraps on phones. */
export function FilterRow({ children }: { children: React.ReactNode }) {
  return <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 16, alignItems: "flex-end" }}>{children}</View>;
}

const INDICATOR_META: Record<string, { icon: any; hint: string }> = {
  esbl_ecoli: { icon: "flask-outline", hint: "E. coli resistant to ceftriaxone / 3rd-gen cephalosporins" },
  mrsa: { icon: "shield-half-outline", hint: "S. aureus resistant to cefoxitin / oxacillin" },
  cre: { icon: "warning-outline", hint: "Enterobacterales resistant to a carbapenem" },
};

export function indicatorTone(key: string, pct: number | null): Tone {
  if (pct === null) return "neutral";
  if (key === "cre") return pct > 0 ? "danger" : "success";
  if (pct >= 50) return "danger";
  if (pct >= 20) return "warning";
  return "success";
}

export function formatIndicator(ind?: Indicator) {
  if (!ind || ind.pct === null) return "—";
  return `${ind.pct}%`;
}

/** The three headline GLASS-style indicators, each with its denominator. */
export function IndicatorTiles({ hospital, data: given, linkToResistance = true }: {
  hospital?: string;
  /** Pass precomputed indicators (e.g. for a report period) instead of fetching. */
  data?: Record<string, Indicator>;
  linkToResistance?: boolean;
}) {
  const router = useRouter();
  const fetched = useQuery({
    queryKey: ["indicators", hospital ?? ""],
    queryFn: () => api.getIndicators(hospital || undefined),
    enabled: !given,
  });
  const data = given ?? fetched.data;
  const keys = ["esbl_ecoli", "mrsa", "cre"];
  return (
    <Grid columns={3} phoneColumns={1}>
      {keys.map((key) => {
        const ind = data?.[key];
        return (
          <StatTile
            key={key}
            label={ind?.label ?? key}
            value={formatIndicator(ind)}
            icon={INDICATOR_META[key].icon}
            tone={indicatorTone(key, ind?.pct ?? null)}
            hint={
              ind && ind.tested
                ? `${ind.resistant} of ${ind.tested} isolates · ${INDICATOR_META[key].hint}`
                : `No isolates tested yet · ${INDICATOR_META[key].hint}`
            }
            onPress={linkToResistance ? () => router.push("/resistance") : undefined}
          />
        );
      })}
    </Grid>
  );
}

export function AlertList({ hospital, limit }: { hospital?: string; limit?: number }) {
  const { colors } = useTheme();
  const { data } = useQuery({
    queryKey: ["alerts", hospital ?? ""],
    queryFn: () => api.getDashboardAlerts(hospital || undefined),
  });
  const alerts: SurveillanceAlert[] = Array.isArray(data) ? data.filter((a) => typeof a === "object") : [];
  if (!alerts.length) {
    return (
      <Callout tone="success" title="No resistance alerts">
        No carbapenem resistance, MRSA or high cephalosporin resistance in the recorded isolates.
      </Callout>
    );
  }
  return (
    <View style={{ gap: 8 }}>
      {alerts.slice(0, limit ?? alerts.length).map((a) => (
        <Callout key={a.indicator} tone={a.level === "critical" ? "danger" : "warning"} title={a.title}>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>{a.message}</Text>
        </Callout>
      ))}
    </View>
  );
}
