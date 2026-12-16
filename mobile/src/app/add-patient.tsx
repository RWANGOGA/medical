import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { WizardFrame } from "../components/wizard";
import { Button, Card, Field, Input } from "../components/ui";
import {
  AdmissionSection, ClinicalSection, DuplicateWarning, IdentitySection, PatientDraft, PatientSummary,
  draftFromPatient, emptyDraft, pruneErrors, toPayload, validateAdmission, validateClinical, validateIdentity,
} from "../features/patients/PatientForm";

const NEW_STEPS = [
  { key: "find", title: "Check existing records", hint: "Search first so the same person is not registered twice." },
  { key: "identity", title: "Identity", hint: "Who the patient is. A date of birth keeps the age right over time." },
  { key: "admission", title: "Admission", hint: "Where and why the patient is being treated." },
  { key: "clinical", title: "Clinical factors", hint: "Details that change which antibiotics and doses are safe." },
  { key: "review", title: "Review & save" },
];

export default function AddPatientScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const { user } = useAuth();
  const params = useLocalSearchParams<{ editId?: string }>();
  const editId = params.editId ?? null;

  // Editing skips the search step; every step is reachable straight away.
  const steps = editId ? NEW_STEPS.slice(1) : NEW_STEPS;
  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(editId ? steps.length - 1 : 0);
  const [draft, setDraft] = useState<PatientDraft>(emptyDraft());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<any[] | null>(null);
  const [dupes, setDupes] = useState<any[] | null>(null);
  const [dupesIgnored, setDupesIgnored] = useState(false);

  const existing = useQuery({ queryKey: ["patient", editId], queryFn: () => api.getPatientById(editId!), enabled: !!editId });
  // eslint-disable-next-line react-hooks/set-state-in-effect -- load the record once for editing
  useEffect(() => { if (existing.data) setDraft(draftFromPatient(existing.data)); }, [existing.data]);

  const visibleErrors = pruneErrors(errors, draft);

  const key = steps[step].key;
  const set = (patch: Partial<PatientDraft>) => { setDraft((d) => ({ ...d, ...patch })); setDupesIgnored(false); };
  const go = (i: number) => { setStep(i); setMaxReached((m) => Math.max(m, i)); setError(null); };

  const search = async () => {
    const q = query.trim();
    if (q.length < 2) { setError("Enter at least 2 characters"); return null; }
    setBusy(true);
    try {
      const res = await api.searchPatients(q);
      const list = res?.patients ?? [];
      setFound(list);
      return list;
    } catch (e: any) {
      setError(e?.message ?? "Search failed");
      return null;
    } finally {
      setBusy(false);
    }
  };

  const startNew = () => {
    const q = query.trim();
    const looksLikeId = /\d/.test(q);
    setDraft((d) => ({ ...emptyDraft(), ...(looksLikeId ? { national_id: q.toUpperCase() } : { name: q }) , admission_date: d.admission_date }));
    go(1);
  };

  const validateStep = (k: string) =>
    k === "identity" ? validateIdentity(draft) : k === "admission" ? validateAdmission(draft) : k === "clinical" ? validateClinical(draft) : {};

  const next = async () => {
    setError(null);
    if (key === "find") {
      if (found === null) {
        const list = await search();
        if (list && list.length === 0) startNew();
        return;
      }
      startNew();
      return;
    }
    if (key !== "review") {
      const e = validateStep(key);
      setErrors(e);
      if (Object.keys(e).length) { setError("Complete the highlighted fields"); return; }
      go(step + 1);
      return;
    }
    // Review: validate everything, check duplicates, save.
    const all = { ...validateIdentity(draft), ...validateAdmission(draft), ...validateClinical(draft) };
    setErrors(all);
    if (Object.keys(all).length) {
      const first = ["identity", "admission", "clinical"].find((k) => Object.keys(validateStep(k)).length);
      setError("Some details are missing");
      if (first) go(steps.findIndex((s) => s.key === first));
      return;
    }
    setBusy(true);
    try {
      const payload = toPayload(draft, editId ? undefined : user?.hospital);
      if (!editId && !dupesIgnored) {
        const check = await api.checkDuplicate({
          name: payload.name, age: payload.age, sex: payload.sex, national_id: payload.national_id,
          hospital_number: payload.hospital_number, date_of_birth: payload.date_of_birth,
        });
        if (check?.matches?.length) { setDupes(check.matches); setBusy(false); return; }
      }
      if (editId) {
        await api.updatePatient(editId, payload);
        for (const k of ["patients", "patient", "patient-record"]) qc.invalidateQueries({ queryKey: [k] });
        router.replace(`/patient/${editId}`);
      } else {
        const created: any = await api.createPatient(payload);
        qc.invalidateQueries({ queryKey: ["patients"] });
        router.replace(created?.id > 0 ? `/patient/${created.id}` : "/patients");
      }
    } catch (e: any) {
      setError(e?.message ?? "Could not save the patient");
    } finally {
      setBusy(false);
    }
  };

  const body = (() => {
    switch (key) {
      case "find":
        return (
          <Card>
            <Field label="Name, national ID or hospital number">
              <Input value={query} onChangeText={(t) => { setQuery(t); setFound(null); }} placeholder="e.g. Namuli Grace or CM9001234567XY"
                onSubmitEditing={search} autoFocus accessibilityLabel="Search existing patients" />
            </Field>
            <Button label="Search records" icon="search" variant="secondary" loading={busy} onPress={search} />
            {found ? (
              found.length ? (
                <View style={{ marginTop: 16, gap: 8 }}>
                  <Text style={{ color: colors.text, fontWeight: "700" }}>Possible matches</Text>
                  {found.map((p: any) => (
                    <Pressable key={p.id} onPress={() => router.push(`/patient/${p.id}`)} accessibilityRole="button"
                      style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12 }, pressed && { backgroundColor: colors.surfaceAlt }]}>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontWeight: "700" }}>{p.name}</Text>
                        <Text style={{ color: colors.subtext, fontSize: 12 }}>{[`${p.age}y`, p.sex, p.national_id, p.hospital, p.diagnosis].filter(Boolean).join(" · ")}</Text>
                      </View>
                      <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 13 }}>Open record</Text>
                      <Ionicons name="chevron-forward" size={16} color={colors.subtext} />
                    </Pressable>
                  ))}
                  <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 4 }}>Not the same person? Continue to register a new patient.</Text>
                </View>
              ) : (
                <Text style={{ color: colors.subtext, marginTop: 14 }}>No existing record found.</Text>
              )
            ) : null}
          </Card>
        );
      case "identity":
        return <Card><IdentitySection draft={draft} set={set} errors={visibleErrors} /></Card>;
      case "admission":
        return <Card><AdmissionSection draft={draft} set={set} errors={visibleErrors} hospital={existing.data?.hospital ?? user?.hospital ?? ""} /></Card>;
      case "clinical":
        return <Card><ClinicalSection draft={draft} set={set} errors={visibleErrors} /></Card>;
      default:
        return (
          <View style={{ gap: 12 }}>
            {dupes ? (
              <DuplicateWarning matches={dupes} onUse={(m) => router.replace(`/patient/${m.id}`)} onIgnore={() => { setDupes(null); setDupesIgnored(true); }} />
            ) : null}
            <Card>
              <PatientSummary draft={draft} hospital={existing.data?.hospital ?? user?.hospital} />
              <View style={{ flexDirection: "row", gap: 16, marginTop: 10, flexWrap: "wrap" }}>
                {steps.filter((s) => ["identity", "admission", "clinical"].includes(s.key)).map((s) => (
                  <Text key={s.key} style={{ color: colors.primary, fontWeight: "600", fontSize: 13 }}
                    onPress={() => go(steps.findIndex((x) => x.key === s.key))}>Edit {s.title.toLowerCase()}</Text>
                ))}
              </View>
            </Card>
          </View>
        );
    }
  })();

  return (
    <WizardFrame
      title={editId ? `Edit ${existing.data?.name ?? "patient"}` : "Register patient"}
      back={editId ? `/patient/${editId}` : true}
      steps={steps}
      current={step}
      maxReached={maxReached}
      onJump={go}
      onBack={() => go(step - 1)}
      onNext={next}
      nextLabel={key === "find" ? (found && found.length ? "Register a new patient" : found ? "Continue" : "Search & continue")
        : key === "review" ? (editId ? "Save changes" : dupesIgnored ? "Register anyway" : "Register patient") : "Next"}
      nextIcon={key === "review" ? "checkmark" : "arrow-forward"}
      nextLoading={busy}
      summary={draft.name ? `${draft.name}${draft.sex ? ` · ${draft.sex}` : ""}` : undefined}
      error={error}
    >
      {body}
    </WizardFrame>
  );
}
