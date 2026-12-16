/**
 * Decision support as a four-step flow: patient & organism → patient factors
 * → culture → recommendation. Every choice is a drop-down, a switch or an
 * S/I/R button, so nothing has to be typed and a typo cannot change therapy.
 */
import React, { useEffect, useMemo, useState } from "react";
import { Pressable, Switch, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { navRole } from "../../constants/navigation";
import { WizardFrame } from "../../components/wizard";
import { Select } from "../../components/select";
import { AwareBadge, Badge, Button, Callout, Card, EmptyState, Field, LoadingState } from "../../components/ui";
import { EXTRA_AST_AGENTS, panelFor, phenotypeFlags } from "../../constants/ast-panels";
import { CdsInputs, inputsFromRecord } from "../../features/cds/prefill";

const STEPS = [
  { key: "who", title: "Patient & organism", hint: "Pick a patient to fill everything in from their record, or choose the organism directly." },
  { key: "factors", title: "Patient factors", hint: "These remove drugs the patient cannot safely take." },
  { key: "culture", title: "Culture result", hint: "Enter what the lab reported. Results override the empirical order." },
  { key: "result", title: "Recommendation" },
];

const SITES = [
  { value: "", label: "Not specified", description: "Urine-only drugs will be flagged" },
  { value: "urinary", label: "Urinary tract (cystitis)" },
  { value: "pyelonephritis", label: "Kidney (pyelonephritis)" },
  { value: "blood", label: "Bloodstream / sepsis" },
  { value: "respiratory", label: "Respiratory / pneumonia" },
  { value: "skin", label: "Skin and soft tissue" },
  { value: "intra-abdominal", label: "Intra-abdominal" },
  { value: "cns", label: "Central nervous system" },
];

const EMPTY: CdsInputs = {
  organism: "", site: "", allergy: false, pregnant: false, renal: false, severe: false,
  esbl: false, carbapenemase: false, mrsa: false, results: {}, specimen: "",
};

export default function CDSScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const params = useLocalSearchParams<{ patient?: string; organism?: string; prefill_organism?: string; prefill_patient?: string }>();
  const canSeePatients = ["clinician", "lab", "admin"].includes(navRole(user));
  const qc = useQueryClient();

  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [patientId, setPatientId] = useState<string>(params.patient || params.prefill_patient || "");
  const [v, setV] = useState<CdsInputs>({ ...EMPTY, organism: params.organism || params.prefill_organism || "" });
  const [addAgent, setAddAgent] = useState("");
  const [error, setError] = useState<string | null>(null);
  const set = <K extends keyof CdsInputs>(k: K, val: CdsInputs[K]) => setV((s) => ({ ...s, [k]: val }));

  useEffect(() => {
    if (!authLoading && !isAuthenticated) router.replace("/login");
  }, [authLoading, isAuthenticated]); // eslint-disable-line react-hooks/exhaustive-deps

  const orgs = useQuery({ queryKey: ["organisms"], queryFn: api.getOrganisms, enabled: isAuthenticated });
  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients, enabled: isAuthenticated && canSeePatients });
  const record = useQuery({ queryKey: ["patient-record", patientId], queryFn: () => api.getPatientRecord(patientId), enabled: !!patientId && canSeePatients });

  // Fill from the record once per patient chosen (async, so later edits stick).
  const [filledFor, setFilledFor] = useState("");
  const loadRecord = (id: string) => {
    qc.fetchQuery({ queryKey: ["patient-record", id], queryFn: () => api.getPatientRecord(id) }).then((rec) => {
      const filled = inputsFromRecord(rec);
      setV((s) => ({ ...filled, organism: filled.organism || s.organism, site: filled.site || s.site }));
      setFilledFor(id);
    }).catch(() => undefined);
  };
  const fillFrom = (id: string) => {
    setPatientId(id);
    if (id) loadRecord(id);
  };
  useEffect(() => {
    if (patientId && canSeePatients) loadRecord(patientId);
  }, [canSeePatients]); // eslint-disable-line react-hooks/exhaustive-deps

  const mutation = useMutation({ mutationFn: (payload: any) => api.getCDSRecommendation(payload) });

  const patient = record.data?.patient;
  const org = (orgs.data ?? []).find((o: any) => o.id === v.organism);
  const panel = useMemo(() => {
    const base = panelFor(v.organism, v.specimen || (v.site === "urinary" ? "Urine" : ""));
    return [...base, ...Object.keys(v.results).filter((a) => !base.includes(a))];
  }, [v.organism, v.specimen, v.site, v.results]);
  const flags = phenotypeFlags(v.organism, v.results);

  const generate = () => mutation.mutate({
    organism_id: v.organism, infection_site: v.site, allergy_penicillin: v.allergy, pregnant: v.pregnant,
    renal_impairment: v.renal, severe: v.severe, esbl: v.esbl, carbapenemase: v.carbapenemase, mrsa: v.mrsa,
    culture_susceptibility: v.results,
  });

  const go = (to: number) => { setError(null); setStep(to); setMaxReached((m) => Math.max(m, to)); };
  const next = () => {
    if (step === 0 && !v.organism) { setError("Choose the organism"); return; }
    if (step === 2) generate();
    if (step < 3) go(step + 1);
  };
  const restart = () => { setV(EMPTY); setPatientId(""); setFilledFor(""); mutation.reset(); setStep(0); setMaxReached(0); };

  if (authLoading || !isAuthenticated) return <LoadingState />;

  // Entering a result also ticks the matching resistance marker (never unticks a manual choice).
  const sir = (agent: string, val: "S" | "I" | "R") => setV((s) => {
    const results = { ...s.results };
    if (results[agent] === val) delete results[agent]; else results[agent] = val;
    const lower = Object.fromEntries(Object.entries(results).map(([k, r]) => [k.toLowerCase(), r]));
    const anyR = (list: string[]) => list.some((d) => lower[d] === "R");
    const entero = ["ecoli", "kpneumo", "ecloacae", "styphi", "shigella"].includes(s.organism);
    return {
      ...s, results,
      esbl: s.esbl || (entero && anyR(["ceftriaxone", "cefotaxime", "ceftazidime"])),
      carbapenemase: s.carbapenemase || (entero && anyR(["meropenem", "imipenem", "ertapenem"])),
      mrsa: s.mrsa || (s.organism === "saureus" && anyR(["cefoxitin", "oxacillin"])),
    };
  });

  const orgOptions = (orgs.data ?? []).map((o: any) => ({ value: o.id, label: o.name, description: o.gram }));
  const patientOptions = (patients.data ?? []).map((p: any) => ({
    value: String(p.id), label: p.name,
    description: [p.hospital_number, p.ward, p.diagnosis].filter(Boolean).join(" · "),
  }));

  const summaryLine = [patient?.name, org?.name, SITES.find((s) => s.value === v.site && s.value)?.label,
    Object.keys(v.results).length ? `${Object.keys(v.results).length} results` : null].filter(Boolean).join(" · ");

  const body = [
    <Card key="who">
      {canSeePatients ? (
        <Field label="Patient (optional)" hint="Fills in allergies, pregnancy, kidney function, site and the latest culture.">
          <Select value={patientId} options={patientOptions} searchable title="Patient" placeholder="Choose a patient…"
            onChange={(id) => { setFilledFor(""); fillFrom(id); }} />
        </Field>
      ) : null}
      {record.isFetching ? <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 8 }}>Reading the patient record…</Text> : null}
      {patient && filledFor === patientId ? (
        <View style={{ marginBottom: 12 }}>
          <Callout tone="success" title={`Filled in from ${patient.name}'s record`}>
            {record.data?.labs.length ? "Organism and susceptibility come from the latest culture. Check each step." : "No culture on record yet: choose the organism below."}
          </Callout>
        </View>
      ) : null}
      <Field label="Organism" required error={error && step === 0 ? error : undefined}>
        <Select value={v.organism} options={orgOptions} searchable title="Organism" placeholder="Choose the organism"
          onChange={(o) => { setV((s) => ({ ...s, organism: o, results: o === s.organism ? s.results : {}, esbl: false, carbapenemase: false, mrsa: false })); setError(null); }}
          invalid={!!error && step === 0} />
      </Field>
      <Field label="Site of infection" hint="The site changes which drugs work, e.g. nitrofurantoin treats only the bladder.">
        <Select value={v.site} options={SITES} onChange={(s) => set("site", s)} title="Site of infection" />
      </Field>
    </Card>,

    <Card key="factors" padded>
      <ToggleRow label="Penicillin or beta-lactam allergy" hint="Removes penicillins and other beta-lactams" value={v.allergy} onChange={(x) => set("allergy", x)} />
      {patient?.sex !== "Male" ? (
        <ToggleRow label="Pregnant" hint="Removes fluoroquinolones, aminoglycosides, co-trimoxazole" value={v.pregnant} onChange={(x) => set("pregnant", x)} />
      ) : null}
      <ToggleRow label="Kidney impairment" hint="Shows dose adjustments for each option" value={v.renal} onChange={(x) => set("renal", x)} />
      <ToggleRow label="Severe illness or sepsis" hint="Removes bladder-only drugs and asks for broad cover and cultures" value={v.severe} onChange={(x) => set("severe", x)} last />
    </Card>,

    <View key="culture" style={{ gap: 16 }}>
      <Card>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15, marginBottom: 4 }}>Resistance markers</Text>
        <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 8 }}>Ticked automatically from the results below; you can also set them from a lab report.</Text>
        <ToggleRow label="ESBL producer" value={v.esbl} onChange={(x) => set("esbl", x)} />
        <ToggleRow label="Carbapenemase producer (CRE)" value={v.carbapenemase} onChange={(x) => set("carbapenemase", x)} />
        <ToggleRow label="MRSA" value={v.mrsa} onChange={(x) => set("mrsa", x)} last />
      </Card>
      <Card>
        <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>Susceptibility</Text>
        <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 2, marginBottom: 10 }}>
          {org ? `Agents usually tested for ${org.name}. Leave untested agents blank. Tap again to clear.` : "Choose the organism first."}
        </Text>
        {panel.map((agent) => (
          <View key={agent} style={{ flexDirection: "row", alignItems: "center", paddingVertical: 6, borderTopWidth: 1, borderTopColor: colors.border, gap: 8 }}>
            <Text style={{ flex: 1, color: colors.text, fontSize: 14 }}>{agent}</Text>
            {(["S", "I", "R"] as const).map((r) => {
              const on = v.results[agent] === r;
              const bg = r === "S" ? colors.access : r === "I" ? colors.watch : colors.reserve;
              return (
                <Pressable key={r} onPress={() => sir(agent, r)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                  accessibilityLabel={`${agent} ${r === "S" ? "susceptible" : r === "I" ? "intermediate" : "resistant"}`}
                  style={{ width: 40, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 1,
                    borderColor: on ? bg : colors.border, backgroundColor: on ? bg : colors.surface }}>
                  <Text style={{ fontWeight: "800", color: on ? "#fff" : colors.subtext }}>{r}</Text>
                </Pressable>
              );
            })}
          </View>
        ))}
        {v.organism ? (
          <View style={{ marginTop: 10 }}>
            <Select value={addAgent} placeholder="Add another agent tested…" title="Add agent" searchable
              options={EXTRA_AST_AGENTS.filter((a) => !panel.includes(a)).map((a) => ({ value: a, label: a }))}
              onChange={(a) => { setV((s) => ({ ...s, results: { ...s.results, [a]: "S" } })); setAddAgent(""); }} />
          </View>
        ) : null}
      </Card>
      {flags.map((f, i) => <Callout key={i} tone={f.tone}>{f.text}</Callout>)}
    </View>,

    <ResultView key="result" loading={mutation.isPending} error={mutation.error as any} result={mutation.data}
      onRetry={generate} patientId={patient ? String(patient.id) : ""} onRestart={restart} />,
  ];

  return (
    <WizardFrame
      title="Decision support"
      back={patient ? `/patient/${patient.id}` : undefined}
      steps={STEPS}
      current={step}
      maxReached={maxReached}
      onJump={(i) => { if (i === 3) generate(); go(i); }}
      onBack={() => go(step - 1)}
      onNext={next}
      nextLabel={step === 2 ? "Get recommendation" : "Next"}
      nextIcon={step === 2 ? "medkit-outline" : "arrow-forward"}
      summary={summaryLine}
      error={error}
      hideFooter={step === 3}
    >
      {body[step]}
    </WizardFrame>
  );
}

function ToggleRow({ label, hint, value, onChange, last }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void; last?: boolean }) {
  const { colors } = useTheme();
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 10, borderBottomWidth: last ? 0 : 1, borderBottomColor: colors.border }}>
      <View style={{ flex: 1 }}>
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "600" }}>{label}</Text>
        {hint ? <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} accessibilityLabel={label}
        trackColor={{ false: colors.border, true: colors.primary }} thumbColor={colors.surface} />
    </View>
  );
}

function ResultView({ loading, error, result, onRetry, patientId, onRestart }: {
  loading: boolean; error: any; result: any; onRetry: () => void; patientId: string; onRestart: () => void;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const [showWhy, setShowWhy] = useState(false);
  if (loading) return <LoadingState label="Checking the protocol…" />;
  if (error) return <Card><EmptyState icon="alert-circle-outline" title="No recommendation" message={error?.message ?? "Please try again."} action={<Button label="Try again" onPress={onRetry} />} /></Card>;
  if (!result) return <Card><EmptyState icon="medkit-outline" title="Nothing to show yet" action={<Button label="Get recommendation" onPress={onRetry} />} /></Card>;

  const tiers: { key: string; title: string; tone: "success" | "warning" | "danger"; items: string[] }[] = [
    { key: "first", title: "First choice", tone: "success", items: result.first_line },
    { key: "second", title: "Alternatives", tone: "warning", items: result.second_line },
    { key: "reserve", title: "Reserve (last resort)", tone: "danger", items: result.reserve },
  ];
  const nothing = !result.first_line.length && !result.second_line.length && !result.reserve.length;

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
        <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700", fontStyle: "italic" }}>{result.organism}</Text>
        {result.culture_directed ? <Badge label="Culture-directed" tone="success" icon="flask-outline" /> : <Badge label="Empirical" />}
      </View>

      {result.warnings.map((w: string, i: number) => <Callout key={i} tone="warning">{w}</Callout>)}
      {nothing ? <Callout tone="danger" title="No suitable option in this protocol">Seek infectious-diseases or microbiology advice.</Callout> : null}

      {tiers.filter((t) => t.items.length).map((t) => (
        <Card key={t.key}>
          <Badge label={t.title} tone={t.tone} />
          {t.items.map((label) => {
            const name = label.split(" (")[0];
            const d = result.details?.[name] ?? {};
            return (
              <View key={label} style={{ marginTop: 10, paddingTop: 10, borderTopWidth: 1, borderTopColor: colors.border }}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>{name}</Text>
                  <AwareBadge category={d.aware} />
                  {d.susceptibility === "S" ? <Badge label="Susceptible" tone="success" /> : d.susceptibility === "I" ? <Badge label="Intermediate: high dose" tone="warning" /> : null}
                </View>
                {d.dosing_adult ? <Text style={{ color: colors.text, fontSize: 13, marginTop: 4, lineHeight: 19 }}>{d.dosing_adult}</Text> : null}
                {d.renal ? <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>Kidney: {d.renal}</Text> : null}
              </View>
            );
          })}
        </Card>
      ))}

      <Card>
        <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: "700", textTransform: "uppercase" }}>Duration</Text>
        <Text style={{ color: colors.text, fontSize: 14, marginTop: 4 }}>{result.duration}</Text>
        {result.monitoring?.length ? (
          <>
            <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: "700", textTransform: "uppercase", marginTop: 12 }}>Monitor</Text>
            {result.monitoring.map((m: string, i: number) => <Text key={i} style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>• {m}</Text>)}
          </>
        ) : null}
      </Card>

      {result.guideline ? (
        <Card onPress={() => router.push("/guidelines")} accessibilityLabel={`Open guideline ${result.guideline.title}`}>
          <View style={{ flexDirection: "row", gap: 10, alignItems: "center" }}>
            <Ionicons name="book-outline" size={18} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>National guideline: {result.guideline.title}</Text>
              <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>{result.guideline.source} · section {result.guideline.section} · p. {result.guideline.pages}</Text>
              <Text style={{ color: colors.text, fontSize: 13, marginTop: 4 }}>{result.guideline.summary}</Text>
            </View>
            <Ionicons name="chevron-forward" size={16} color={colors.subtext} />
          </View>
        </Card>
      ) : null}

      <Card>
        <Pressable onPress={() => setShowWhy(!showWhy)} accessibilityRole="button" style={{ flexDirection: "row", alignItems: "center" }}>
          <Text style={{ color: colors.text, fontWeight: "700", flex: 1 }}>Why these options{result.avoid.length ? ` · ${result.avoid.length} excluded` : ""}</Text>
          <Ionicons name={showWhy ? "chevron-up" : "chevron-down"} size={16} color={colors.subtext} />
        </Pressable>
        {showWhy ? (
          <View style={{ marginTop: 8, gap: 4 }}>
            {result.avoid.map((a: string, i: number) => <Text key={`a${i}`} style={{ color: colors.danger, fontSize: 13 }}>✕ {a}</Text>)}
            {result.reasoning.map((r: string, i: number) => <Text key={`r${i}`} style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>• {r}</Text>)}
            <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 6 }}>{result.basis}</Text>
          </View>
        ) : null}
      </Card>

      <Callout tone="warning" title="Clinical judgement required">
        Decision support does not replace assessment of the patient, the national guideline or specialist advice.
      </Callout>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {patientId ? <Button label="Back to patient to start a course" icon="person-outline" onPress={() => router.push(`/patient/${patientId}`)} /> : null}
        <Button label="New recommendation" icon="refresh" variant="secondary" onPress={onRestart} />
      </View>
    </View>
  );
}
