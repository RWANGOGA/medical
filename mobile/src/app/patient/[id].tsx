import React, { useState } from "react";
import { Alert, Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, Course, PatientRecord } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import {
  AwareBadge, Badge, Button, Callout, Card, Chips, EmptyState, ErrorState, Field, Input, KeyValue,
  LoadingState, PageHeader, Section,
} from "../../components/ui";
import { formatUgandaDate, formatUgandaDateTime } from "../../constants/uganda";

const STATUS_TONE: Record<string, any> = { admitted: "primary", discharged: "success", transferred: "info", died: "neutral" };
const STATUS_LABEL: Record<string, string> = { admitted: "Admitted", discharged: "Discharged", transferred: "Transferred", died: "Died" };

const THIRD_GEN = ["ceftriaxone", "cefotaxime", "ceftazidime"];
const CARBAPENEMS = ["meropenem", "imipenem", "ertapenem"];

/** Derive CDS inputs from the latest isolate instead of free-text guesses. */
function cdsParams(record: PatientRecord) {
  const p = record.patient;
  const lab = record.labs[0];
  const sus = lab?.susceptibility ?? {};
  const isR = (drugs: string[]) => Object.entries(sus).some(([d, v]) => v === "R" && drugs.includes(d.toLowerCase()));
  const enterobacterales = ["ecoli", "kpneumo", "ecloacae", "styphi", "shigella"].includes(lab?.organism_id ?? "");
  const site = (p.infection_site || "").toLowerCase();
  const siteKey =
    site.includes("urin") ? "urinary" : site.includes("blood") ? "blood" : site.includes("resp") || site.includes("lung") ? "respiratory"
      : site.includes("skin") || site.includes("wound") ? "skin" : site.includes("abdom") ? "intra-abdominal"
        : site.includes("cns") || site.includes("mening") ? "cns" : "";
  return {
    prefill_organism: lab?.organism_id ?? "",
    prefill_allergy: String((p.allergies ?? []).some((a: string) => /penicillin|beta|amoxi|ampi/i.test(a))),
    prefill_pregnant: String((p.pregnancy_status || "").toLowerCase() === "pregnant"),
    prefill_renal: String(!/normal/i.test(p.renal_function || "Normal")),
    prefill_site: siteKey,
    prefill_esbl: String(enterobacterales && isR(THIRD_GEN)),
    prefill_carbapenemase: String(enterobacterales && isR(CARBAPENEMS)),
    prefill_mrsa: String(lab?.organism_id === "saureus" && isR(["oxacillin", "cefoxitin", "cloxacillin", "methicillin"])),
    prefill_susceptibility: Object.entries(sus).map(([d, v]) => `${d}: ${v}`).join(", "),
    prefill_patient: String(p.id),
  };
}

export default function PatientRecordScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const router = useRouter();
  const { colors } = useTheme();
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["patient-record", id], queryFn: () => api.getPatientRecord(id!), enabled: !!id });
  const [starting, setStarting] = useState(false);

  const refresh = () => {
    qc.invalidateQueries({ queryKey: ["patient-record", id] });
    qc.invalidateQueries({ queryKey: ["reviews-due"] });
    qc.invalidateQueries({ queryKey: ["patients"] });
  };

  if (q.isLoading) return <Screen><LoadingState label="Opening patient record…" /></Screen>;
  if (q.isError || !q.data) {
    return (
      <Screen>
        <PageHeader title="Patient" back="/patients" />
        <ErrorState message={(q.error as any)?.message} onRetry={() => q.refetch()} />
      </Screen>
    );
  }

  const { patient: p, labs, courses, summary } = q.data;
  const status = p.status || "admitted";
  const active = courses.filter((c) => c.status === "active");
  const past = courses.filter((c) => c.status !== "active");
  const allergies: string[] = p.allergies ?? [];

  return (
    <Screen refreshing={q.isFetching} onRefresh={() => q.refetch()}>
      <PageHeader
        back="/patients"
        eyebrow={STATUS_LABEL[status] ?? status}
        title={p.name}
        subtitle={[`${p.age} y`, p.sex, p.hospital_number || null, p.weight_kg ? `${p.weight_kg} kg` : null, p.ward || null, p.hospital].filter(Boolean).join(" · ")}
        actions={
          <>
            <Button label="Decision support" icon="medkit-outline" onPress={() => router.push({ pathname: "/cds", params: cdsParams(q.data) } as any)} />
            <Button label="Edit" icon="create-outline" variant="secondary" onPress={() => router.push(`/add-patient?editId=${p.id}`)} />
          </>
        }
      />

      <View style={{ gap: 8, marginBottom: 20 }}>
        {allergies.length ? (
          <Callout tone="danger" title={`Allergy: ${allergies.join(", ")}`}>
            Check every new prescription against the recorded allergies.
          </Callout>
        ) : null}
        {summary.mismatches ? (
          <Callout tone="danger" title="Active antibiotic the organism is resistant to">
            The latest isolate is resistant to at least one active course. Review and switch to an agent the organism is susceptible to.
          </Callout>
        ) : null}
        {summary.reviews_due ? (
          <Callout tone="warning" title={`${summary.reviews_due} antibiotic time-out${summary.reviews_due > 1 ? "s" : ""} due`}>
            Review at 48–72 hours: continue, narrow to culture results, switch IV to oral, or stop.
          </Callout>
        ) : null}
        {(p.pregnancy_status || "").toLowerCase() === "pregnant" ? (
          <Callout tone="info" title="Pregnant">Avoid fluoroquinolones, tetracyclines and aminoglycosides unless no alternative.</Callout>
        ) : null}
      </View>

      <View style={styles.cols}>
        <View style={[styles.col, { flexGrow: 2 }]}>
          <Section
            title={`Antibiotic courses${active.length ? ` · ${active.length} active` : ""}`}
            action={status === "admitted" && !starting ? <Button size="sm" icon="add" label="Start course" onPress={() => setStarting(true)} /> : null}
          >
            {starting ? <StartCourse patientId={p.id} onDone={() => { setStarting(false); refresh(); }} onCancel={() => setStarting(false)} /> : null}
            {active.length === 0 && !starting ? (
              <Card><EmptyState icon="medical-outline" title="No active antibiotics" message="Start a course to track days of therapy and the 48–72 h review." /></Card>
            ) : null}
            <View style={{ gap: 10 }}>
              {active.map((c) => <CourseCard key={c.id} course={c} patientId={p.id} onChange={refresh} />)}
            </View>
          </Section>

          {past.length ? (
            <Section title="Previous courses">
              <Card padded={false}>
                {past.map((c, i) => (
                  <View key={c.id ?? i} style={[styles.pastRow, { borderBottomColor: colors.border }]}>
                    <View style={{ flex: 1 }}>
                      <Text style={[styles.courseTitle, { color: colors.text }]}>{c.drug}</Text>
                      <Text style={[styles.meta, { color: colors.subtext }]}>
                        {c.legacy
                          ? `${c.date ?? ""}${c.note ? ` · ${c.note}` : ""}`
                          : `${formatUgandaDate(c.start_date!)} – ${c.end_date ? formatUgandaDate(c.end_date) : "?"} · ${c.days_on_therapy ?? "?"} days · ${c.stop_reason ?? "stopped"}`}
                      </Text>
                    </View>
                    {c.outcome && c.outcome !== "unknown" && c.outcome !== "current" ? (
                      <Badge label={c.outcome} tone={/fail/.test(c.outcome) ? "danger" : /cur|succ|improv/.test(c.outcome) ? "success" : "neutral"} />
                    ) : null}
                  </View>
                ))}
              </Card>
            </Section>
          ) : null}

          <Section
            title={`Microbiology${labs.length ? ` · ${labs.length}` : ""}`}
            action={<Button size="sm" variant="secondary" icon="flask-outline" label="Add result"
              onPress={() => router.push({ pathname: "/add-lab-result", params: { patientId: String(p.id), patientName: p.name } } as any)} />}
          >
            {labs.length === 0 ? (
              <Card><EmptyState icon="flask-outline" title="No cultures recorded"
                message={p.culture_results ? `Notes: ${p.culture_results}` : "Send cultures before antibiotics where possible and record the result here."} /></Card>
            ) : (
              <View style={{ gap: 10 }}>
                {labs.map((l) => (
                  <Card key={l.id}>
                    <View style={styles.labHead}>
                      <Text style={[styles.courseTitle, { color: colors.text, fontStyle: "italic" }]}>{l.organism}</Text>
                      <Text style={[styles.meta, { color: colors.subtext }]}>{l.specimen} · {formatUgandaDate(l.collection_date)}</Text>
                    </View>
                    <View style={styles.susGrid}>
                      {Object.entries(l.susceptibility).map(([drug, v]) => (
                        <View key={drug} style={[styles.sus, { borderColor: colors.border }]}>
                          <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>{drug}</Text>
                          <Badge label={v} tone={v === "S" ? "success" : v === "I" ? "warning" : "danger"} />
                        </View>
                      ))}
                    </View>
                    {!l.is_first_isolate ? <Text style={[styles.meta, { color: colors.subtext, marginTop: 8 }]}>Repeat isolate, excluded from the antibiogram</Text> : null}
                  </Card>
                ))}
              </View>
            )}
          </Section>
        </View>

        <View style={[styles.col, { flexGrow: 1 }]}>
          <Section title="Clinical summary">
            <Card>
              <KeyValue label="Diagnosis" value={p.diagnosis || "—"} />
              <KeyValue label="Infection site" value={p.infection_site || "—"} />
              <KeyValue label="Allergies" value={allergies.length ? allergies.join(", ") : "None recorded"} tone={allergies.length ? "danger" : undefined} />
              <KeyValue label="Pregnancy" value={p.pregnancy_status || "—"} />
              <KeyValue label="Renal function" value={p.renal_function || "—"} tone={/normal/i.test(p.renal_function || "Normal") ? undefined : "warning"} />
              <KeyValue label="Liver function" value={p.liver_function || "—"} />
              <KeyValue label="Immunocompromised" value={p.immunocompromised ? "Yes" : "No"} />
              <KeyValue label="Date of birth" value={p.date_of_birth || "Not recorded (age estimated)"} />
              <KeyValue label="Hospital number" value={p.hospital_number || "—"} />
              <KeyValue label="National ID" value={p.national_id || "—"} />
              <KeyValue label="Admitted" value={p.admission_date || "—"} />
              <KeyValue label="Registered" value={`${formatUgandaDate(p.created_at)}${p.entered_by ? ` by ${p.entered_by}` : ""}`} />
            </Card>
          </Section>
          <Section title="Episode">
            <EpisodeCard patient={p} onChange={refresh} />
          </Section>
        </View>
      </View>
    </Screen>
  );
}

/* ------------------------------------------------------------------ */

function StartCourse({ patientId, onDone, onCancel }: { patientId: number; onDone: () => void; onCancel: () => void }) {
  const [drug, setDrug] = useState("");
  const [dose, setDose] = useState("");
  const [route, setRoute] = useState<"IV" | "PO" | "IM" | "Other">("IV");
  const [frequency, setFrequency] = useState("");
  const [indication, setIndication] = useState("");
  const [type, setType] = useState<"empirical" | "targeted" | "prophylaxis">("empirical");
  const [days, setDays] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const abx = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const matches = drug.length >= 2
    ? (abx.data ?? []).filter((a: any) => a.generic_name.toLowerCase().includes(drug.toLowerCase())).slice(0, 5)
    : [];

  const submit = async () => {
    if (drug.trim().length < 2) { setError("Enter the antibiotic name"); return; }
    setBusy(true);
    try {
      await api.startCourse(patientId, {
        drug: drug.trim(), dose, route, frequency, indication, therapy_type: type,
        planned_days: days ? Number(days) : null,
      });
      onDone();
    } catch (e: any) {
      setError(e?.message ?? "Could not start the course");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginBottom: 12 }}>
      <Field label="Antibiotic" required error={error}>
        <Input value={drug} onChangeText={(t) => { setDrug(t); setError(null); }} placeholder="e.g. Ceftriaxone" autoFocus />
      </Field>
      {matches.length && !matches.some((m: any) => m.generic_name === drug) ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: -6, marginBottom: 12 }}>
          {matches.map((m: any) => (
            <Pressable key={m.id} onPress={() => setDrug(m.generic_name)}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                <Badge label={m.generic_name} tone="primary" />
                <AwareBadge category={m.aware_category} />
              </View>
            </Pressable>
          ))}
        </View>
      ) : null}
      <View style={styles.formRow}>
        <View style={{ flex: 1 }}><Field label="Dose"><Input value={dose} onChangeText={setDose} placeholder="2 g" /></Field></View>
        <View style={{ flex: 1 }}><Field label="Frequency"><Input value={frequency} onChangeText={setFrequency} placeholder="once daily" /></Field></View>
        <View style={{ width: 110 }}><Field label="Planned days"><Input value={days} onChangeText={(t) => setDays(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="7" /></Field></View>
      </View>
      <Field label="Route"><Chips options={["IV", "PO", "IM", "Other"] as const} value={route} onChange={setRoute} /></Field>
      <Field label="Therapy type" hint="Empirical courses must be reviewed once culture results are back.">
        <Chips options={["empirical", "targeted", "prophylaxis"] as const} value={type} onChange={setType}
          getLabel={(v) => v[0].toUpperCase() + v.slice(1)} />
      </Field>
      <Field label="Indication"><Input value={indication} onChangeText={setIndication} placeholder="e.g. Pyelonephritis" /></Field>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label="Start course" icon="checkmark" onPress={submit} loading={busy} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </Card>
  );
}

const DECISIONS = ["continue", "de-escalate", "iv-to-oral", "escalate", "stop"] as const;
const DECISION_LABEL: Record<string, string> = {
  continue: "Continue", "de-escalate": "Narrow (de-escalate)", "iv-to-oral": "Switch IV → oral", escalate: "Escalate", stop: "Stop",
};
const STOP_REASONS = ["completed", "no-infection", "switched", "adverse-event", "failure", "other"] as const;
const OUTCOMES = ["cured", "improved", "failed", "unknown"] as const;

function CourseCard({ course: c, patientId, onChange }: { course: Course; patientId: number; onChange: () => void }) {
  const { colors } = useTheme();
  const [mode, setMode] = useState<"none" | "review" | "stop">("none");
  const [decision, setDecision] = useState<(typeof DECISIONS)[number]>("continue");
  const [newDrug, setNewDrug] = useState("");
  const [note, setNote] = useState("");
  const [reason, setReason] = useState<(typeof STOP_REASONS)[number]>("completed");
  const [outcome, setOutcome] = useState<(typeof OUTCOMES)[number]>("improved");
  const [busy, setBusy] = useState(false);

  const run = async (fn: () => Promise<any>) => {
    setBusy(true);
    try { await fn(); setMode("none"); onChange(); }
    catch (e: any) { Alert.alert("Not saved", e?.message ?? "Please try again."); }
    finally { setBusy(false); }
  };

  const day = c.days_on_therapy ?? 1;
  const reviewTone = c.review_state === "overdue" ? "danger" : c.review_state === "due" ? "warning" : c.review_state === "done" ? "success" : "neutral";
  const reviewLabel = c.review_state === "overdue" ? "Review overdue" : c.review_state === "due" ? "Review due" : c.review_state === "done" ? "Reviewed" : "Review at 48 h";

  return (
    <Card style={c.mismatch ? { borderColor: colors.danger } : undefined}>
      <View style={styles.courseHead}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text style={[styles.courseTitle, { color: colors.text }]}>{c.drug}</Text>
            <AwareBadge category={c.aware} />
            {c.mismatch ? <Badge label="Organism resistant" tone="danger" icon="alert-circle" /> : null}
          </View>
          <Text style={[styles.meta, { color: colors.subtext }]}>
            {[c.dose, c.route, c.frequency].filter(Boolean).join(" · ") || c.route}
            {c.indication ? ` · ${c.indication}` : ""} · {c.therapy_type}
          </Text>
        </View>
        <View style={{ alignItems: "flex-end", gap: 4 }}>
          <Text style={[styles.day, { color: colors.text }]}>Day {day}{c.planned_days ? ` / ${c.planned_days}` : ""}</Text>
          <Badge label={reviewLabel} tone={reviewTone as any} />
        </View>
      </View>
      <Text style={[styles.meta, { color: colors.subtext, marginTop: 6 }]}>
        Started {formatUgandaDateTime(c.start_date!)}{c.prescribed_by ? ` by ${c.prescribed_by}` : ""}
      </Text>
      {c.reviews?.length ? (
        <View style={[styles.reviewLog, { backgroundColor: colors.surfaceAlt }]}>
          {c.reviews.map((r, i) => (
            <Text key={i} style={{ color: colors.text, fontSize: 12, lineHeight: 18 }}>
              <Text style={{ fontWeight: "700" }}>{DECISION_LABEL[r.decision] ?? r.decision}</Text>
              {r.new_drug ? ` → ${r.new_drug}` : ""} · {r.by}, {formatUgandaDateTime(r.at)}{r.note ? ` · ${r.note}` : ""}
            </Text>
          ))}
        </View>
      ) : null}

      {mode === "none" ? (
        <View style={{ flexDirection: "row", gap: 8, marginTop: 12 }}>
          <Button size="sm" label="48–72 h review" icon="timer-outline" variant={c.review_state === "due" || c.review_state === "overdue" ? "primary" : "secondary"} onPress={() => setMode("review")} />
          <Button size="sm" label="Stop" variant="secondary" icon="stop-circle-outline" onPress={() => setMode("stop")} />
        </View>
      ) : null}

      {mode === "review" ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Decision"><Chips options={DECISIONS} value={decision} onChange={setDecision} getLabel={(d) => DECISION_LABEL[d]} /></Field>
          {decision === "de-escalate" || decision === "escalate" ? (
            <Field label="New antibiotic" hint="The current course is closed and the new one starts now.">
              <Input value={newDrug} onChangeText={setNewDrug} placeholder="e.g. Nitrofurantoin" />
            </Field>
          ) : null}
          <Field label="Note"><Input value={note} onChangeText={setNote} placeholder="e.g. Afebrile 48 h, culture E. coli S to nitrofurantoin" /></Field>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button size="sm" label="Save review" loading={busy}
              onPress={() => run(() => api.reviewCourse(patientId, c.id!, { decision, note, new_drug: newDrug || undefined }))} />
            <Button size="sm" label="Cancel" variant="secondary" onPress={() => setMode("none")} />
          </View>
        </View>
      ) : null}

      {mode === "stop" ? (
        <View style={{ marginTop: 12 }}>
          <Field label="Reason"><Chips options={STOP_REASONS} value={reason} onChange={setReason} getLabel={(r) => r.replace("-", " ")} /></Field>
          <Field label="Outcome"><Chips options={OUTCOMES} value={outcome} onChange={setOutcome} /></Field>
          <Field label="Note"><Input value={note} onChangeText={setNote} /></Field>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button size="sm" label="Stop course" variant="danger" loading={busy}
              onPress={() => run(() => api.stopCourse(patientId, c.id!, { reason, outcome, note }))} />
            <Button size="sm" label="Cancel" variant="secondary" onPress={() => setMode("none")} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

function EpisodeCard({ patient, onChange }: { patient: any; onChange: () => void }) {
  const { colors } = useTheme();
  const status = patient.status || "admitted";
  const [next, setNext] = useState<"discharged" | "transferred" | "died" | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const save = async (s: string) => {
    setBusy(true);
    try { await api.updateEpisode(patient.id, { status: s, outcome_note: note }); setNext(null); onChange(); }
    catch (e: any) { Alert.alert("Not saved", e?.message ?? "Please try again."); }
    finally { setBusy(false); }
  };

  return (
    <Card>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={{ color: colors.text, fontWeight: "600" }}>Status</Text>
        <Badge label={STATUS_LABEL[status] ?? status} tone={STATUS_TONE[status]} />
      </View>
      {patient.outcome_note ? <Text style={[styles.meta, { color: colors.subtext, marginTop: 8 }]}>{patient.outcome_note}</Text> : null}
      {status === "admitted" ? (
        next ? (
          <View style={{ marginTop: 12 }}>
            <Field label={`${STATUS_LABEL[next]} note`} hint="Active antibiotic courses will be closed.">
              <Input value={note} onChangeText={setNote} multiline placeholder={next === "discharged" ? "e.g. Discharged on oral nitrofurantoin to complete 5 days" : ""} />
            </Field>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button size="sm" label={`Confirm ${STATUS_LABEL[next].toLowerCase()}`} variant={next === "died" ? "danger" : "primary"} loading={busy} onPress={() => save(next)} />
              <Button size="sm" label="Cancel" variant="secondary" onPress={() => setNext(null)} />
            </View>
          </View>
        ) : (
          <View style={{ flexDirection: "row", gap: 6, marginTop: 12, flexWrap: "wrap" }}>
            <Button size="sm" label="Discharge" variant="secondary" onPress={() => setNext("discharged")} />
            <Button size="sm" label="Transfer" variant="secondary" onPress={() => setNext("transferred")} />
            <Button size="sm" label="Record death" variant="ghost" onPress={() => setNext("died")} />
          </View>
        )
      ) : (
        <View style={{ marginTop: 12 }}>
          <Button size="sm" label="Readmit" variant="secondary" loading={busy} onPress={() => save("admitted")} />
        </View>
      )}
    </Card>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: "row", flexWrap: "wrap", gap: 24 },
  col: { flexGrow: 1, flexBasis: 300, flexShrink: 1, minWidth: 0 },
  courseHead: { flexDirection: "row", gap: 12, alignItems: "flex-start" },
  courseTitle: { fontSize: 15, fontWeight: "700" },
  meta: { fontSize: 12, marginTop: 3, lineHeight: 17 },
  day: { fontSize: 13, fontWeight: "700" },
  reviewLog: { borderRadius: 8, padding: 10, marginTop: 10, gap: 4 },
  pastRow: { flexDirection: "row", alignItems: "center", gap: 10, padding: 14, borderBottomWidth: StyleSheet.hairlineWidth },
  labHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "baseline", flexWrap: "wrap", gap: 6, marginBottom: 10 },
  susGrid: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
  sus: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderRadius: 8, paddingLeft: 10, paddingRight: 4, paddingVertical: 4 },
  formRow: { flexDirection: "row", gap: 10 },
});
