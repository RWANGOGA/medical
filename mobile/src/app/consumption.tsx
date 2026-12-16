import React, { useMemo, useState } from "react";
import { Alert, StyleSheet, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import {
  AwareBadge, Badge, Button, Callout, Card, Chips, EmptyState, ErrorState, Grid, LoadingState, PageHeader, Section, StatTile,
} from "../components/ui";
import { HospitalPicker } from "../features/surveillance/widgets";
import { RecordUseForm, PatientDaysForm, monthLabel, monthsBack } from "../features/consumption/forms";
import { navRole } from "../constants/navigation";
import { formatUgandaDate } from "../constants/uganda";
import type { Palette } from "../constants/branding";

const PERIODS = ["3m", "12m", "all"] as const;
const PERIOD_LABEL: Record<string, string> = { "3m": "Last 3 months", "12m": "Last 12 months", all: "All time" };

const awareColor = (cat: string, c: Palette) =>
  cat === "Access" ? c.access : cat === "Watch" ? c.watch : cat === "Reserve" ? c.reserve : c.subtext;

export default function ConsumptionScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const { user } = useAuth();
  const role = navRole(user);
  const canRecord = ["clinician", "lab", "admin"].includes(role);

  // Clinicians start on their own facility; the public and admins on all.
  const [hospital, setHospital] = useState(role === "clinician" || role === "lab" ? user?.hospital ?? "" : "");
  const [period, setPeriod] = useState<(typeof PERIODS)[number]>("12m");
  const [form, setForm] = useState<null | "use" | "days">(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showAllDrugs, setShowAllDrugs] = useState(false);

  const from = period === "3m" ? monthsBack(2) : period === "12m" ? monthsBack(11) : undefined;
  const summary = useQuery({
    queryKey: ["amc-summary", hospital, period],
    queryFn: () => api.getAmcSummary(hospital || undefined, from),
  });
  const uses = useQuery({ queryKey: ["amc-use"], queryFn: () => api.getAmcUse(20), enabled: canRecord });
  const activity = useQuery({ queryKey: ["amc-activity"], queryFn: api.getAmcActivity, enabled: canRecord });

  const recordFor = role === "admin" ? hospital || "" : user?.hospital ?? "";
  const s = summary.data;

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["amc-summary"] });
    qc.invalidateQueries({ queryKey: ["amc-use"] });
    qc.invalidateQueries({ queryKey: ["amc-activity"] });
  };
  const saved = (msg: string) => { setForm(null); setNotice(msg); refresh(); };

  const remove = (row: any) =>
    Alert.alert("Delete entry", `Delete ${row.antibiotic_name}, ${row.duration_days} days from ${formatUgandaDate(row.start_date)}?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => {
        try { await api.deleteAmcUse(row.id); refresh(); }
        catch (e: any) { Alert.alert("Not deleted", e?.message ?? "Please try again."); }
      } },
    ]);

  const access = s?.aware?.find((a: any) => a.cat === "Access");
  const reserve = s?.aware?.find((a: any) => a.cat === "Reserve");
  const withRate = (s?.by_month ?? []).filter((m: any) => m.ddd_per_100_patient_days !== null);
  const avgRate = withRate.length
    ? (withRate.reduce((t: number, m: any) => t + m.ddd_per_100_patient_days, 0) / withRate.length)
    : null;
  // The current month is still running, so its patient-days aren't due yet.
  const thisMonth = monthsBack(0);
  const missingDenoms = (s?.by_month ?? []).filter((m: any) => m.ddd > 0 && !m.patient_days && m.month < thisMonth);
  const empty = s && s.episodes === 0;

  const insights = useMemo(() => {
    if (!s || empty) return [];
    const out: { tone: any; title: string; text: string }[] = [];
    if (access && access.pct < access.target) {
      out.push({ tone: "warning", title: `Access share ${access.pct}%, below the WHO target of ${access.target}%`,
        text: "Review Watch antibiotics such as ceftriaxone that could be replaced by Access agents. Check the top antibiotics and wards below." });
    }
    if (reserve && reserve.ddd > 0) {
      out.push({ tone: "danger", title: `Reserve antibiotics used (${reserve.ddd} DDD)`,
        text: "Reserve agents should be used only for confirmed multidrug-resistant infections, with specialist approval." });
    }
    if (missingDenoms.length) {
      out.push({ tone: "info", title: `${missingDenoms.length} month${missingDenoms.length > 1 ? "s" : ""} without patient-days`,
        text: `Rates per 100 patient-days can't be calculated for ${missingDenoms.map((m: any) => monthLabel(m.month)).join(", ")}.` });
    }
    if (s.estimated_pct >= 30) {
      out.push({ tone: "info", title: `${s.estimated_pct}% of episodes have no dose`,
        text: "They are counted at 1 DDD per day. Record dose and frequency on courses for accurate DDDs." });
    }
    return out;
  }, [s, empty]);

  const drugs = s?.by_drug ?? [];
  const maxDrug = Math.max(...drugs.map((d: any) => d.ddd), 1);
  const months = s?.by_month ?? [];
  const maxRate = Math.max(...withRate.map((m: any) => m.ddd_per_100_patient_days), 1);
  const ownActivity = (activity.data ?? []).filter((a: any) => !recordFor || a.hospital === recordFor);

  return (
    <Screen refreshing={summary.isFetching} onRefresh={refresh}>
      <PageHeader
        title="Antibiotic consumption"
        subtitle="How much of each antibiotic is used, in WHO defined daily doses (DDD), and how use splits across the AWaRe groups."
        actions={canRecord ? (
          <>
            <Button label="Record use" icon="add" onPress={() => { setForm("use"); setNotice(null); }} />
            <Button label="Patient-days" icon="calendar-outline" variant="secondary" onPress={() => { setForm("days"); setNotice(null); }} />
          </>
        ) : undefined}
      />

      {notice ? (
        <View style={{ marginBottom: 16 }}>
          <Callout tone="success" title="Saved">{notice}</Callout>
        </View>
      ) : null}
      {form === "use" ? <RecordUseForm hospital={recordFor} onSaved={saved} onCancel={() => setForm(null)} /> : null}
      {form === "days" ? <PatientDaysForm hospital={recordFor} existing={activity.data ?? []} onSaved={saved} onCancel={() => setForm(null)} /> : null}

      <View style={{ gap: 10, marginBottom: 20 }}>
        <Chips options={PERIODS} value={period} onChange={setPeriod} getLabel={(p) => PERIOD_LABEL[p]} />
        <HospitalPicker value={hospital} onChange={setHospital} />
      </View>

      {summary.isLoading ? <LoadingState label="Calculating consumption…" /> : summary.isError || !s ? (
        <ErrorState onRetry={() => summary.refetch()} />
      ) : empty ? (
        <Card>
          <EmptyState icon="bar-chart-outline" title="No antibiotic use in this period"
            message="Courses started on patient records appear here automatically. You can also record pharmacy or ward-stock data."
            action={canRecord ? <Button size="sm" label="Record use" icon="add" onPress={() => setForm("use")} /> : undefined} />
        </Card>
      ) : (
        <>
          <Grid columns={4} phoneColumns={2}>
            <StatTile label="Access share" value={`${access?.pct ?? 0}%`} icon="leaf-outline"
              tone={(access?.pct ?? 0) >= (access?.target ?? 60) ? "success" : "warning"}
              hint={`WHO target ≥ ${access?.target ?? 60}%`} />
            <StatTile label="DDD / 100 patient-days" value={avgRate !== null ? avgRate.toFixed(1) : "—"} icon="speedometer-outline"
              tone="primary" hint={avgRate !== null ? `Monthly average, ${withRate.length} month${withRate.length > 1 ? "s" : ""}` : "Add monthly patient-days"} />
            <StatTile label="Total DDD" value={s.total_ddd.toLocaleString()} icon="medical-outline" tone="info"
              hint={`${s.total_days_of_therapy.toLocaleString()} days of therapy · ${s.episodes} episodes`} />
            <StatTile label="Reserve use" value={`${reserve?.ddd ?? 0} DDD`} icon="warning-outline"
              tone={(reserve?.ddd ?? 0) > 0 ? "danger" : "success"} hint={`${reserve?.pct ?? 0}% of all use`} />
          </Grid>

          {insights.length ? (
            <View style={{ gap: 8, marginTop: 8, marginBottom: 20 }}>
              {insights.map((i) => <Callout key={i.title} tone={i.tone} title={i.title}>{i.text}</Callout>)}
            </View>
          ) : null}

          <View style={styles.cols}>
            <View style={styles.col}>
              <Section title="AWaRe balance">
                <Card>
                  <View style={[styles.track, { backgroundColor: colors.surfaceAlt }]}>
                    {(s.aware ?? []).filter((r: any) => r.ddd > 0).map((r: any) => (
                      <View key={r.cat} style={{ width: `${r.pct}%`, backgroundColor: awareColor(r.cat, colors) }} />
                    ))}
                    <View style={[styles.target, { left: `${access?.target ?? 60}%`, borderColor: colors.text }]} />
                  </View>
                  <Text style={[styles.small, { color: colors.subtext, marginTop: 6 }]}>Marker: WHO target of {access?.target ?? 60}% Access</Text>
                  <View style={{ marginTop: 12, gap: 8 }}>
                    {(s.aware ?? []).map((r: any) => (
                      <View key={r.cat} style={styles.legendRow}>
                        <View style={[styles.dot, { backgroundColor: awareColor(r.cat, colors) }]} />
                        <Text style={[styles.legendName, { color: colors.text }]}>{r.cat}</Text>
                        <Text style={[styles.small, { color: colors.subtext }]}>{r.ddd} DDD</Text>
                        <Text style={[styles.pct, { color: colors.text }]}>{r.pct}%</Text>
                      </View>
                    ))}
                  </View>
                </Card>
              </Section>

              <Section title="By ward / unit">
                <Card padded={false}>
                  {(s.by_unit ?? []).slice(0, 8).map((u: any) => (
                    <View key={u.unit} style={[styles.row, { borderBottomColor: colors.border }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={[styles.rowTitle, { color: colors.text }]}>{u.unit}</Text>
                        <View style={[styles.miniTrack, { backgroundColor: colors.surfaceAlt }]}>
                          <View style={{ width: `${u.access_pct}%`, backgroundColor: colors.access }} />
                          <View style={{ width: `${u.watch_pct}%`, backgroundColor: colors.watch }} />
                          <View style={{ width: `${u.reserve_pct}%`, backgroundColor: colors.reserve }} />
                        </View>
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={[styles.rowValue, { color: colors.text }]}>{u.ddd} DDD</Text>
                        <Text style={[styles.small, { color: u.access_pct < 60 ? colors.warning : colors.subtext }]}>{u.access_pct}% Access</Text>
                      </View>
                    </View>
                  ))}
                </Card>
              </Section>
            </View>

            <View style={styles.col}>
              <Section title="DDD per 100 patient-days, by month">
                <Card>
                  {months.length ? months.map((m: any) => (
                    <View key={m.month} style={styles.monthRow}>
                      <Text style={[styles.monthLabel, { color: colors.subtext }]}>{monthLabel(m.month)}</Text>
                      {m.ddd_per_100_patient_days !== null ? (
                        <>
                          <View style={[styles.barTrack, { backgroundColor: colors.surfaceAlt }]}>
                            <View style={{ width: `${(m.ddd_per_100_patient_days / maxRate) * 100}%`, height: "100%", borderRadius: 5, backgroundColor: colors.primary }} />
                          </View>
                          <Text style={[styles.barValue, { color: colors.text }]}>{m.ddd_per_100_patient_days}</Text>
                        </>
                      ) : (
                        <Text style={[styles.small, { color: colors.subtext, flex: 1 }]}>
                          {m.ddd} DDD · {m.month === thisMonth ? "month in progress" : "no patient-days"}
                        </Text>
                      )}
                    </View>
                  )) : <Text style={{ color: colors.subtext }}>No data.</Text>}
                  <Text style={[styles.small, { color: colors.subtext, marginTop: 8 }]}>
                    Only facilities that reported patient-days for a month are included in that month&apos;s rate.
                  </Text>
                </Card>
              </Section>

              <Section title="Top antibiotics">
                <Card padded={false}>
                  {(showAllDrugs ? drugs : drugs.slice(0, 6)).map((d: any) => (
                    <View key={d.antibiotic_id} style={[styles.row, { borderBottomColor: colors.border }]}>
                      <View style={{ flex: 1, gap: 4 }}>
                        <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                          <Text style={[styles.rowTitle, { color: colors.text }]}>{d.name}</Text>
                          <AwareBadge category={d.aware_category} />
                        </View>
                        <View style={[styles.miniTrack, { backgroundColor: colors.surfaceAlt }]}>
                          <View style={{ width: `${(d.ddd / maxDrug) * 100}%`, backgroundColor: awareColor(d.aware_category, colors) }} />
                        </View>
                      </View>
                      <View style={{ alignItems: "flex-end" }}>
                        <Text style={[styles.rowValue, { color: colors.text }]}>{d.ddd} DDD</Text>
                        <Text style={[styles.small, { color: colors.subtext }]}>{d.pct}% · {d.days_of_therapy} DOT</Text>
                      </View>
                    </View>
                  ))}
                  {drugs.length > 6 ? (
                    <View style={{ padding: 10 }}>
                      <Button size="sm" variant="ghost" label={showAllDrugs ? "Show fewer" : `Show all ${drugs.length}`} onPress={() => setShowAllDrugs(!showAllDrugs)} />
                    </View>
                  ) : null}
                </Card>
              </Section>

              <Section title="Where the data comes from">
                <Card>
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                    <Badge tone="primary" label={`Patient records: ${s.sources?.course?.episodes ?? 0} course${(s.sources?.course?.episodes ?? 0) === 1 ? "" : "s"}`} icon="people-outline" />
                    <Badge tone="neutral" label={`Recorded directly: ${s.sources?.recorded?.episodes ?? 0}`} icon="create-outline" />
                    <Badge tone={s.estimated_pct >= 30 ? "warning" : "neutral"} label={`Dose estimated: ${s.estimated_pct}%`} />
                  </View>
                  <Text style={[styles.small, { color: colors.subtext, marginTop: 10 }]}>
                    {s.method}. {s.ddd_source}. Courses that cross a month boundary are split by day. DDD is a WHO
                    measurement unit, not a recommended dose.
                  </Text>
                </Card>
              </Section>
            </View>
          </View>
        </>
      )}

      {canRecord ? (
        <View style={styles.cols}>
          <View style={styles.col}>
            <Section title="Recently recorded" action={<Button size="sm" variant="ghost" label="Record use" icon="add" onPress={() => setForm("use")} />}>
              <Card padded={false}>
                {(uses.data ?? []).length ? (uses.data ?? []).slice(0, 8).map((u: any) => (
                  <View key={u.id} style={[styles.row, { borderBottomColor: colors.border }]}>
                    <View style={{ flex: 1 }}>
                      <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                        <Text style={[styles.rowTitle, { color: colors.text }]}>{u.antibiotic_name}</Text>
                        <AwareBadge category={u.aware_category} />
                      </View>
                      <Text style={[styles.small, { color: colors.subtext }]}>
                        {formatUgandaDate(u.start_date)} · {u.duration_days} d{u.route ? ` · ${u.route}` : ""}{u.unit ? ` · ${u.unit}` : ""} · {u.ddd} DDD{u.estimated_ddd ? " (est.)" : ""} · {u.entered_by}
                      </Text>
                    </View>
                    {u.can_delete ? <Button size="sm" variant="ghost" label="Delete" onPress={() => remove(u)} /> : null}
                  </View>
                )) : <EmptyState icon="create-outline" title="Nothing recorded directly" message="Courses on patient records are already counted." />}
              </Card>
            </Section>
          </View>
          <View style={styles.col}>
            <Section title="Patient-days" action={<Button size="sm" variant="ghost" label="Add month" icon="add" onPress={() => setForm("days")} />}>
              <Card padded={false}>
                {ownActivity.length ? ownActivity.slice(0, 12).map((a: any) => (
                  <View key={a.id} style={[styles.row, { borderBottomColor: colors.border }]}>
                    <Text style={[styles.rowTitle, { color: colors.text, flex: 1 }]}>{monthLabel(a.period)}</Text>
                    <Text style={[styles.small, { color: colors.subtext }]}>{role === "admin" ? `${a.hospital} · ` : ""}</Text>
                    <Text style={[styles.rowValue, { color: colors.text }]}>{a.patient_days.toLocaleString()}</Text>
                  </View>
                )) : <EmptyState icon="calendar-outline" title="No patient-days yet" message="Add the monthly total from the ward census to get rates per 100 patient-days." />}
              </Card>
            </Section>
          </View>
        </View>
      ) : null}

      <Text style={[styles.small, { color: colors.primary, marginTop: 8 }]} onPress={() => router.push("/resistance")}>
        Compare with resistance →
      </Text>
    </Screen>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: "row", flexWrap: "wrap", gap: 24 },
  col: { flexGrow: 1, flexBasis: 300, flexShrink: 1, minWidth: 0 },
  track: { flexDirection: "row", height: 18, borderRadius: 9, overflow: "hidden", position: "relative" },
  target: { position: "absolute", top: -2, bottom: -2, borderLeftWidth: 2, borderStyle: "dashed" },
  legendRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  dot: { width: 10, height: 10, borderRadius: 5 },
  legendName: { fontSize: 14, fontWeight: "600", flex: 1 },
  pct: { fontSize: 14, fontWeight: "700", width: 44, textAlign: "right" },
  small: { fontSize: 12, lineHeight: 17 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowValue: { fontSize: 14, fontWeight: "700" },
  miniTrack: { flexDirection: "row", height: 6, borderRadius: 3, overflow: "hidden", marginTop: 6, maxWidth: 220 },
  monthRow: { flexDirection: "row", alignItems: "center", gap: 10, marginBottom: 10 },
  monthLabel: { width: 72, fontSize: 12 },
  barTrack: { flex: 1, height: 10, borderRadius: 5, overflow: "hidden" },
  barValue: { width: 44, fontSize: 12, fontWeight: "700", textAlign: "right" },
});
