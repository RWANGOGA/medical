import { useEffect, useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { WizardFrame } from "../components/wizard";
import { Badge, Button, Callout, Card, Chips, Field, Input } from "../components/ui";
import { UGANDA_LAB_SPECIMENS } from "../constants/uganda";
import { AST_PANELS, EXTRA_AST_AGENTS, panelFor, phenotypeFlags } from "../constants/ast-panels";
import { daysBetween, kampalaDate, pastDateProblem } from "../utils/dates";
import {
  AdmissionSection, DuplicateWarning, IdentitySection, PatientDraft, emptyDraft, pruneErrors, toPayload, validateAdmission, validateIdentity,
} from "../features/patients/PatientForm";

const STEPS = [
  { key: "patient", title: "Patient", hint: "Who was the sample taken from? Results are always linked to a registered patient." },
  { key: "specimen", title: "Specimen", hint: "What was sent to the lab, and when it was collected." },
  { key: "organism", title: "Organism", hint: "The organism the laboratory isolated." },
  { key: "results", title: "Susceptibility", hint: "S, I or R for each agent the lab tested. Leave untested agents blank." },
  { key: "review", title: "Review & save", hint: "Check everything before it updates the patient record and the antibiogram." },
];

const COMMON_SPECIMENS = ["Urine", "Blood", "Sputum", "Wound swab", "Cerebrospinal fluid"];
const ORIGINS = ["community", "hospital-onset", "healthcare-associated", "unknown"] as const;
const ORIGIN_LABEL: Record<string, string> = {
  community: "Community", "hospital-onset": "Hospital-onset", "healthcare-associated": "Healthcare-associated", unknown: "Not known",
};
const STANDARDS = ["CLSI M100", "EUCAST", "Other", ""] as const;
const SHORT: Record<string, string> = {
  ecoli: "E. coli", kpneumo: "K. pneumoniae", saureus: "S. aureus", pseudo: "P. aeruginosa", efaecium: "E. faecium",
  ecloacae: "E. cloacae", abaumannii: "A. baumannii", smaltophilia: "S. maltophilia", styphi: "S. Typhi",
  shigella: "Shigella", gonorrhoeae: "N. gonorrhoeae", pneumoniae: "S. pneumoniae",
};

export default function AddLabResultScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ patientId?: string }>();

  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<null | { id: number; repeat: boolean; offline: boolean; flags: string[] }>(null);

  // Step 1 · patient
  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients });
  const [patient, setPatient] = useState<any | null>(null);
  const [mode, setMode] = useState<"search" | "new">("search");
  const [query, setQuery] = useState("");
  const [draft, setDraft] = useState<PatientDraft>(emptyDraft());
  const [pErrors, setPErrors] = useState<Record<string, string>>({});
  const [dupes, setDupes] = useState<any[] | null>(null);
  const [dupesIgnored, setDupesIgnored] = useState(false);

  // Step 2 · specimen
  const [specimen, setSpecimen] = useState("");
  const [moreSpecimens, setMoreSpecimens] = useState(false);
  const [date, setDate] = useState(kampalaDate());
  const [labNumber, setLabNumber] = useState("");
  const [ward, setWard] = useState("");
  const [origin, setOrigin] = useState<(typeof ORIGINS)[number] | "">("");
  const [standard, setStandard] = useState<(typeof STANDARDS)[number]>("");
  const [standardOther, setStandardOther] = useState("");
  const [sErrors, setSErrors] = useState<Record<string, string>>({});

  // Steps 3–4 · organism and results
  const organisms = useQuery({ queryKey: ["organisms-public"], queryFn: api.getOrganismsPublic });
  const antibiotics = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const [organismId, setOrganismId] = useState("");
  const [orgQuery, setOrgQuery] = useState("");
  const [results, setResults] = useState<Record<string, string>>({});
  const [extraAgents, setExtraAgents] = useState<string[]>([]);
  const [agentQuery, setAgentQuery] = useState("");

  const choosePatient = (p: any) => {
    setPatient(p);
    setWard(p.ward ?? "");
    setDupes(null);
    setError(null);
  };

  // Arriving from a patient record: start with that patient linked.
  useEffect(() => {
    if (params.patientId && !patient && patients.data) {
      const p = patients.data.find((x: any) => String(x.id) === String(params.patientId));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time prefill from the route
      if (p) choosePatient(p);
    }
  }, [params.patientId, patients.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (q.length < 2) return [];
    return (patients.data ?? []).filter((p: any) =>
      [p.name, p.national_id, p.hospital_number].some((v) => (v ?? "").toLowerCase().includes(q))
    ).slice(0, 6);
  }, [patients.data, query]);

  const visiblePErrors = pruneErrors(pErrors, draft);

  /* --------------------------- infection origin --------------------------- */
  const admitted = patient?.admission_date || "";
  const autoOrigin = admitted && !pastDateProblem(date) ? (daysBetween(admitted, date) > 2 ? "hospital-onset" : "community") : "";
  const effectiveOrigin = origin || autoOrigin || "unknown";

  /* ------------------------------ navigation ------------------------------ */
  const go = (i: number) => { setStep(i); setMaxReached((m) => Math.max(m, i)); setError(null); };

  const tested = Object.entries(results).filter(([, v]) => v);
  const flags = organismId ? phenotypeFlags(organismId, results) : [];

  const next = async () => {
    setError(null);
    if (step === 0) {
      if (patient) return go(1);
      if (mode === "search") { setError("Choose the patient, or register a new one"); return; }
      const e = { ...validateIdentity(draft), ...validateAdmission(draft) };
      setPErrors(e);
      if (Object.keys(e).length) { setError("Complete the highlighted fields"); return; }
      setBusy(true);
      try {
        if (!dupesIgnored) {
          const payload = toPayload(draft);
          const check = await api.checkDuplicate({
            name: payload.name, age: payload.age, sex: payload.sex, national_id: payload.national_id,
            hospital_number: payload.hospital_number, date_of_birth: payload.date_of_birth,
          });
          if (check?.matches?.length) { setDupes(check.matches); return; }
        }
        const created: any = await api.createPatient(toPayload(draft, user?.hospital));
        if (!created?.id || created.id < 0) {
          setError("Registering a new patient needs an internet connection. Try again when you are back online.");
          return;
        }
        qc.invalidateQueries({ queryKey: ["patients"] });
        choosePatient(created);
        go(1);
      } catch (e: any) {
        setError(e?.message ?? "Could not register the patient");
      } finally {
        setBusy(false);
      }
      return;
    }
    if (step === 1) {
      const e: Record<string, string> = {};
      if (!specimen) e.specimen = "Choose the specimen";
      const dp = pastDateProblem(date, { earliest: "2000-01-01" });
      if (dp) e.date = dp;
      else if (patient?.date_of_birth && date < patient.date_of_birth) e.date = "Before the patient's date of birth";
      if (labNumber && !/^[A-Za-z0-9/_-]{2,40}$/.test(labNumber.trim())) e.labNumber = "Letters, numbers, - / _ only";
      setSErrors(e);
      if (Object.keys(e).length) { setError("Complete the highlighted fields"); return; }
      return go(2);
    }
    if (step === 2) {
      if (!organismId) { setError("Choose the organism"); return; }
      return go(3);
    }
    if (step === 3) {
      if (!tested.length) { setError("Enter at least one S, I or R result"); return; }
      return go(4);
    }
    if (step === 4) return save();
  };

  const save = async () => {
    setBusy(true);
    try {
      const res: any = await api.addLabResult({
        patient_id: patient.id,
        organism_id: organismId,
        specimen,
        collection_date: date,
        lab_number: labNumber.trim(),
        susceptibility: Object.fromEntries(tested),
        infection_origin: effectiveOrigin,
        ast_standard: standard === "Other" ? standardOther.trim() : standard,
        unit: ward.trim(),
      });
      for (const key of ["abx-stats", "surveillance-quality", "antibiogram-stratified", "organism-resistance", "trends",
        "indicators", "alerts", "recent-labs", "patient-record", "report-summary", "organisms-public"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
      setDone({ id: res?.id, repeat: res?.is_first_isolate === false, offline: typeof res?.id === "number" && res.id < 0, flags: flags.map((f) => f.text) });
    } catch (e: any) {
      setError(e?.message ?? "Could not save the result");
    } finally {
      setBusy(false);
    }
  };

  const anotherOrganism = () => {
    setDone(null); setOrganismId(""); setResults({}); setExtraAgents([]); setLabNumber("");
    setMaxReached(2); setStep(2);
  };
  const startOver = () => {
    setDone(null); setPatient(null); setMode("search"); setQuery(""); setDraft(emptyDraft()); setDupes(null); setDupesIgnored(false);
    setSpecimen(""); setDate(kampalaDate()); setLabNumber(""); setWard(""); setOrigin(""); setOrganismId(""); setResults({});
    setExtraAgents([]); setMaxReached(0); setStep(0);
  };

  /* -------------------------------- steps -------------------------------- */

  const patientStep = patient ? (
    <Card>
      <View style={styles.linked}>
        <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
          <Ionicons name="person" size={20} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16 }}>{patient.name}</Text>
          <Text style={{ color: colors.subtext, fontSize: 13 }}>
            {[`${patient.age}y`, patient.sex, patient.hospital_number || patient.national_id, patient.ward, patient.hospital].filter(Boolean).join(" · ")}
          </Text>
          <Text style={{ color: colors.subtext, fontSize: 13 }}>{patient.diagnosis}{patient.admission_date ? ` · admitted ${patient.admission_date}` : ""}</Text>
        </View>
        <Button size="sm" variant="secondary" label="Change" onPress={() => { setPatient(null); setMaxReached(0); }} />
      </View>
    </Card>
  ) : (
    <View style={{ gap: 14 }}>
      <Chips options={["search", "new"] as const} value={mode} onChange={(m) => { setMode(m); setError(null); }}
        getLabel={(m) => (m === "search" ? "Find a registered patient" : "Register a new patient")} />
      {mode === "search" ? (
        <Card>
          <Field label="Search" hint="Name, national ID or hospital number">
            <Input value={query} onChangeText={setQuery} placeholder="e.g. Okello, CM90…, IP-2026-…" autoFocus accessibilityLabel="Search patients" />
          </Field>
          {matches.map((p: any) => (
            <Pressable key={p.id} onPress={() => choosePatient(p)} accessibilityRole="button"
              style={({ pressed }) => [styles.result, { borderColor: colors.border }, pressed && { backgroundColor: colors.surfaceAlt }]}>
              <View style={{ flex: 1 }}>
                <Text style={{ color: colors.text, fontWeight: "700" }}>{p.name}</Text>
                <Text style={{ color: colors.subtext, fontSize: 12 }}>
                  {[`${p.age}y`, p.sex, p.hospital_number || p.national_id, p.ward, p.diagnosis].filter(Boolean).join(" · ")}
                </Text>
              </View>
              <Ionicons name="chevron-forward" size={16} color={colors.subtext} />
            </Pressable>
          ))}
          {query.trim().length >= 2 && !matches.length ? (
            <View style={{ gap: 8 }}>
              <Text style={{ color: colors.subtext, fontSize: 13 }}>No registered patient matches “{query.trim()}”.</Text>
              <Button size="sm" label="Register this patient" icon="person-add-outline"
                onPress={() => { setMode("new"); setDraft((d) => ({ ...d, name: d.name || query.trim() })); }} />
            </View>
          ) : null}
        </Card>
      ) : (
        <>
          {dupes ? (
            <DuplicateWarning matches={dupes} onUse={(m) => { const full = (patients.data ?? []).find((p: any) => p.id === m.id) ?? m; choosePatient(full); }}
              onIgnore={() => { setDupes(null); setDupesIgnored(true); }} />
          ) : null}
          <Card>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Identity</Text>
            <IdentitySection draft={draft} set={(p) => { setDraft((d) => ({ ...d, ...p })); setDupesIgnored(false); }} errors={visiblePErrors} />
          </Card>
          <Card>
            <Text style={[styles.cardTitle, { color: colors.text }]}>Admission</Text>
            <AdmissionSection draft={draft} set={(p) => setDraft((d) => ({ ...d, ...p }))} errors={visiblePErrors} hospital={user?.hospital ?? ""} />
          </Card>
          <Text style={{ color: colors.subtext, fontSize: 12 }}>
            Allergies, weight and other clinical details can be completed on the patient record.
          </Text>
        </>
      )}
    </View>
  );

  const specimenStep = (
    <Card>
      <Field label="Specimen" required error={sErrors.specimen}>
        <Chips
          options={moreSpecimens ? UGANDA_LAB_SPECIMENS : (COMMON_SPECIMENS.includes(specimen) || !specimen ? COMMON_SPECIMENS : [...COMMON_SPECIMENS, specimen])}
          value={specimen} onChange={(v) => { setSpecimen(v); setSErrors((e) => ({ ...e, specimen: "" })); }} getLabel={(s) => (s === "Cerebrospinal fluid" ? "CSF" : s)} />
        {!moreSpecimens ? <Text style={[styles.link, { color: colors.primary }]} onPress={() => setMoreSpecimens(true)}>More specimen types</Text> : null}
      </Field>
      <View style={styles.row2}>
        <View style={{ minWidth: 240 }}>
          <Field label="Collection date" required error={sErrors.date}>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <View style={{ width: 140 }}><Input value={date} onChangeText={(v) => { setDate(v); setSErrors((e) => ({ ...e, date: "" })); }} invalid={!!sErrors.date} accessibilityLabel="Collection date" /></View>
              <Chips options={[kampalaDate(), kampalaDate(-1)]} value={date} onChange={setDate} getLabel={(d) => (d === kampalaDate() ? "Today" : "Yesterday")} />
            </View>
          </Field>
        </View>
        <View style={{ width: 220 }}>
          <Field label="Lab number" error={sErrors.labNumber} hint="Accession number on the lab report. Stops the same report being entered twice.">
            <Input value={labNumber} onChangeText={setLabNumber} autoCapitalize="characters" placeholder="e.g. MIC-2026-0421" invalid={!!sErrors.labNumber} />
          </Field>
        </View>
      </View>
      <Field label="Ward / unit at collection">
        <Input value={ward} onChangeText={setWard} placeholder="e.g. ICU" />
      </Field>
      <Field label="Infection origin">
        {autoOrigin && !origin ? (
          <View style={{ marginBottom: 8 }}>
            <Callout tone="info" title={`Classified automatically: ${ORIGIN_LABEL[autoOrigin]}`}>
              {`Collected ${daysBetween(admitted, date)} day(s) after admission on ${admitted}. WHO GLASS counts more than 2 days as hospital-onset.`}
            </Callout>
          </View>
        ) : !admitted ? (
          <Text style={{ color: colors.subtext, fontSize: 12, marginBottom: 8 }}>No admission date on the patient record, so the origin cannot be worked out automatically.</Text>
        ) : null}
        <Chips options={ORIGINS} value={effectiveOrigin} onChange={setOrigin} getLabel={(o) => ORIGIN_LABEL[o]} />
      </Field>
      <Field label="Breakpoint standard" hint="S/I/R depends on the standard the lab used.">
        <Chips options={STANDARDS} value={standard} onChange={setStandard} getLabel={(s) => s || "Not recorded"} />
        {standard === "Other" ? <View style={{ marginTop: 8 }}><Input value={standardOther} onChangeText={setStandardOther} placeholder="e.g. CLSI M100 Ed34" /></View> : null}
      </Field>
    </Card>
  );

  const orgOptions = (organisms.data ?? []).filter((o: any) => {
    const q = orgQuery.trim().toLowerCase();
    return !q || o.name.toLowerCase().includes(q) || (SHORT[o.id] ?? "").toLowerCase().includes(q);
  });
  const organismStep = (
    <Card>
      <View style={{ marginBottom: 12 }}><Input value={orgQuery} onChangeText={setOrgQuery} placeholder="Filter organisms" accessibilityLabel="Filter organisms" /></View>
      <View style={styles.orgGrid}>
        {orgOptions.map((o: any) => {
          const on = o.id === organismId;
          return (
            <Pressable key={o.id} accessibilityRole="radio" accessibilityState={{ selected: on }} accessibilityLabel={o.name}
              onPress={() => {
                if (o.id !== organismId) {
                  const keep = new Set(panelFor(o.id, specimen));
                  setResults((r) => Object.fromEntries(Object.entries(r).filter(([d]) => keep.has(d))));
                  setExtraAgents([]);
                }
                setOrganismId(o.id); setError(null);
              }}
              style={[styles.org, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}>
              <Text style={{ color: on ? colors.primary : colors.text, fontWeight: "700", fontStyle: "italic" }}>{SHORT[o.id] ?? o.name}</Text>
              <Text style={{ color: colors.subtext, fontSize: 11 }} numberOfLines={1}>{o.name} · {o.gram}</Text>
            </Pressable>
          );
        })}
      </View>
    </Card>
  );

  const panel = organismId ? panelFor(organismId, specimen) : [];
  const agents = [...panel, ...extraAgents.filter((a) => !panel.includes(a))];
  const allAgents = Array.from(new Set([...(antibiotics.data ?? []).map((a: any) => a.generic_name as string), ...EXTRA_AST_AGENTS])).sort();
  const agentMatches = agentQuery.trim().length >= 2
    ? allAgents.filter((a) => a.toLowerCase().includes(agentQuery.toLowerCase()) && !agents.includes(a)).slice(0, 6) : [];
  const setSir = (drug: string, v: string) => setResults((prev) => {
    const n = { ...prev };
    if (n[drug] === v) delete n[drug]; else n[drug] = v;
    return n;
  });

  const resultsStep = (
    <Card>
      <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 10 }}>
        {AST_PANELS[organismId]?.group} panel for {SHORT[organismId] ?? organismId} from {specimen.toLowerCase()}.
      </Text>
      <View style={[styles.table, { borderColor: colors.border }]}>
        {agents.map((drug, i) => (
          <View key={drug} style={[styles.sirRow, { borderTopColor: colors.border, borderTopWidth: i ? StyleSheet.hairlineWidth : 0 }]}>
            <Text style={{ flex: 1, color: colors.text, fontSize: 14 }} numberOfLines={1}>{drug}</Text>
            <View style={{ flexDirection: "row", gap: 6 }}>
              {["S", "I", "R"].map((v) => {
                const on = results[drug] === v;
                const tone = v === "S" ? colors.success : v === "I" ? colors.warning : colors.danger;
                return (
                  <Pressable key={v} onPress={() => setSir(drug, v)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                    accessibilityLabel={`${drug} ${v === "S" ? "susceptible" : v === "I" ? "intermediate" : "resistant"}`}
                    style={[styles.seg, { borderColor: on ? tone : colors.border, backgroundColor: on ? tone : colors.surface }]}>
                    <Text style={{ color: on ? "#fff" : colors.subtext, fontWeight: "800" }}>{v}</Text>
                  </Pressable>
                );
              })}
            </View>
          </View>
        ))}
      </View>
      <View style={{ marginTop: 10 }}>
        <Input value={agentQuery} onChangeText={setAgentQuery} placeholder="Add another agent tested…" accessibilityLabel="Add antibiotic" />
        {agentMatches.length ? (
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
            {agentMatches.map((a) => (
              <Pressable key={a} onPress={() => { setExtraAgents((x) => [...x, a]); setAgentQuery(""); }}><Badge label={`+ ${a}`} tone="primary" /></Pressable>
            ))}
          </View>
        ) : null}
      </View>
      {AST_PANELS[organismId]?.note ? <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 10 }}>{AST_PANELS[organismId]?.note}</Text> : null}
      {flags.length ? <View style={{ gap: 8, marginTop: 12 }}>{flags.map((f) => <Callout key={f.text} tone={f.tone}>{f.text}</Callout>)}</View> : null}
    </Card>
  );

  const section = (title: string, to: number, body: React.ReactNode) => (
    <Card>
      <View style={{ flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
        <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 0 }]}>{title}</Text>
        <Text style={[styles.link, { color: colors.primary, marginTop: 0 }]} onPress={() => go(to)}>Edit</Text>
      </View>
      {body}
    </Card>
  );
  const kv = (k: string, v: string) => (
    <View key={k} style={{ flexDirection: "row", paddingVertical: 4, gap: 12 }}>
      <Text style={{ color: colors.subtext, width: 130, fontSize: 13 }}>{k}</Text>
      <Text style={{ color: colors.text, flex: 1, fontSize: 13, fontWeight: "600" }}>{v || "—"}</Text>
    </View>
  );
  const reviewStep = patient ? (
    <View style={{ gap: 12 }}>
      {section("Patient", 0, <>{kv("Name", patient.name)}{kv("Age · sex", `${patient.age}y · ${patient.sex}`)}{kv("Hospital no.", patient.hospital_number || patient.national_id)}{kv("Facility", patient.hospital)}</>)}
      {section("Specimen", 1, <>{kv("Specimen", specimen)}{kv("Collected", date)}{kv("Lab number", labNumber)}{kv("Ward", ward)}{kv("Origin", ORIGIN_LABEL[effectiveOrigin])}{kv("Standard", standard === "Other" ? standardOther : standard)}</>)}
      {section("Organism & results", 2, (
        <>
          <Text style={{ color: colors.text, fontStyle: "italic", fontWeight: "700", marginBottom: 8 }}>{(organisms.data ?? []).find((o: any) => o.id === organismId)?.name}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            {tested.map(([d, v]) => <Badge key={d} label={`${d} ${v}`} tone={v === "S" ? "success" : v === "I" ? "warning" : "danger"} />)}
          </View>
          <Text style={[styles.link, { color: colors.primary }]} onPress={() => go(3)}>Edit results</Text>
        </>
      ))}
      {flags.map((f) => <Callout key={f.text} tone={f.tone}>{f.text}</Callout>)}
    </View>
  ) : null;

  const summary = [patient?.name, specimen || null, organismId ? SHORT[organismId] : null, tested.length ? `${tested.length} tested` : null]
    .filter(Boolean).join(" · ");

  if (done) {
    return (
      <WizardFrame title="Enter lab result" back steps={STEPS} current={4} maxReached={4} onJump={() => undefined} onNext={() => undefined} hideFooter>
        <Card>
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 12 }}>
            <Ionicons name={done.offline ? "cloud-offline-outline" : "checkmark-circle"} size={44} color={done.offline ? colors.info : colors.success} />
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "700", textAlign: "center" }}>
              {done.offline ? "Saved on this device" : done.repeat ? "Saved as a repeat isolate" : "Result saved"}
            </Text>
            <Text style={{ color: colors.subtext, fontSize: 14, textAlign: "center", maxWidth: 460, lineHeight: 20 }}>
              {done.offline ? "It will be sent when the connection returns."
                : done.repeat ? "It is on the patient record but excluded from resistance percentages (WHO GLASS first-isolate rule)."
                  : `On ${patient?.name}'s record. The antibiogram and alerts are updated.`}
            </Text>
            {done.flags.map((f) => <Callout key={f} tone="danger">{f}</Callout>)}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 12 }}>
            <Button label="Another organism, same specimen" icon="add" variant="secondary" onPress={anotherOrganism} />
            <Button label="Open patient record" icon="person-outline" onPress={() => router.replace(`/patient/${patient.id}`)} />
            <Button label="New lab result" variant="ghost" onPress={startOver} />
          </View>
        </Card>
      </WizardFrame>
    );
  }

  return (
    <WizardFrame
      title="Enter lab result"
      back={params.patientId ? `/patient/${params.patientId}` : true}
      steps={STEPS}
      current={step}
      maxReached={maxReached}
      onJump={go}
      onBack={() => go(step - 1)}
      onNext={next}
      nextLabel={step === 0 && !patient && mode === "new" ? "Register & continue" : step === 4 ? "Save result" : "Next"}
      nextIcon={step === 4 ? "checkmark" : "arrow-forward"}
      nextLoading={busy}
      summary={summary}
      error={error}
    >
      {step === 0 ? patientStep : step === 1 ? specimenStep : step === 2 ? organismStep : step === 3 ? resultsStep : reviewStep}
    </WizardFrame>
  );
}

const styles = StyleSheet.create({
  cardTitle: { fontSize: 15, fontWeight: "700", marginBottom: 12 },
  link: { fontSize: 13, fontWeight: "600", marginTop: 8 },
  linked: { flexDirection: "row", alignItems: "center", gap: 12 },
  avatar: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  result: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, padding: 12, marginTop: 8 },
  row2: { flexDirection: "row", flexWrap: "wrap", gap: 16 },
  orgGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  org: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10, minWidth: 140, flexGrow: 1, flexBasis: 150 },
  table: { borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  sirRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, gap: 10 },
  seg: { width: 40, height: 36, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
});
