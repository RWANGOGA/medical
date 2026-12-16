import { useState } from "react";
import { Alert, Platform, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { Screen } from "../components/screen";
import { Button, Card, ErrorState, Grid, KeyValue, LoadingState, PageHeader, Section, StatTile } from "../components/ui";
import { AlertList, HospitalPicker, IndicatorTiles } from "../features/surveillance/widgets";
import { AntibiogramTable } from "../features/surveillance/AntibiogramTable";
import { formatUgandaDateTime } from "../constants/uganda";

export default function ReportsScreen() {
  const { colors } = useTheme();
  const [hospital, setHospital] = useState("");
  const [downloading, setDownloading] = useState(false);
  const q = useQuery({ queryKey: ["report-summary", hospital], queryFn: () => api.getReportSummary(hospital || undefined) });
  const d = q.data;

  const download = async () => {
    setDownloading(true);
    try { await api.downloadReportCsv(hospital || undefined); }
    catch (e: any) { Alert.alert("Download failed", e?.message ?? "Please try again."); }
    finally { setDownloading(false); }
  };

  return (
    <Screen refreshing={q.isFetching} onRefresh={() => q.refetch()}>
      <PageHeader
        title="Stewardship report"
        subtitle={d ? `${d.scope} · generated ${formatUgandaDateTime(d.generated_at)}` : "Surveillance and stewardship summary for the AMS committee"}
        actions={Platform.OS === "web" ? <Button label="Download CSV" icon="download-outline" variant="secondary" loading={downloading} onPress={download} /> : undefined}
      />
      <View style={{ marginBottom: 16 }}><HospitalPicker value={hospital} onChange={setHospital} /></View>

      {q.isLoading ? <LoadingState label="Building report…" /> : q.isError || !d ? <ErrorState onRetry={() => q.refetch()} /> : (
        <>
          <Section title="Workload">
            <Grid columns={4} phoneColumns={2}>
              <StatTile label="Patients" value={d.workload.patients} icon="people-outline" />
              <StatTile label="Lab results" value={d.workload.lab_results} icon="flask-outline" />
              <StatTile label="First isolates" value={d.workload.first_isolates} icon="checkmark-circle-outline" tone="success" />
              <StatTile label="Repeat isolates excluded" value={d.workload.duplicate_isolates} icon="copy-outline" tone="neutral" />
            </Grid>
          </Section>

          <Section title="Resistance indicators"><IndicatorTiles hospital={hospital} /></Section>
          <Section title="Alerts"><AlertList hospital={hospital} /></Section>

          <Section title="Antibiogram · % susceptible, first isolates">
            {d.antibiogram.rows.length ? (
              <AntibiogramTable drugs={d.antibiogram.drugs} rows={d.antibiogram.rows} />
            ) : (
              <Card><Text style={{ color: colors.subtext }}>No susceptibility results recorded for this scope.</Text></Card>
            )}
          </Section>

          {d.alerts.length ? (
            <Section title="Drug–organism pairs with ≥50% resistance">
              <Card>
                {d.alerts.map((a: any, i: number) => (
                  <KeyValue key={i} label={`${a.organism} · ${a.drug}`} value={`${a.pct_r}% resistant`} tone="danger" />
                ))}
              </Card>
            </Section>
          ) : null}

          <Section title="Data quality (WHO GLASS)">
            <Card>
              <KeyValue label="Isolates linked to a patient" value={`${d.quality.identified_pct}%`} />
              <KeyValue label="Infection origin recorded" value={`${d.quality.origin_known_pct}%`} />
              <KeyValue label="AST breakpoint standard recorded" value={`${d.quality.ast_standard_pct}%`} />
              <KeyValue label="Invasive isolates (blood / CSF)" value={`${d.quality.invasive_pct}%`} />
              <KeyValue label="Isolates with S/I/R results" value={`${d.quality.sir_pct}%`} />
              <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 10 }}>First-isolate window: {d.quality.dedup_window_days} days</Text>
            </Card>
          </Section>

          <Section title="WHO AWaRe formulary">
            <Grid columns={3} phoneColumns={3}>
              {d.aware.map((a: any) => (
                <StatTile key={a.category} label={a.category} value={a.antibiotics}
                  tone={a.category === "Access" ? "success" : a.category === "Watch" ? "warning" : "danger"} />
              ))}
            </Grid>
          </Section>
        </>
      )}
    </Screen>
  );
}
