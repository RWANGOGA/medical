import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { WizardFrame } from "../components/wizard";
import { Select } from "../components/select";
import { AwareBadge, Button, Callout, Card, Chips, Field, Input } from "../components/ui";
import { kampalaDate, pastDateProblem } from "../utils/dates";

const STEPS = [
  { key: "drug", title: "Antibiotic", hint: "Which antibiotic was given, and how." },
  { key: "course", title: "Course", hint: "When it started, for how long, and the dose." },
  { key: "where", title: "Ward & reason", hint: "Where it was used and why. Both help find where to improve prescribing." },
  { key: "review", title: "Review & save" },
];

/* WHO DDD (mg) by route, mirrored from the API so the preview matches the report. */
const ROUTE_DDD: Record<string, { O?: number; P?: number }> = {
  amoxi: { O: 1500, P: 3000 }, coamox: { O: 1500, P: 3000 }, ampi: { P: 6000 },
  cipro: { O: 1000, P: 800 }, clinda: { O: 1200, P: 1800 }, merope: { P: 3000 }, cefepime: { P: 4000 },
};

const ROUTES = [
  { value: "PO", label: "Oral", description: "Tablets, capsules or syrup" },
  { value: "IV", label: "Intravenous (IV)" },
  { value: "IM", label: "Intramuscular (IM)" },
];
const DURATIONS = ["1", "3", "5", "7", "10", "14", "21", "28", "other"].map((d) => ({
  value: d, label: d === "other" ? "Other…" : `${d} day${d === "1" ? "" : "s"}`,
}));
const FREQUENCIES = [
  { value: "1", label: "Once daily", description: "every 24 hours" },
  { value: "2", label: "Twice daily", description: "every 12 hours" },
  { value: "3", label: "Three times daily", description: "every 8 hours" },
  { value: "4", label: "Four times daily", description: "every 6 hours" },
  { value: "6", label: "Six times daily", description: "every 4 hours" },
];
const INDICATIONS = [
  { value: "Community-acquired infection", label: "Treatment – community-acquired infection" },
  { value: "Hospital-acquired infection", label: "Treatment – hospital-acquired infection" },
  { value: "Surgical prophylaxis", label: "Surgical prophylaxis" },
  { value: "Medical prophylaxis", label: "Medical prophylaxis" },
  { value: "Other / unknown", label: "Other or unknown" },
];

export default function RecordUseScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const { colors } = useTheme();
  const { user } = useAuth();
  const abx = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients });
  const uses = useQuery({ queryKey: ["amc-use"], queryFn: () => api.getAmcUse(100) });

  const [step, setStep] = useState(0);
  const [maxReached, setMaxReached] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<string | null>(null);

  const [drugId, setDrugId] = useState("");
  const [route, setRoute] = useState("");
  const [start, setStart] = useState(kampalaDate());
  const [duration, setDuration] = useState("");
  const [otherDays, setOtherDays] = useState("");
  const [dose, setDose] = useState("");
  const [unit, setUnit] = useState<"mg" | "g">("mg");
  const [perDay, setPerDay] = useState("");
  const [ward, setWard] = useState("");
  const [otherWard, setOtherWard] = useState("");
  const [indication, setIndication] = useState("");

  const drug = (abx.data ?? []).find((a: any) => a.id === drugId);
  const drugOptions = (abx.data ?? []).map((a: any) => ({
    value: a.id, label: a.generic_name, description: `${a.aware_category} · ${a.atc_code || "no ATC"}`,
    right: <AwareBadge category={a.aware_category} />,
  }));
  const wardOptions = useMemo(() => {
    const names = new Set<string>();
    (patients.data ?? []).forEach((p: any) => p.ward && names.add(p.ward.trim()));
    (uses.data ?? []).forEach((u: any) => u.unit && names.add(u.unit.trim()));
    return [...Array.from(names).sort().map((w) => ({ value: w, label: w })), { value: "__other", label: "Other ward…" }];
  }, [patients.data, uses.data]);

  const days = duration === "other" ? Number(otherDays) : Number(duration);
  const code = route === "PO" ? "O" : route ? "P" : "";
  const ref = drug ? (code && ROUTE_DDD[drug.id]?.[code as "O" | "P"]) || drug.ddd_value_mg : null;
  const dailyMg = dose && perDay ? Number(dose) * (unit === "g" ? 1000 : 1) * Number(perDay) : null;
  const dddPerDay = dailyMg && ref && drug?.id !== "colistin" ? dailyMg / ref : null;
  const wardName = ward === "__other" ? otherWard.trim() : ward;

  const go = (i: number) => { setStep(i); setMaxReached((m) => Math.max(m, i)); setError(null); };
  const clear = (k: string) => setErrors((e) => (e[k] ? { ...e, [k]: "" } : e));

  const validate = (s: number) => {
    const e: Record<string, string> = {};
    if (s === 0) {
      if (!drugId) e.drug = "Choose the antibiotic";
      if (!route) e.route = "Choose the route";
    }
    if (s === 1) {
      const dp = pastDateProblem(start, { earliest: "2000-01-01" });
      if (dp) e.start = dp;
      if (!duration) e.duration = "Choose the number of days";
      else if (!Number.isInteger(days) || days < 1 || days > 180) e.duration = "Whole days, 1–180";
      if ((dose && !perDay) || (!dose && perDay)) e.dose = "Give both the dose and how often, or leave both empty";
      else if (dose && !(Number(dose) > 0)) e.dose = "Dose must be a positive number";
      else if (dailyMg && dailyMg > 100000) e.dose = "More than 100 g a day. Check the unit";
    }
    if (s === 2 && ward === "__other" && !otherWard.trim()) e.ward = "Type the ward name";
    setErrors(e);
    return !Object.keys(e).filter((k) => e[k]).length;
  };

  const next = async () => {
    if (step < 3) {
      if (!validate(step)) { setError("Complete the highlighted fields"); return; }
      return go(step + 1);
    }
    setBusy(true);
    setError(null);
    try {
      await api.recordAmcUse({
        antibiotic_id: drugId, hospital: user?.hospital ?? "", unit: wardName, start_date: start, duration_days: days,
        daily_dose_mg: dailyMg, route, indication,
      });
      qc.invalidateQueries({ queryKey: ["amc-summary"] });
      qc.invalidateQueries({ queryKey: ["amc-use"] });
      setDone(`${drug.generic_name}, ${days} day${days > 1 ? "s" : ""}: ${dddPerDay ? `${(dddPerDay * days).toFixed(1)} DDD` : `${days} DDD (dose estimated)`}`);
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  };

  const reset = () => {
    setDone(null); setStep(0); setMaxReached(0); setDrugId(""); setRoute(""); setStart(kampalaDate()); setDuration("");
    setOtherDays(""); setDose(""); setPerDay(""); setIndication(""); setErrors({});
  };

  const kv = (k: string, v: string, to: number) => (
    <View key={k} style={{ flexDirection: "row", paddingVertical: 7, gap: 12, alignItems: "center", borderBottomWidth: 1, borderBottomColor: colors.border }}>
      <Text style={{ color: colors.subtext, width: 120, fontSize: 13 }}>{k}</Text>
      <Text style={{ color: colors.text, flex: 1, fontSize: 14, fontWeight: "600" }}>{v || "—"}</Text>
      <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "600" }} onPress={() => go(to)}>Edit</Text>
    </View>
  );

  if (done) {
    return (
      <WizardFrame title="Record antibiotic use" back="/consumption" steps={STEPS} current={3} maxReached={3} onJump={() => undefined} onNext={() => undefined} hideFooter>
        <Card>
          <View style={{ alignItems: "center", gap: 8, paddingVertical: 12 }}>
            <Ionicons name="checkmark-circle" size={44} color={colors.success} />
            <Text style={{ color: colors.text, fontSize: 18, fontWeight: "700" }}>Recorded</Text>
            <Text style={{ color: colors.subtext, fontSize: 14, textAlign: "center" }}>{done}</Text>
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, justifyContent: "center", marginTop: 8 }}>
            <Button label="Record another" icon="add" variant="secondary" onPress={reset} />
            <Button label="Back to consumption" icon="bar-chart-outline" onPress={() => router.replace("/consumption")} />
          </View>
        </Card>
      </WizardFrame>
    );
  }

  const body = [
    <Card key="drug">
      <Field label="Antibiotic" required error={errors.drug}>
        <Select value={drugId} options={drugOptions} onChange={(v) => { setDrugId(v); clear("drug"); }} searchable
          placeholder="Choose the antibiotic" title="Antibiotic" invalid={!!errors.drug} />
      </Field>
      <Field label="Route" required error={errors.route}>
        <Select value={route} options={ROUTES} onChange={(v) => { setRoute(v); clear("route"); }} placeholder="Choose the route" title="Route" invalid={!!errors.route} />
      </Field>
      {drug ? (
        <Callout tone={drug.aware_category === "Access" ? "success" : drug.aware_category === "Watch" ? "warning" : "danger"}
          title={`${drug.generic_name} is a WHO ${drug.aware_category} antibiotic`}>
          {`${drug.aware_category === "Access" ? "First choice for common infections." : drug.aware_category === "Watch" ? "Higher resistance potential. Use for specific indications only." : "Last resort. Use only for confirmed multidrug-resistant infections."}${ref ? ` WHO DDD${code ? ` (${code === "O" ? "oral" : "parenteral"})` : ""}: ${ref >= 1000 ? `${ref / 1000} g` : `${ref} mg`}.` : ""}`}
        </Callout>
      ) : null}
    </Card>,
    <Card key="course">
      <View style={{ flexDirection: "row", gap: 12, flexWrap: "wrap" }}>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Field label="Start date" required error={errors.start}>
            <Input value={start} onChangeText={(v) => { setStart(v); clear("start"); }} invalid={!!errors.start} accessibilityLabel="Start date" />
            <View style={{ marginTop: 8 }}>
              <Chips options={[kampalaDate(), kampalaDate(-1)]} value={start} onChange={setStart} getLabel={(d) => (d === kampalaDate() ? "Today" : "Yesterday")} />
            </View>
          </Field>
        </View>
        <View style={{ flex: 1, minWidth: 220 }}>
          <Field label="Duration" required error={errors.duration}>
            <Select value={duration} options={DURATIONS} onChange={(v) => { setDuration(v); clear("duration"); }} placeholder="Number of days" title="Duration" invalid={!!errors.duration} />
            {duration === "other" ? (
              <View style={{ marginTop: 8, width: 140 }}>
                <Input value={otherDays} onChangeText={(t) => setOtherDays(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="Days" />
              </View>
            ) : null}
          </Field>
        </View>
      </View>
      <Field label="Dose (optional)" error={errors.dose} hint={!dose && !perDay ? "Without a dose, 1 DDD per day is assumed." : undefined}>
        <View style={{ flexDirection: "row", gap: 8 }}>
          <View style={{ flex: 1 }}><Input value={dose} onChangeText={(t) => { setDose(t.replace(/[^0-9.]/g, "")); clear("dose"); }} keyboardType="decimal-pad" placeholder="Amount, e.g. 500" invalid={!!errors.dose} /></View>
          <View style={{ width: 96 }}><Select value={unit} options={[{ value: "mg", label: "mg" }, { value: "g", label: "g" }]} onChange={setUnit} title="Unit" /></View>
        </View>
        <View style={{ marginTop: 8 }}>
          <Select value={perDay} options={FREQUENCIES} onChange={(v) => { setPerDay(v); clear("dose"); }} placeholder="How often" title="Frequency" />
        </View>
      </Field>
      {dddPerDay ? (
        <Callout tone="info" title={`${dailyMg! >= 1000 ? `${dailyMg! / 1000} g` : `${dailyMg} mg`} a day = ${dddPerDay.toFixed(2)} DDD per day`}>
          {days ? `Over ${days} day${days > 1 ? "s" : ""}: ${(dddPerDay * days).toFixed(1)} DDD in total.` : "Choose the duration to see the total."}
        </Callout>
      ) : null}
    </Card>,
    <Card key="where">
      <Field label="Ward / unit" error={errors.ward}>
        <Select value={ward} options={wardOptions} onChange={(v) => { setWard(v); clear("ward"); }} searchable placeholder="Choose the ward" title="Ward / unit" invalid={!!errors.ward} />
        {ward === "__other" ? <View style={{ marginTop: 8 }}><Input value={otherWard} onChangeText={setOtherWard} placeholder="e.g. Paediatric ward 2" /></View> : null}
      </Field>
      <Field label="Indication">
        <Select value={indication} options={INDICATIONS} onChange={setIndication} placeholder="Why it was given" title="Indication" />
      </Field>
      <Text style={{ color: colors.subtext, fontSize: 12 }}>Recorded for {user?.hospital || "your facility"}.</Text>
    </Card>,
    <View key="review" style={{ gap: 12 }}>
      <Card>
        {kv("Antibiotic", drug ? `${drug.generic_name} (${drug.aware_category})` : "", 0)}
        {kv("Route", ROUTES.find((r) => r.value === route)?.label ?? "", 0)}
        {kv("Start", start, 1)}
        {kv("Duration", days ? `${days} day${days > 1 ? "s" : ""}` : "", 1)}
        {kv("Dose", dailyMg ? `${dose} ${unit} × ${FREQUENCIES.find((f) => f.value === perDay)?.label.toLowerCase()}` : "Not given (1 DDD/day assumed)", 1)}
        {kv("Ward", wardName, 2)}
        {kv("Indication", indication, 2)}
      </Card>
      <Callout tone="info">
        {`This adds ${dddPerDay && days ? (dddPerDay * days).toFixed(1) : days || "?"} DDD to ${user?.hospital || "your facility"}. Courses started on patient records are already counted, so only record use that is not on a patient record.`}
      </Callout>
    </View>,
  ][step];

  return (
    <WizardFrame
      title="Record antibiotic use"
      back="/consumption"
      steps={STEPS}
      current={step}
      maxReached={maxReached}
      onJump={go}
      onBack={() => go(step - 1)}
      onNext={next}
      nextLabel={step === 3 ? "Save" : "Next"}
      nextIcon={step === 3 ? "checkmark" : "arrow-forward"}
      nextLoading={busy}
      summary={[drug?.generic_name, route && ROUTES.find((r) => r.value === route)?.label, days ? `${days} d` : null].filter(Boolean).join(" · ")}
      error={error}
    >
      {body}
    </WizardFrame>
  );
}
