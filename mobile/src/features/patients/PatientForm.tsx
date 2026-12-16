/**
 * One patient form used everywhere a patient is created or edited
 * (Register patient and the lab-result flow), so the same true details are
 * always captured and validated the same way.
 */
import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useTheme } from "../../context/ThemeContext";
import { Badge, Callout, Chips, Field, Input } from "../../components/ui";
import { UGANDA_COMMON_DIAGNOSES } from "../../constants/uganda";
import { ageFromDob, kampalaDate, pastDateProblem } from "../../utils/dates";

export interface PatientDraft {
  name: string;
  sex: "" | "Male" | "Female" | "Other";
  ageMode: "dob" | "age";
  dob: string;
  age: string;
  national_id: string;
  hospital_number: string;
  ward: string;
  admission_date: string;
  diagnosis: string;
  infection_site: string;
  weight_kg: string;
  pregnancy_status: "" | "Not pregnant" | "Pregnant" | "Unknown";
  allergyStatus: "" | "none" | "known";
  allergies: string[];
  renal_function: string;
  liver_function: string;
  immunocompromised: "" | "yes" | "no";
}

export const emptyDraft = (): PatientDraft => ({
  name: "", sex: "", ageMode: "dob", dob: "", age: "", national_id: "", hospital_number: "",
  ward: "", admission_date: kampalaDate(), diagnosis: "", infection_site: "", weight_kg: "",
  pregnancy_status: "", allergyStatus: "", allergies: [], renal_function: "Normal", liver_function: "Normal",
  immunocompromised: "",
});

const normSex = (s?: string): PatientDraft["sex"] =>
  !s ? "" : /^m/i.test(s) ? "Male" : /^f/i.test(s) ? "Female" : "Other";

export function draftFromPatient(p: any): PatientDraft {
  return {
    ...emptyDraft(),
    name: p.name ?? "",
    sex: normSex(p.sex),
    ageMode: p.date_of_birth ? "dob" : "age",
    dob: p.date_of_birth ?? "",
    age: p.age !== undefined && p.age !== null ? String(p.age) : "",
    national_id: p.national_id ?? "",
    hospital_number: p.hospital_number ?? "",
    ward: p.ward ?? "",
    admission_date: p.admission_date ?? "",
    diagnosis: p.diagnosis ?? "",
    infection_site: p.infection_site ?? "",
    weight_kg: p.weight_kg ? String(p.weight_kg) : "",
    pregnancy_status: (p.pregnancy_status as any) ?? "",
    allergyStatus: (p.allergies ?? []).length ? "known" : "none",
    allergies: p.allergies ?? [],
    renal_function: p.renal_function || "Normal",
    liver_function: p.liver_function || "Normal",
    immunocompromised: p.immunocompromised ? "yes" : "no",
  };
}

export function currentAge(d: PatientDraft): number | null {
  if (d.ageMode === "dob") return ageFromDob(d.dob);
  return d.age ? Number(d.age) : null;
}

const canBePregnant = (d: PatientDraft) => {
  const age = currentAge(d);
  return d.sex === "Female" && (age === null || (age >= 10 && age <= 55));
};

export function toPayload(d: PatientDraft, hospital?: string) {
  return {
    name: d.name.trim().replace(/\s+/g, " "),
    sex: d.sex,
    age: currentAge(d) ?? 0,
    date_of_birth: d.ageMode === "dob" ? d.dob : "",
    national_id: d.national_id.trim(),
    hospital_number: d.hospital_number.trim(),
    ...(hospital ? { hospital } : {}),
    ward: d.ward.trim(),
    admission_date: d.admission_date,
    diagnosis: d.diagnosis.trim(),
    infection_site: d.infection_site.trim(),
    weight_kg: d.weight_kg ? Number(d.weight_kg) : null,
    pregnancy_status: canBePregnant(d) ? d.pregnancy_status || "Unknown" : "Not applicable",
    allergies: d.allergyStatus === "known" ? d.allergies : [],
    renal_function: d.renal_function,
    liver_function: d.liver_function,
    immunocompromised: d.immunocompromised === "yes",
  };
}

type Errors = Record<string, string>;

export function validateIdentity(d: PatientDraft): Errors {
  const e: Errors = {};
  if (d.name.trim().split(/\s+/).length < 2) e.name = "Enter the full name (at least two names)";
  if (!d.sex) e.sex = "Choose the sex";
  if (d.ageMode === "dob") {
    const p = pastDateProblem(d.dob);
    if (p) e.dob = p;
    else if ((ageFromDob(d.dob) ?? 0) > 120) e.dob = "Check the year of birth";
  } else if (!/^\d{1,3}$/.test(d.age) || Number(d.age) > 120) {
    e.age = "Age in whole years, 0–120";
  }
  if (d.national_id && !/^[A-Za-z0-9-]{6,20}$/.test(d.national_id.trim())) e.national_id = "Letters and numbers only (NIN is 14 characters)";
  return e;
}

export function validateAdmission(d: PatientDraft): Errors {
  const e: Errors = {};
  if (d.admission_date) {
    const p = pastDateProblem(d.admission_date, { earliest: "2000-01-01" });
    if (p) e.admission_date = p;
    else if (d.ageMode === "dob" && d.dob && d.admission_date < d.dob) e.admission_date = "Before the date of birth";
  }
  if (d.diagnosis.trim().length < 3) e.diagnosis = "Enter the working diagnosis";
  return e;
}

export function validateClinical(d: PatientDraft): Errors {
  const e: Errors = {};
  if (d.weight_kg && !(Number(d.weight_kg) > 0.3 && Number(d.weight_kg) < 350)) e.weight_kg = "Weight in kg, 0.3–350";
  if (!d.allergyStatus) e.allergies = "Record allergies, or confirm none are known";
  if (d.allergyStatus === "known" && !d.allergies.length) e.allergies = "Add at least one allergy";
  if (canBePregnant(d) && !d.pregnancy_status) e.pregnancy = "Record pregnancy status";
  if (!d.immunocompromised) e.immunocompromised = "Choose yes or no";
  return e;
}

/** Drop error messages for fields the user has since corrected. */
export function pruneErrors(prev: Errors, d: PatientDraft): Errors {
  if (!Object.keys(prev).length) return prev;
  const now = { ...validateIdentity(d), ...validateAdmission(d), ...validateClinical(d) };
  const kept = Object.fromEntries(Object.entries(prev).filter(([k]) => now[k]));
  return Object.keys(kept).length === Object.keys(prev).length ? prev : kept;
}

/* ------------------------------------------------------------------ */

type SectionProps = { draft: PatientDraft; set: (patch: Partial<PatientDraft>) => void; errors: Errors };

export function IdentitySection({ draft: d, set, errors }: SectionProps) {
  const { colors } = useTheme();
  const age = currentAge(d);
  return (
    <View>
      <Field label="Full name" required error={errors.name} hint="As on the national ID or hospital file">
        <Input value={d.name} onChangeText={(name) => set({ name })} placeholder="e.g. Okello James" invalid={!!errors.name} autoCapitalize="words" />
      </Field>
      <Field label="Sex" required error={errors.sex}>
        <Chips options={["Male", "Female", "Other"] as const} value={d.sex} onChange={(sex) => set({ sex })} />
      </Field>
      <Field label="Age" required error={errors.dob || errors.age}
        hint={d.ageMode === "dob" ? (age !== null ? `${age} years old today` : "Date of birth keeps the age correct over time") : "Use only when the date of birth is not known"}>
        <View style={{ gap: 8 }}>
          <Chips options={["dob", "age"] as const} value={d.ageMode} onChange={(ageMode) => set({ ageMode })}
            getLabel={(m) => (m === "dob" ? "Date of birth" : "Age only (estimated)")} />
          {d.ageMode === "dob" ? (
            <View style={{ width: 160 }}><Input value={d.dob} onChangeText={(dob) => set({ dob })} placeholder="YYYY-MM-DD" invalid={!!errors.dob} accessibilityLabel="Date of birth" /></View>
          ) : (
            <View style={{ width: 110 }}><Input value={d.age} onChangeText={(t) => set({ age: t.replace(/[^0-9]/g, "") })} keyboardType="number-pad" placeholder="Years" invalid={!!errors.age} accessibilityLabel="Age in years" /></View>
          )}
        </View>
      </Field>
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Field label="National ID (NIN)" error={errors.national_id} hint="Optional but best for finding the same person again">
            <Input value={d.national_id} onChangeText={(national_id) => set({ national_id: national_id.toUpperCase() })} autoCapitalize="characters" placeholder="e.g. CM9001234567XY" invalid={!!errors.national_id} />
          </Field>
        </View>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Field label="Hospital / IP number" hint="The number on the facility file">
            <Input value={d.hospital_number} onChangeText={(hospital_number) => set({ hospital_number })} autoCapitalize="characters" placeholder="e.g. IP-2026-04512" />
          </Field>
        </View>
      </View>
      {!d.national_id && !d.hospital_number ? (
        <Text style={{ color: colors.warning, fontSize: 12 }}>Without a NIN or hospital number, duplicates can only be found by name and age.</Text>
      ) : null}
    </View>
  );
}

const SITES = ["Urinary tract", "Bloodstream", "Respiratory", "Skin / soft tissue", "Intra-abdominal", "CNS", "Bone / joint", "Other"] as const;

export function AdmissionSection({ draft: d, set, errors, hospital }: SectionProps & { hospital: string }) {
  const { colors } = useTheme();
  const [moreDx, setMoreDx] = useState(false);
  const dxOptions = moreDx ? UGANDA_COMMON_DIAGNOSES : UGANDA_COMMON_DIAGNOSES.slice(0, 6);
  return (
    <View>
      <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 14 }}>Facility: <Text style={{ color: colors.text, fontWeight: "600" }}>{hospital || "—"}</Text></Text>
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 200 }}>
          <Field label="Ward / unit"><Input value={d.ward} onChangeText={(ward) => set({ ward })} placeholder="e.g. Medical ward 4B, ICU" /></Field>
        </View>
        <View style={{ width: 200 }}>
          <Field label="Admission date" error={errors.admission_date} hint="Blank for outpatients">
            <Input value={d.admission_date} onChangeText={(admission_date) => set({ admission_date })} placeholder="YYYY-MM-DD" invalid={!!errors.admission_date} />
          </Field>
        </View>
      </View>
      <Field label="Working diagnosis" required error={errors.diagnosis}>
        <Input value={d.diagnosis} onChangeText={(diagnosis) => set({ diagnosis })} placeholder="Type or choose below" invalid={!!errors.diagnosis} />
        <View style={{ marginTop: 8 }}>
          <Chips options={dxOptions} value={d.diagnosis} onChange={(diagnosis) => set({ diagnosis })} />
        </View>
        {!moreDx ? <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 13, marginTop: 8 }} onPress={() => setMoreDx(true)}>More diagnoses</Text> : null}
      </Field>
      <Field label="Site of infection">
        <Chips options={SITES} value={d.infection_site as any} onChange={(infection_site) => set({ infection_site })} />
      </Field>
    </View>
  );
}

const COMMON_ALLERGIES = ["Penicillin", "Cephalosporins", "Sulfonamides (co-trimoxazole)", "Macrolides", "Quinolones"];

export function ClinicalSection({ draft: d, set, errors }: SectionProps) {
  const { colors } = useTheme();
  const [other, setOther] = useState("");
  const toggleAllergy = (a: string) =>
    set({ allergies: d.allergies.includes(a) ? d.allergies.filter((x) => x !== a) : [...d.allergies, a] });
  return (
    <View>
      <View style={{ width: 150 }}>
        <Field label="Weight (kg)" error={errors.weight_kg} hint="Needed for weight-based doses">
          <Input value={d.weight_kg} onChangeText={(t) => set({ weight_kg: t.replace(/[^0-9.]/g, "") })} keyboardType="decimal-pad" invalid={!!errors.weight_kg} />
        </Field>
      </View>

      <Field label="Drug allergies" required error={errors.allergies}>
        <Chips options={["none", "known"] as const} value={d.allergyStatus} onChange={(allergyStatus) => set({ allergyStatus })}
          getLabel={(v) => (v === "none" ? "No known allergies" : "Has allergies")} />
        {d.allergyStatus === "known" ? (
          <View style={{ marginTop: 10, gap: 8 }}>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
              {[...COMMON_ALLERGIES, ...d.allergies.filter((a) => !COMMON_ALLERGIES.includes(a))].map((a) => {
                const on = d.allergies.includes(a);
                return (
                  <Pressable key={a} onPress={() => toggleAllergy(a)} accessibilityRole="checkbox" accessibilityState={{ checked: on }}>
                    <Badge label={on ? `✓ ${a}` : a} tone={on ? "danger" : "neutral"} />
                  </Pressable>
                );
              })}
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <View style={{ flex: 1 }}><Input value={other} onChangeText={setOther} placeholder="Other allergy" onSubmitEditing={() => { if (other.trim()) { toggleAllergy(other.trim()); setOther(""); } }} /></View>
            </View>
          </View>
        ) : null}
      </Field>

      {canBePregnant(d) ? (
        <Field label="Pregnancy" required error={errors.pregnancy}>
          <Chips options={["Not pregnant", "Pregnant", "Unknown"] as const} value={d.pregnancy_status} onChange={(pregnancy_status) => set({ pregnancy_status })} />
        </Field>
      ) : null}

      <Field label="Kidney function" hint="Many antibiotics need dose changes in kidney impairment">
        <Chips options={["Normal", "Impaired (eGFR 30–59)", "Severe (eGFR <30)", "On dialysis"] as const} value={d.renal_function as any} onChange={(renal_function) => set({ renal_function })} />
      </Field>
      <Field label="Liver function">
        <Chips options={["Normal", "Impaired", "Severe"] as const} value={d.liver_function as any} onChange={(liver_function) => set({ liver_function })} />
      </Field>
      <Field label="Immunocompromised" required error={errors.immunocompromised} hint="e.g. advanced HIV, chemotherapy, transplant, long-term steroids">
        <Chips options={["no", "yes"] as const} value={d.immunocompromised} onChange={(immunocompromised) => set({ immunocompromised })} getLabel={(v) => (v === "yes" ? "Yes" : "No")} />
      </Field>
    </View>
  );
}

/** Read-only summary used on review steps. */
export function PatientSummary({ draft: d, hospital }: { draft: PatientDraft; hospital?: string }) {
  const { colors } = useTheme();
  const age = currentAge(d);
  const row = (k: string, v: string) => (
    <View key={k} style={{ flexDirection: "row", paddingVertical: 6, gap: 12 }}>
      <Text style={{ color: colors.subtext, width: 140, fontSize: 13 }}>{k}</Text>
      <Text style={{ color: colors.text, flex: 1, fontSize: 13, fontWeight: "600" }}>{v || "—"}</Text>
    </View>
  );
  return (
    <View>
      {row("Name", d.name)}
      {row("Sex · age", `${d.sex} · ${age ?? "?"} y${d.ageMode === "dob" ? ` (born ${d.dob})` : " (estimated)"}`)}
      {row("NIN", d.national_id)}
      {row("Hospital number", d.hospital_number)}
      {hospital ? row("Facility", hospital) : null}
      {row("Ward", d.ward)}
      {row("Admitted", d.admission_date || "Outpatient")}
      {row("Diagnosis", d.diagnosis)}
      {row("Site", d.infection_site)}
      {d.allergyStatus ? row("Allergies", d.allergyStatus === "none" ? "No known allergies" : d.allergies.join(", ")) : null}
    </View>
  );
}

export function DuplicateWarning({ matches, onUse, onIgnore }: { matches: any[]; onUse: (p: any) => void; onIgnore: () => void }) {
  const { colors } = useTheme();
  return (
    <Callout tone="warning" title="This patient may already be registered">
      <View style={{ gap: 8, marginTop: 6 }}>
        {matches.map((m) => (
          <View key={m.id} style={{ flexDirection: "row", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
            <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>
              <Text style={{ fontWeight: "700" }}>{m.name}</Text> · {m.age}y {m.sex} · {m.hospital}{m.national_id ? ` · ${m.national_id}` : ""}
              {m.risk === "high" ? "  (very likely the same person)" : ""}
            </Text>
            <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 13 }} onPress={() => onUse(m)}>Use this record</Text>
          </View>
        ))}
        <Text style={{ color: colors.subtext, fontWeight: "600", fontSize: 13 }} onPress={onIgnore}>None of these. Register a new patient</Text>
      </View>
    </Callout>
  );
}
