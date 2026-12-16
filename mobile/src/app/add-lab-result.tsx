import { useMemo, useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import { Badge, Button, Callout, Card, Chips, Field, Input, PageHeader } from "../components/ui";
import { UGANDA_LAB_SPECIMENS } from "../constants/uganda";
import { AST_PANELS, EXTRA_AST_AGENTS, panelFor, phenotypeFlags } from "../constants/ast-panels";
import { useResponsive } from "../utils/responsive";

const COMMON_SPECIMENS = ["Urine", "Blood", "Sputum", "Wound swab", "Cerebrospinal fluid"];
const ORIGINS = ["community", "hospital-onset", "healthcare-associated", "unknown"] as const;
const ORIGIN_LABEL: Record<string, string> = {
  community: "Community", "hospital-onset": "Hospital-onset (>48 h)", "healthcare-associated": "Healthcare-associated", unknown: "Not recorded",
};
const SEXES = ["Male", "Female", "Other", ""] as const;
const STANDARDS = ["CLSI M100", "EUCAST", "Other", ""] as const;
const SHORT: Record<string, string> = {
  ecoli: "E. coli", kpneumo: "K. pneumoniae", saureus: "S. aureus", pseudo: "P. aeruginosa", efaecium: "E. faecium",
  ecloacae: "E. cloacae", abaumannii: "A. baumannii", smaltophilia: "S. maltophilia", styphi: "S. Typhi",
  shigella: "Shigella", gonorrhoeae: "N. gonorrhoeae", pneumoniae: "S. pneumoniae",
};

/** Today's date in Uganda (toISOString would give yesterday's date after midnight EAT until 03:00). */
function kampalaDate(offsetDays = 0) {
  const d = new Date(Date.now() + offsetDays * 86400000);
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
}

function dateError(value: string): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return "Use the format YYYY-MM-DD";
  const d = new Date(`${value}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== value) return "This date does not exist";
  if (value > kampalaDate()) return "Collection date cannot be in the future";
  if (value < "2000-01-01") return "Check the year";
  return null;
}

const normSex = (s?: string) => (!s ? "" : /^m/i.test(s) ? "Male" : /^f/i.test(s) ? "Female" : "Other");

export default function AddLabResultScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const { user } = useAuth();
  const { isDesktopOrLarger, isPhone } = useResponsive();
  const insets = useSafeAreaInsets();
  const params = useLocalSearchParams<{ patientId?: string; patientName?: string }>();

  const organisms = useQuery({ queryKey: ["organisms-public"], queryFn: api.getOrganismsPublic });
  const antibiotics = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients });
  const hospitals = useQuery({ queryKey: ["hospitals", "all"], queryFn: () => api.getHospitals(false) });

  // Sample
  const [patient, setPatient] = useState<any | null>(null);
  const [patientQuery, setPatientQuery] = useState(params.patientName ?? "");
  const [linkedId, setLinkedId] = useState<number | null>(params.patientId ? Number(params.patientId) : null);
  const [specimen, setSpecimen] = useState("");
  const [moreSpecimens, setMoreSpecimens] = useState(false);
  const [date, setDate] = useState(kampalaDate());
  const [hospital, setHospital] = useState("");
  const [changeHospital, setChangeHospital] = useState(false);
  // Organism + AST
  const [organismId, setOrganismId] = useState("");
  const [orgQuery, setOrgQuery] = useState("");
  const [results, setResults] = useState<Record<string, string>>({});
  const [extraAgents, setExtraAgents] = useState<string[]>([]);
  const [agentQuery, setAgentQuery] = useState("");
  // Surveillance details
  const [showDetails, setShowDetails] = useState(false);
  const [age, setAge] = useState("");
  const [sex, setSex] = useState<(typeof SEXES)[number]>("");
  const [unit, setUnit] = useState("");
  const [origin, setOrigin] = useState<(typeof ORIGINS)[number]>("unknown");
  const [standard, setStandard] = useState<(typeof STANDARDS)[number]>("");
  const [standardOther, setStandardOther] = useState("");
  // Submit
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [saving, setSaving] = useState<null | "one" | "another">(null);
  const [saved, setSaved] = useState<null | { repeat: boolean; offline: boolean; organism: string; flags: string[] }>(null);

  // A patient passed in from the record page is resolved once the list loads.
  const linkedPatient = patient ?? (linkedId ? (patients.data ?? []).find((p: any) => p.id === linkedId) : null);
  const linkedName = linkedPatient?.name ?? params.patientName ?? "";

  const choosePatient = (p: any) => {
    setPatient(p);
    setLinkedId(p.id);
    setPatientQuery(p.name);
    if (p.age) setAge(String(p.age));
    setSex(normSex(p.sex) as any);
    if (p.ward) setUnit(p.ward);
  };
  const unlinkPatient = () => { setPatient(null); setLinkedId(null); setPatientQuery(""); };

  const patientMatches = useMemo(() => {
    const q = patientQuery.trim().toLowerCase();
    if (linkedId || q.length < 2) return [];
    return (patients.data ?? [])
      .filter((p: any) => p.name.toLowerCase().includes(q) || (p.national_id ?? "").toLowerCase().includes(q))
      .slice(0, 5);
  }, [patients.data, patientQuery, linkedId]);

  const orgOptions = useMemo(() => {
    const q = orgQuery.trim().toLowerCase();
    return (organisms.data ?? []).filter((o: any) => !q || o.name.toLowerCase().includes(q) || (SHORT[o.id] ?? "").toLowerCase().includes(q));
  }, [organisms.data, orgQuery]);

  const chooseOrganism = (id: string) => {
    if (id === organismId) return;
    setOrganismId(id);
    // Results belong to one organism's panel; keep any agent that is still on the new panel.
    const panel = new Set(panelFor(id, specimen));
    setResults((prev) => Object.fromEntries(Object.entries(prev).filter(([d]) => panel.has(d))));
    setExtraAgents([]);
    setErrors((e) => ({ ...e, organism: "" }));
  };

  const panel = organismId ? panelFor(organismId, specimen) : [];
  const agents = [...panel, ...extraAgents.filter((a) => !panel.includes(a))];
  const allAgents = useMemo(() => {
    const names = (antibiotics.data ?? []).map((a: any) => a.generic_name).filter(Boolean);
    return Array.from(new Set([...names, ...EXTRA_AST_AGENTS])).sort();
  }, [antibiotics.data]);
  const agentMatches = agentQuery.trim().length >= 2
    ? allAgents.filter((a) => a.toLowerCase().includes(agentQuery.toLowerCase()) && !agents.includes(a)).slice(0, 6)
    : [];

  const tested = Object.entries(results).filter(([, v]) => v);
  const counts = { S: 0, I: 0, R: 0 } as Record<string, number>;
  tested.forEach(([, v]) => (counts[v] += 1));
  const flags = organismId ? phenotypeFlags(organismId, results) : [];

  const setSir = (drug: string, v: string) => {
    setResults((prev) => {
      const next = { ...prev };
      if (next[drug] === v) delete next[drug];
      else next[drug] = v;
      return next;
    });
    setErrors((e) => ({ ...e, results: "" }));
  };

  const recordedFor = hospital || user?.hospital || "";

  const validate = () => {
    const e: Record<string, string> = {};
    if (!specimen) e.specimen = "Choose the specimen";
    const de = dateError(date);
    if (de) e.date = de;
    if (!organismId) e.organism = "Choose the organism isolated";
    if (!tested.length) e.results = "Enter at least one S, I or R result";
    if (age.trim() && (!/^\d{1,3}$/.test(age.trim()) || Number(age) > 120)) e.age = "Age in whole years, 0–120";
    if (!recordedFor) e.hospital = "Choose the facility";
    setErrors(e);
    if (Object.keys(e).length && (e.age)) setShowDetails(true);
    return Object.keys(e).length === 0;
  };

  const resetForNext = () => {
    setOrganismId("");
    setOrgQuery("");
    setResults({});
    setExtraAgents([]);
    setAgentQuery("");
    setErrors({});
  };

  const submit = async (mode: "one" | "another") => {
    setServerError(null);
    setSaved(null);
    if (!validate()) return;
    setSaving(mode);
    try {
      const res: any = await api.addLabResult({
        patient_id: linkedId ?? undefined,
        patient_name: linkedId ? linkedName : patientQuery.trim(),
        organism_id: organismId,
        specimen,
        collection_date: date,
        hospital: recordedFor,
        susceptibility: Object.fromEntries(tested),
        infection_origin: origin,
        ast_standard: standard === "Other" ? standardOther.trim() : standard,
        age: age.trim() ? Number(age) : undefined,
        sex,
        unit: unit.trim(),
      });
      for (const key of ["abx-stats", "surveillance-quality", "antibiogram-stratified", "organism-resistance", "trends",
        "indicators", "alerts", "recent-labs", "patient-record", "report-summary", "organisms-public"]) {
        qc.invalidateQueries({ queryKey: [key] });
      }
      const summary = {
        repeat: res?.is_first_isolate === false,
        offline: typeof res?.id === "number" && res.id < 0,
        organism: SHORT[organismId] ?? organismId,
        flags: flags.map((f) => f.text),
      };
      if (mode === "one" && linkedId && !summary.offline) {
        router.replace(`/patient/${linkedId}`);
        return;
      }
      setSaved(summary);
      resetForNext();
    } catch (e: any) {
      setServerError(e?.message ?? "Could not save the result. Check your connection and try again.");
    } finally {
      setSaving(null);
    }
  };

  const errorCount = Object.values(errors).filter(Boolean).length;

  /* ------------------------------ sections ------------------------------ */

  const sampleCard = (
    <Card>
      <Text style={[styles.cardTitle, { color: colors.text }]}>1 · Sample</Text>

      <Field label="Patient" hint={linkedId ? undefined : "Link a registered patient so the result appears on their record and repeat cultures are not counted twice. Leave blank for surveillance-only results."}>
        {linkedId ? (
          <View style={[styles.linked, { borderColor: colors.border, backgroundColor: colors.surfaceAlt }]}>
            <Ionicons name="person-circle" size={28} color={colors.primary} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: "700" }}>{linkedName || "Linked patient"}</Text>
              {linkedPatient ? (
                <Text style={{ color: colors.subtext, fontSize: 12 }}>
                  {[`${linkedPatient.age}y`, linkedPatient.sex, linkedPatient.ward, linkedPatient.diagnosis].filter(Boolean).join(" · ")}
                </Text>
              ) : null}
            </View>
            <Button size="sm" variant="ghost" label="Change" onPress={unlinkPatient} />
          </View>
        ) : (
          <>
            <Input value={patientQuery} onChangeText={setPatientQuery} placeholder="Search by name or national ID" accessibilityLabel="Search patient" />
            {patientMatches.length ? (
              <View style={[styles.dropdown, { borderColor: colors.border, backgroundColor: colors.surface }]}>
                {patientMatches.map((p: any) => (
                  <Pressable key={p.id} onPress={() => choosePatient(p)} accessibilityRole="button"
                    style={({ pressed }) => [styles.dropRow, { borderBottomColor: colors.border }, pressed && { backgroundColor: colors.surfaceAlt }]}>
                    <Text style={{ color: colors.text, fontWeight: "600" }}>{p.name}</Text>
                    <Text style={{ color: colors.subtext, fontSize: 12 }}>{[`${p.age}y`, p.sex, p.ward, p.hospital].filter(Boolean).join(" · ")}</Text>
                  </Pressable>
                ))}
              </View>
            ) : patientQuery.trim().length >= 2 ? (
              <Text style={[styles.small, { color: colors.subtext }]}>No registered patient matches. The name will be stored on the result only.</Text>
            ) : null}
          </>
        )}
      </Field>

      <Field label="Specimen" required error={errors.specimen}>
        <Chips
          options={moreSpecimens ? UGANDA_LAB_SPECIMENS : (COMMON_SPECIMENS.includes(specimen) || !specimen ? COMMON_SPECIMENS : [...COMMON_SPECIMENS, specimen])}
          value={specimen}
          onChange={(s) => { setSpecimen(s); setErrors((e) => ({ ...e, specimen: "" })); }}
          getLabel={(s) => (s === "Cerebrospinal fluid" ? "CSF" : s)}
        />
        {!moreSpecimens ? (
          <Text style={[styles.link, { color: colors.primary }]} onPress={() => setMoreSpecimens(true)}>More specimen types</Text>
        ) : null}
      </Field>

      <Field label="Collection date" required error={errors.date}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <View style={{ width: 150 }}>
            <Input value={date} onChangeText={(t) => { setDate(t); setErrors((e) => ({ ...e, date: "" })); }} invalid={!!errors.date} placeholder="YYYY-MM-DD" accessibilityLabel="Collection date" />
          </View>
          <Chips options={[kampalaDate(), kampalaDate(-1)]} value={date} onChange={setDate}
            getLabel={(d) => (d === kampalaDate() ? "Today" : "Yesterday")} />
        </View>
      </Field>

      <Field label="Facility" error={errors.hospital}>
        {changeHospital ? (
          <Chips options={(hospitals.data ?? []).length ? hospitals.data! : [user?.hospital ?? ""]} value={recordedFor}
            onChange={(h) => { setHospital(h); setChangeHospital(false); }} />
        ) : (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ color: colors.text, fontWeight: "600", flexShrink: 1 }}>{recordedFor || "Not set"}</Text>
            {(hospitals.data ?? []).length > 1 ? (
              <Text style={[styles.link, { color: colors.primary, marginTop: 0 }]} onPress={() => setChangeHospital(true)}>Change</Text>
            ) : null}
          </View>
        )}
      </Field>
    </Card>
  );

  const organismCard = (
    <Card>
      <Text style={[styles.cardTitle, { color: colors.text }]}>2 · Organism</Text>
      {(organisms.data ?? []).length > 6 ? (
        <View style={{ marginBottom: 10 }}>
          <Input value={orgQuery} onChangeText={setOrgQuery} placeholder="Filter organisms" accessibilityLabel="Filter organisms" />
        </View>
      ) : null}
      <View style={styles.orgGrid}>
        {orgOptions.map((o: any) => {
          const on = o.id === organismId;
          return (
            <Pressable key={o.id} onPress={() => chooseOrganism(o.id)} accessibilityRole="radio" accessibilityState={{ selected: on }}
              accessibilityLabel={o.name}
              style={[styles.org, { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface }]}>
              <Text style={{ color: on ? colors.primary : colors.text, fontWeight: "700", fontStyle: "italic", fontSize: 13 }}>{SHORT[o.id] ?? o.name}</Text>
              <Text style={{ color: colors.subtext, fontSize: 11 }} numberOfLines={1}>{o.gram}</Text>
            </Pressable>
          );
        })}
      </View>
      {errors.organism ? <Text style={[styles.small, { color: colors.danger }]}>{errors.organism}</Text> : null}
    </Card>
  );

  const astCard = (
    <Card>
      <View style={styles.astHead}>
        <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 0 }]}>3 · Susceptibility</Text>
        {tested.length ? (
          <View style={{ flexDirection: "row", gap: 6 }}>
            {counts.S ? <Badge label={`${counts.S} S`} tone="success" /> : null}
            {counts.I ? <Badge label={`${counts.I} I`} tone="warning" /> : null}
            {counts.R ? <Badge label={`${counts.R} R`} tone="danger" /> : null}
          </View>
        ) : null}
      </View>

      {!organismId ? (
        <View style={[styles.placeholder, { borderColor: colors.border }]}>
          <Ionicons name="flask-outline" size={22} color={colors.subtext} />
          <Text style={{ color: colors.subtext, textAlign: "center", fontSize: 13 }}>
            Choose the organism to load its test panel.
          </Text>
        </View>
      ) : (
        <>
          <Text style={[styles.small, { color: colors.subtext, marginBottom: 8 }]}>
            {AST_PANELS[organismId]?.group} panel{specimen && !specimen.startsWith("Urine") && AST_PANELS[organismId]?.urineOnly ? " (urine-only agents hidden)" : ""}. Leave agents that were not tested blank.
          </Text>
          <View style={[styles.table, { borderColor: colors.border }]}>
            {agents.map((drug, i) => (
              <View key={drug} style={[styles.sirRow, { borderTopColor: colors.border, borderTopWidth: i ? StyleSheet.hairlineWidth : 0 }]}>
                <Text style={[styles.drug, { color: colors.text }]} numberOfLines={1}>{drug}</Text>
                <View style={styles.seg} accessibilityRole="radiogroup" accessibilityLabel={`${drug} result`}>
                  {["S", "I", "R"].map((v) => {
                    const on = results[drug] === v;
                    const tone = v === "S" ? colors.success : v === "I" ? colors.warning : colors.danger;
                    return (
                      <Pressable key={v} onPress={() => setSir(drug, v)} accessibilityRole="radio" accessibilityState={{ selected: on }}
                        accessibilityLabel={`${drug} ${v === "S" ? "susceptible" : v === "I" ? "intermediate" : "resistant"}`}
                        style={[styles.segBtn, { borderColor: on ? tone : colors.border, backgroundColor: on ? tone : colors.surface }]}>
                        <Text style={{ color: on ? "#fff" : colors.subtext, fontWeight: "800", fontSize: 13 }}>{v}</Text>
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
                  <Pressable key={a} onPress={() => { setExtraAgents((x) => [...x, a]); setAgentQuery(""); }}>
                    <Badge label={`+ ${a}`} tone="primary" />
                  </Pressable>
                ))}
              </View>
            ) : null}
          </View>
          {AST_PANELS[organismId]?.note ? (
            <Text style={[styles.small, { color: colors.subtext, marginTop: 10 }]}>{AST_PANELS[organismId]?.note}</Text>
          ) : null}
          {flags.length ? (
            <View style={{ gap: 8, marginTop: 12 }}>
              {flags.map((f) => <Callout key={f.text} tone={f.tone}>{f.text}</Callout>)}
            </View>
          ) : null}
          {tested.length ? (
            <Text style={[styles.link, { color: colors.subtext }]} onPress={() => setResults({})}>Clear all results</Text>
          ) : null}
        </>
      )}
      {errors.results ? <Text style={[styles.small, { color: colors.danger, marginTop: 8 }]}>{errors.results}</Text> : null}
    </Card>
  );

  const detailsSummary = [age ? `${age}y` : null, sex || null, unit || null, origin !== "unknown" ? ORIGIN_LABEL[origin] : null]
    .filter(Boolean).join(" · ") || "Age, sex, ward, infection origin, breakpoint standard";

  const detailsCard = (
    <Card>
      <Pressable onPress={() => setShowDetails(!showDetails)} style={styles.collapseHead} accessibilityRole="button" accessibilityState={{ expanded: showDetails }}>
        <View style={{ flex: 1 }}>
          <Text style={[styles.cardTitle, { color: colors.text, marginBottom: 2 }]}>4 · Surveillance details <Text style={{ color: colors.subtext, fontWeight: "500" }}>(optional)</Text></Text>
          <Text style={[styles.small, { color: colors.subtext }]} numberOfLines={1}>{detailsSummary}</Text>
        </View>
        <Ionicons name={showDetails ? "chevron-up" : "chevron-down"} size={18} color={colors.subtext} />
      </Pressable>
      {showDetails ? (
        <View style={{ marginTop: 14 }}>
          <View style={{ flexDirection: "row", gap: 10 }}>
            <View style={{ width: 110 }}>
              <Field label="Age (years)" error={errors.age}>
                <Input value={age} onChangeText={(t) => setAge(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" invalid={!!errors.age} />
              </Field>
            </View>
            <View style={{ flex: 1 }}>
              <Field label="Ward / unit"><Input value={unit} onChangeText={setUnit} placeholder="e.g. ICU, Medical ward 4B" /></Field>
            </View>
          </View>
          <Field label="Sex"><Chips options={SEXES} value={sex} onChange={setSex} getLabel={(s) => s || "Not recorded"} /></Field>
          <Field label="Infection origin" hint="Hospital-onset: specimen taken more than 48 hours after admission.">
            <Chips options={ORIGINS} value={origin} onChange={setOrigin} getLabel={(o) => ORIGIN_LABEL[o]} />
          </Field>
          <Field label="Breakpoint standard" hint="S/I/R depends on the standard; recording it keeps surveillance comparable.">
            <Chips options={STANDARDS} value={standard} onChange={setStandard} getLabel={(s) => s || "Not recorded"} />
            {standard === "Other" ? <View style={{ marginTop: 8 }}><Input value={standardOther} onChangeText={setStandardOther} placeholder="e.g. CLSI M100 Ed34" /></View> : null}
          </Field>
          {linkedId ? <Text style={[styles.small, { color: colors.subtext }]}>Filled in from the patient record.</Text> : null}
        </View>
      ) : null}
    </Card>
  );

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen keyboardAvoid wide>
        <PageHeader back={linkedId ? `/patient/${linkedId}` : true} title="Enter lab result"
          subtitle="Culture and susceptibility. Saved results update the patient record, antibiogram and alerts." />

        {saved ? (
          <View style={{ marginBottom: 16 }}>
            <Callout tone={saved.offline ? "info" : "success"}
              title={saved.offline ? "Saved on this device" : saved.repeat ? `${saved.organism} saved as a repeat isolate` : `${saved.organism} result saved`}
              action={<Pressable onPress={() => setSaved(null)} hitSlop={8} accessibilityLabel="Dismiss"><Ionicons name="close" size={18} color={colors.subtext} /></Pressable>}>
              <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>
                {saved.offline
                  ? "It will be sent when the connection returns."
                  : saved.repeat
                    ? "Kept on the patient record but excluded from resistance percentages (WHO GLASS first-isolate rule)."
                    : "The antibiogram and indicators are updated."}
                {saved.flags.length ? ` ${saved.flags[0]}` : ""} The patient, specimen and date are kept for the next organism.
              </Text>
            </Callout>
          </View>
        ) : null}

        {isDesktopOrLarger ? (
          <View style={styles.cols}>
            <View style={[styles.col, { gap: 16 }]}>{sampleCard}{organismCard}</View>
            <View style={[styles.col, { gap: 16 }]}>{astCard}{detailsCard}</View>
          </View>
        ) : (
          <View style={{ gap: 16 }}>{sampleCard}{organismCard}{astCard}{detailsCard}</View>
        )}
        <View style={{ height: 24 }} />
      </Screen>

      <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 10 + insets.bottom }]}>
        <View style={styles.footerInner}>
          <View style={{ flex: 1, minWidth: 0 }}>
            {serverError ? (
              <Text style={{ color: colors.danger, fontSize: 13 }} numberOfLines={3}>{serverError}</Text>
            ) : errorCount ? (
              <Text style={{ color: colors.danger, fontSize: 13 }}>Fix {errorCount} highlighted field{errorCount > 1 ? "s" : ""}</Text>
            ) : saved && !organismId && !tested.length ? (
              <Text style={{ color: colors.success, fontSize: 13, fontWeight: "600" }} numberOfLines={2}>
                ✓ {saved.offline ? "Saved offline" : "Saved"}. Choose the next organism or go back.
              </Text>
            ) : (
              <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={2}>
                {[organismId ? SHORT[organismId] : null, specimen || null, tested.length ? `${tested.length} tested` : null].filter(Boolean).join(" · ") || "Nothing entered yet"}
              </Text>
            )}
          </View>
          <Button label={isPhone ? "Save + next" : "Save & add another"} variant="secondary" loading={saving === "another"} disabled={!!saving} onPress={() => submit("another")} />
          <Button label={isPhone ? "Save" : "Save result"} icon="checkmark" loading={saving === "one"} disabled={!!saving} onPress={() => submit("one")} />
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: "row", gap: 16, alignItems: "flex-start" },
  col: { flex: 1, minWidth: 0 },
  cardTitle: { fontSize: 15, fontWeight: "700", marginBottom: 14 },
  small: { fontSize: 12, lineHeight: 17, marginTop: 6 },
  link: { fontSize: 13, fontWeight: "600", marginTop: 8 },
  linked: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 10, padding: 10 },
  dropdown: { borderWidth: 1, borderRadius: 10, marginTop: 6, overflow: "hidden" },
  dropRow: { paddingHorizontal: 12, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth },
  orgGrid: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  org: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, paddingVertical: 8, minWidth: 120, flexGrow: 1, flexBasis: 130 },
  astHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10, gap: 8 },
  placeholder: { borderWidth: 1, borderStyle: "dashed", borderRadius: 10, padding: 24, alignItems: "center", gap: 8 },
  table: { borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  sirRow: { flexDirection: "row", alignItems: "center", paddingHorizontal: 12, paddingVertical: 6, gap: 10 },
  drug: { flex: 1, fontSize: 14, fontWeight: "500" },
  seg: { flexDirection: "row", gap: 6 },
  segBtn: { width: 38, height: 34, borderRadius: 8, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  collapseHead: { flexDirection: "row", alignItems: "center", gap: 10 },
  footer: { borderTopWidth: 1, paddingVertical: 10 },
  footerInner: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, width: "100%", maxWidth: 1160, alignSelf: "center", flexWrap: "wrap" },
});
