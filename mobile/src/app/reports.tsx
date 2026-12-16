import { useMemo, useState } from "react";
import { Platform, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import { Select } from "../components/select";
import { TabBar } from "../components/tabs";
import {
  AwareBadge, Badge, Button, Callout, Card, EmptyState, ErrorState, Grid, KeyValue, LoadingState, PageHeader, Section, StatTile,
} from "../components/ui";
import { FilterRow, HospitalPicker, IndicatorTiles } from "../features/surveillance/widgets";
import { AntibiogramTable } from "../features/surveillance/AntibiogramTable";
import { PERIOD_OPTIONS, PeriodKey, periodLabel, periodRange } from "../features/surveillance/period";
import { formatUgandaDateTime } from "../constants/uganda";

type Tab = "summary" | "resistance" | "consumption" | "stewardship" | "quality";

const fmt = (v: number | null | undefined, suffix = "") => (v === null || v === undefined ? "—" : `${v}${suffix}`);

export default function ReportsScreen() {
  const { colors } = useTheme();
  const { isAdmin } = useAuth();
  const router = useRouter();
  const [hospital, setHospital] = useState("");
  const [period, setPeriod] = useState<PeriodKey>("3m");
  const [tab, setTab] = useState<Tab>("summary");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const range = useMemo(() => periodRange(period), [period]);
  const params = { hospital: hospital || undefined, ...range };

  const q = useQuery({ queryKey: ["report-summary", hospital, range.from, range.to], queryFn: () => api.getReportSummary(params) });
  const d = q.data;
  const web = Platform.OS === "web";

  const download = async () => {
    setBusy(true); setNotice(null);
    try { await api.downloadReportCsv(params); }
    catch (e: any) { setNotice(e?.message ?? "Could not download the report."); }
    finally { setBusy(false); }
  };

  const findings = useMemo(() => (d ? keyFindings(d) : []), [d]);

  return (
    <Screen refreshing={q.isFetching} onRefresh={() => q.refetch()}>
      <PageHeader
        title="Stewardship report"
        subtitle={d ? `${d.scope} · ${periodLabel(d.period.from, d.period.to)}` : "Resistance, antibiotic use and stewardship practice for the AMS committee"}
        actions={web ? (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Print" icon="print-outline" variant="secondary" onPress={() => window.print()} disabled={!d} />
            <Button label="Download CSV" icon="download-outline" loading={busy} onPress={download} disabled={!d} />
          </View>
        ) : undefined}
      />

      <FilterRow>
        <View style={{ minWidth: 200, flexGrow: 1, flexBasis: 200 }}>
          <Text style={{ fontSize: 12, fontWeight: "600", color: colors.subtext, marginBottom: 6 }}>Period</Text>
          <Select value={period} options={PERIOD_OPTIONS} onChange={setPeriod} title="Report period" accessibilityLabel="Report period" />
        </View>
        {/* Clinicians only ever see their own hospital; the network filter is for administrators. */}
        {isAdmin ? <HospitalPicker value={hospital} onChange={setHospital} /> : null}
      </FilterRow>
      {notice ? <View style={{ marginBottom: 12 }}><Callout tone="danger">{notice}</Callout></View> : null}

      {q.isLoading ? <LoadingState label="Building report…" /> : q.isError || !d ? <ErrorState onRetry={() => q.refetch()} /> : (
        <>
          <TabBar<Tab>
            value={tab}
            onChange={setTab}
            tabs={[
              { key: "summary", label: "Summary", icon: "document-text-outline" },
              { key: "resistance", label: "Resistance", icon: "flask-outline", count: d.alerts.length || undefined },
              { key: "consumption", label: "Consumption", icon: "bar-chart-outline" },
              { key: "stewardship", label: "Stewardship", icon: "medkit-outline", count: d.stewardship.reviews_overdue || undefined },
              { key: "quality", label: "Data quality", icon: "checkmark-done-outline" },
            ]}
          />

          {tab === "summary" ? (
            <>
              <Grid columns={4} phoneColumns={2}>
                <StatTile label="Admissions" value={d.workload.admissions} icon="people-outline" hint="Patients admitted in the period" />
                <StatTile label="First isolates" value={d.workload.first_isolates} icon="flask-outline" tone="success"
                  hint={`${d.workload.duplicate_isolates} repeat isolates excluded`} />
                <StatTile label="DDD / 100 patient-days" value={fmt(d.consumption.ddd_per_100_patient_days)} icon="bar-chart-outline"
                  hint={d.consumption.patient_days ? `${d.consumption.patient_days.toLocaleString()} patient-days` : "No patient-days reported"} />
                <StatTile label="Access share" value={`${d.consumption.access_pct}%`} icon="leaf-outline"
                  tone={d.consumption.total_ddd ? (d.consumption.access_pct >= 60 ? "success" : "warning") : "neutral"} hint="WHO target ≥ 60%" />
              </Grid>
              <Section title="Key findings" style={{ marginTop: 24 }}>
                {findings.length ? (
                  <View style={{ gap: 8 }}>
                    {findings.map((f, i) => <Callout key={i} tone={f.tone} title={f.title}>{f.text}</Callout>)}
                  </View>
                ) : (
                  <Callout tone="success" title="Nothing needs attention">
                    No high resistance, Access share meets the target and no reviews are overdue.
                  </Callout>
                )}
              </Section>
              <Section title="Resistance indicators">
                <IndicatorTiles data={d.indicators} linkToResistance={false} />
              </Section>
              <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 4 }}>Generated {formatUgandaDateTime(d.generated_at)}. No patient identifiers are included.</Text>
            </>
          ) : null}

          {tab === "resistance" ? (
            <>
              <Section title={`High resistance (${d.alert_rule})`}>
                {d.alerts.length ? (
                  <Card padded={false}>
                    {d.alerts.map((a: any, i: number) => (
                      <View key={i} style={{ paddingHorizontal: 16 }}>
                        <KeyValue label={`${a.organism} · ${a.drug}`}
                          value={<Text style={{ color: colors.danger, fontWeight: "700" }}>{a.pct_r}% R <Text style={{ color: colors.subtext, fontWeight: "400" }}>n={a.n}{a.low_n ? " · n<30" : ""}</Text></Text>} />
                      </View>
                    ))}
                  </Card>
                ) : <Callout tone="success">No organism–drug pair reached the alert threshold in this period.</Callout>}
              </Section>
              <Section title="Antibiogram · % susceptible, first isolates">
                {d.antibiogram.rows.length ? (
                  <Card><AntibiogramTable drugs={d.antibiogram.drugs} rows={d.antibiogram.rows} /></Card>
                ) : <Card><EmptyState icon="flask-outline" title="No susceptibility results in this period" /></Card>}
              </Section>
              <Button label="Open resistance dashboard" icon="arrow-forward" variant="ghost" onPress={() => router.push("/resistance")} />
            </>
          ) : null}

          {tab === "consumption" ? <ConsumptionTab c={d.consumption} /> : null}
          {tab === "stewardship" ? <StewardshipTab s={d.stewardship} /> : null}

          {tab === "quality" ? (
            <Section title="WHO GLASS data quality">
              <Card>
                {[
                  ["Isolates linked to a patient", d.quality.identified_pct],
                  ["Infection origin recorded", d.quality.origin_known_pct],
                  ["AST breakpoint standard recorded", d.quality.ast_standard_pct],
                  ["Invasive isolates (blood / CSF)", d.quality.invasive_pct],
                  ["Isolates with S/I/R results", d.quality.sir_pct],
                ].map(([label, v]) => (
                  <KeyValue key={label as string} label={label as string} value={<QualityValue pct={v as number} />} />
                ))}
                <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 10 }}>
                  {d.quality.method}. First-isolate window: {d.quality.dedup_window_days} days.
                </Text>
              </Card>
            </Section>
          ) : null}
        </>
      )}
    </Screen>
  );
}

function QualityValue({ pct }: { pct: number }) {
  const tone = pct >= 80 ? "success" : pct >= 50 ? "warning" : "danger";
  return <Badge label={`${pct}%`} tone={tone} />;
}

function ConsumptionTab({ c }: { c: any }) {
  const { colors } = useTheme();
  const router = useRouter();
  if (!c.total_ddd) {
    return (
      <Card>
        <EmptyState icon="bar-chart-outline" title="No antibiotic use recorded in this period"
          action={<Button size="sm" label="Record use" icon="add" onPress={() => router.push("/record-use")} />} />
      </Card>
    );
  }
  return (
    <>
      <Grid columns={4} phoneColumns={2}>
        <StatTile label="Total DDD" value={c.total_ddd} icon="medkit-outline" hint={`${c.episodes} courses or entries`} />
        <StatTile label="Days of therapy" value={c.days_of_therapy} icon="calendar-outline" />
        <StatTile label="DDD / 100 patient-days" value={fmt(c.ddd_per_100_patient_days)} icon="bar-chart-outline" />
        <StatTile label="DOT / 100 patient-days" value={fmt(c.dot_per_100_patient_days)} icon="time-outline" />
      </Grid>
      {c.months_without_patient_days.length ? (
        <View style={{ marginTop: 12 }}>
          <Callout tone="warning" title="Rates exclude months without patient-days">
            {`No patient-days for ${c.months_without_patient_days.join(", ")}. Enter them on the Consumption screen to include these months.`}
          </Callout>
        </View>
      ) : null}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24, marginTop: 8 }}>
        <View style={{ flexGrow: 1, flexBasis: 300 }}>
          <Section title="WHO AWaRe balance">
            <Card>
              {c.aware.map((a: any) => (
                <View key={a.cat} style={{ marginBottom: 12 }}>
                  <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
                    <AwareBadge category={a.cat} />
                    <Text style={{ color: colors.text, fontWeight: "700" }}>{a.pct}% <Text style={{ color: colors.subtext, fontWeight: "400" }}>· {a.ddd} DDD</Text></Text>
                  </View>
                  <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, marginTop: 6, overflow: "hidden" }}>
                    <View style={{ width: `${a.pct}%`, height: 8, backgroundColor: a.cat === "Access" ? colors.access : a.cat === "Watch" ? colors.watch : colors.reserve }} />
                  </View>
                </View>
              ))}
              <Text style={{ color: colors.subtext, fontSize: 12 }}>WHO target: at least {c.access_target_pct}% of use from Access antibiotics.</Text>
            </Card>
          </Section>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 300 }}>
          <Section title="Most used antibiotics">
            <Card padded={false}>
              {c.top_drugs.map((dr: any) => (
                <View key={dr.antibiotic_id} style={{ paddingHorizontal: 16 }}>
                  <KeyValue label={dr.name} value={<View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                    <Text style={{ color: colors.text, fontWeight: "700" }}>{dr.ddd} DDD</Text><AwareBadge category={dr.aware_category} />
                  </View>} />
                </View>
              ))}
            </Card>
          </Section>
        </View>
      </View>
      <Button label="Open consumption dashboard" icon="arrow-forward" variant="ghost" onPress={() => router.push("/consumption")} />
    </>
  );
}

function StewardshipTab({ s }: { s: any }) {
  const router = useRouter();
  return (
    <>
      <Grid columns={3} phoneColumns={1}>
        <StatTile label="Courses started" value={s.courses_started} icon="play-circle-outline" hint="In the selected period" />
        <StatTile label="Reviewed at 48–72 h" value={fmt(s.reviewed_pct, "%")} icon="checkmark-done-outline"
          tone={s.reviewed_pct === null ? "neutral" : s.reviewed_pct >= 80 ? "success" : "warning"} hint="Courses with at least one documented review" />
        <StatTile label="Indication documented" value={fmt(s.indication_pct, "%")} icon="document-text-outline"
          tone={s.indication_pct === null ? "neutral" : s.indication_pct >= 90 ? "success" : "warning"} />
      </Grid>
      <Section title="Right now" style={{ marginTop: 24 }}>
        <Grid columns={3} phoneColumns={1}>
          <StatTile label="Active courses" value={s.active_courses} icon="pulse-outline" />
          <StatTile label="Reviews overdue (> 72 h)" value={s.reviews_overdue} icon="alarm-outline" tone={s.reviews_overdue ? "danger" : "success"}
            onPress={() => router.push("/")} hint={s.reviews_overdue ? "Open the home screen to review" : undefined} />
          <StatTile label="Active > 7 days" value={s.courses_over_7_days} icon="hourglass-outline" tone={s.courses_over_7_days ? "warning" : "success"}
            hint="Check whether each still needs to continue" />
        </Grid>
      </Section>
      <Section title={`Reserve antibiotics started (${s.reserve_courses.length})`}>
        {s.reserve_courses.length ? (
          <Card padded={false}>
            {s.reserve_courses.map((r: any, i: number) => (
              <View key={i} style={{ paddingHorizontal: 16 }}>
                <KeyValue label={r.drug} value={`${r.ward || "Ward not recorded"} · ${r.start_date}`} tone="danger" />
              </View>
            ))}
          </Card>
        ) : <Callout tone="success">No Reserve-group antibiotic was started in this period.</Callout>}
      </Section>
    </>
  );
}

type Finding = { tone: "danger" | "warning" | "info"; title: string; text: string };

function keyFindings(d: any): Finding[] {
  const out: Finding[] = [];
  const cre = d.indicators?.cre;
  if (cre?.resistant) out.push({ tone: "danger", title: "Carbapenem-resistant Enterobacterales", text: `${cre.resistant} of ${cre.tested} tested isolates. Isolate patients and inform infection prevention.` });
  for (const a of d.alerts.slice(0, 3)) {
    out.push({ tone: "warning", title: `${a.organism}: ${a.pct_r}% resistant to ${a.drug}`, text: `Based on ${a.n} first isolates${a.low_n ? " (fewer than 30, interpret with caution)" : ""}. Avoid empirically.` });
  }
  if (d.alerts.length > 3) out.push({ tone: "info", title: `${d.alerts.length - 3} more high-resistance pairs`, text: "See the Resistance tab." });
  const c = d.consumption;
  if (c.total_ddd && c.access_pct < c.access_target_pct) out.push({ tone: "warning", title: `Access share ${c.access_pct}%, below the WHO target of ${c.access_target_pct}%`, text: "Review Watch antibiotics that an Access agent could replace." });
  if (c.reserve_ddd > 0) out.push({ tone: "warning", title: `${c.reserve_ddd} DDD of Reserve antibiotics`, text: "Each Reserve course should be approved by the AMS team." });
  if (c.months_without_patient_days.length) out.push({ tone: "info", title: "Patient-days missing", text: `Rates exclude ${c.months_without_patient_days.join(", ")}.` });
  if (d.stewardship.reviews_overdue) out.push({ tone: "danger", title: `${d.stewardship.reviews_overdue} antibiotic reviews overdue`, text: "Courses running more than 72 hours without a documented review." });
  return out;
}
