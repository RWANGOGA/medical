import React from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api, Indicator, SurveillanceAlert } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { Callout, Chips, Grid, StatTile, Tone } from "../../components/ui";

const ALL = "All hospitals";

/** Hospital filter shared by every surveillance view ("" means all). */
export function HospitalPicker({ value, onChange }: { value: string; onChange: (h: string) => void }) {
  const { data } = useQuery({ queryKey: ["hospitals", "all"], queryFn: () => api.getHospitals(false) });
  const options = [ALL, ...(data ?? [])];
  if (options.length <= 2) return null; // one hospital: nothing to choose
  return (
    <Chips
      options={options}
      value={value || ALL}
      onChange={(h) => onChange(h === ALL ? "" : h)}
    />
  );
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
export function IndicatorTiles({ hospital }: { hospital?: string }) {
  const router = useRouter();
  const { data } = useQuery({
    queryKey: ["indicators", hospital ?? ""],
    queryFn: () => api.getIndicators(hospital || undefined),
  });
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
            onPress={() => router.push("/resistance")}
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
