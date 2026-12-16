import React, { useState } from "react";
import { Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { Screen } from "../components/screen";
import { Select } from "../components/select";
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Field, Grid, Input, LoadingState, PageHeader, StatTile } from "../components/ui";
import { confirmAction } from "../utils/confirm";
import { formatUgandaDate } from "../constants/uganda";

/** Facility names decide who sees which patients; this screen keeps them clean. */
export default function FacilitiesScreen() {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["facilities"], queryFn: api.getFacilities });
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const rows: any[] = q.data ?? [];

  const noPatientDays = rows.filter((r) => r.antibiotic_entries > 0 && r.patient_day_months === 0).length;
  const pending = rows.reduce((n, r) => n + r.pending_staff, 0);

  return (
    <Screen refreshing={q.isFetching} onRefresh={() => q.refetch()}>
      <PageHeader title="Facilities" subtitle="Every facility name in use, what is recorded under it, and tools to fix misspelt or duplicate names." />
      {notice ? <View style={{ marginBottom: 12 }}><Callout tone={notice.tone}>{notice.text}</Callout></View> : null}
      {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState onRetry={() => q.refetch()} /> : (
        <>
          <Grid columns={3} phoneColumns={1}>
            <StatTile label="Facilities" value={rows.length} icon="business-outline" />
            <StatTile label="Staff awaiting verification" value={pending} icon="hourglass-outline" tone={pending ? "warning" : "success"} />
            <StatTile label="Using antibiotics without patient-days" value={noPatientDays} icon="calendar-outline" tone={noPatientDays ? "warning" : "success"}
              hint="Their consumption rates cannot be calculated" />
          </Grid>
          <View style={{ marginTop: 16 }}>
            <Callout tone="info" title="Why names matter">
              Staff see patients whose facility name matches theirs exactly. If one hospital appears under two spellings, merge them so its staff see all of its patients.
            </Callout>
          </View>
          <View style={{ gap: 10, marginTop: 16 }}>
            {rows.length === 0 ? <Card><EmptyState icon="business-outline" title="No facilities yet" /></Card> : rows.map((r) => (
              <Card key={r.name}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
                  <View style={{ flex: 1, minWidth: 200 }}>
                    <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>{r.name}</Text>
                    <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>
                      {`${r.staff} staff · ${r.patients} patients (${r.admitted} admitted) · ${r.lab_results} lab results · ${r.antibiotic_entries} antibiotic entries`}
                      {r.last_activity ? ` · last activity ${formatUgandaDate(r.last_activity)}` : ""}
                    </Text>
                  </View>
                  {r.pending_staff ? <Badge label={`${r.pending_staff} pending`} tone="warning" /> : null}
                  {r.antibiotic_entries && !r.patient_day_months ? <Badge label="No patient-days" tone="warning" /> : null}
                  <Button size="sm" variant="ghost" icon="create-outline" label="Rename / merge" onPress={() => setOpen(open === r.name ? null : r.name)} />
                </View>
                {open === r.name ? (
                  <RenamePanel from={r.name} others={rows.map((x) => x.name).filter((n) => n !== r.name)}
                    onDone={(text, ok) => { setNotice({ tone: ok ? "success" : "danger", text }); if (ok) { setOpen(null); qc.invalidateQueries(); } }} />
                ) : null}
              </Card>
            ))}
          </View>
        </>
      )}
    </Screen>
  );
}

function RenamePanel({ from, others, onDone }: { from: string; others: string[]; onDone: (text: string, ok: boolean) => void }) {
  const [mode, setMode] = useState<"merge" | "rename">(others.length ? "merge" : "rename");
  const [target, setTarget] = useState("");
  const [name, setName] = useState(from);
  const [busy, setBusy] = useState(false);
  const to = mode === "merge" ? target : name.trim();
  const run = async () => {
    const msg = mode === "merge"
      ? `Move every staff account, patient, lab result and antibiotic entry from "${from}" to "${to}"? This cannot be undone.`
      : `Rename "${from}" to "${to}" everywhere?`;
    if (!(await confirmAction(mode === "merge" ? "Merge facilities" : "Rename facility", msg, mode === "merge" ? "Merge" : "Rename"))) return;
    setBusy(true);
    try {
      const r = await api.renameFacility(from, to);
      onDone(`${r.records_updated} records now use "${to}".`, true);
    } catch (e: any) {
      onDone(e?.message ?? "Could not rename.", false);
    } finally { setBusy(false); }
  };
  return (
    <View style={{ marginTop: 12, gap: 4 }}>
      <Field label="Action">
        <Select value={mode} onChange={(m) => setMode(m as any)} title="Action" options={[
          ...(others.length ? [{ value: "merge", label: "Merge into another facility", description: "For a misspelt duplicate" }] : []),
          { value: "rename", label: "Rename", description: "Correct the spelling everywhere" },
        ]} />
      </Field>
      {mode === "merge" ? (
        <Field label="Merge into"><Select value={target} onChange={setTarget} options={others.map((o) => ({ value: o, label: o }))} searchable title="Merge into" placeholder="Choose the correct facility" /></Field>
      ) : (
        <Field label="New name"><Input value={name} onChangeText={setName} maxLength={120} /></Field>
      )}
      <View style={{ flexDirection: "row" }}>
        <Button size="sm" label={mode === "merge" ? "Merge" : "Rename"} icon="checkmark" loading={busy} onPress={run}
          disabled={!to || to === from || to.length < 2} />
      </View>
    </View>
  );
}
