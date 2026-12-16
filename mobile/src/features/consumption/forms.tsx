import { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { AwareBadge, Badge, Button, Callout, Card, Chips, Field, Input } from "../../components/ui";

/** Today's date in Uganda as YYYY-MM-DD. */
export function kampalaDate(offsetDays = 0) {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Africa/Kampala", year: "numeric", month: "2-digit", day: "2-digit",
  }).format(new Date(Date.now() + offsetDays * 86400000));
}

export function monthsBack(n: number) {
  const [y, m] = kampalaDate().slice(0, 7).split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return d.toISOString().slice(0, 7);
}

export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}

function dateProblem(v: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return "Use YYYY-MM-DD";
  const d = new Date(`${v}T00:00:00Z`);
  if (Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== v) return "This date does not exist";
  if (v > kampalaDate()) return "Cannot be in the future";
  return null;
}

/* WHO DDD (mg) by route, mirrored from the API so the form can preview DDDs. */
const ROUTE_DDD: Record<string, { O?: number; P?: number }> = {
  amoxi: { O: 1500, P: 3000 }, coamox: { O: 1500, P: 3000 }, ampi: { P: 6000 },
  cipro: { O: 1000, P: 800 }, clinda: { O: 1200, P: 1800 }, merope: { P: 3000 }, cefepime: { P: 4000 },
};

const ROUTES = ["PO", "IV", "IM"] as const;
const PER_DAY = ["1", "2", "3", "4", "6"] as const;
const PER_DAY_LABEL: Record<string, string> = { "1": "Once", "2": "Twice", "3": "3×", "4": "4×", "6": "6×" };

export function RecordUseForm({
  hospital, onSaved, onCancel,
}: { hospital: string; onSaved: (msg: string) => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const abx = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const [query, setQuery] = useState("");
  const [drug, setDrug] = useState<any | null>(null);
  const [route, setRoute] = useState<(typeof ROUTES)[number] | "">("");
  const [start, setStart] = useState(kampalaDate());
  const [days, setDays] = useState("");
  const [dose, setDose] = useState("");
  const [unit, setUnit] = useState<"mg" | "g">("mg");
  const [perDay, setPerDay] = useState<(typeof PER_DAY)[number] | "">("");
  const [ward, setWard] = useState("");
  const [indication, setIndication] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const matches = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (abx.data ?? []).filter((a: any) => !q || a.generic_name.toLowerCase().includes(q)).slice(0, q ? 8 : 12);
  }, [abx.data, query]);

  const dailyMg = dose && perDay ? Number(dose) * (unit === "g" ? 1000 : 1) * Number(perDay) : null;
  const code = route === "PO" ? "O" : route ? "P" : "";
  const ref = drug ? (code && ROUTE_DDD[drug.id]?.[code as "O" | "P"]) || drug.ddd_value_mg : null;
  const dddPerDay = dailyMg && ref && drug?.id !== "colistin" ? dailyMg / ref : null;

  const save = async () => {
    const e: Record<string, string> = {};
    if (!drug) e.drug = "Choose the antibiotic";
    if (!route) e.route = "Choose the route";
    const dp = dateProblem(start);
    if (dp) e.start = dp;
    const n = Number(days);
    if (!days || !Number.isInteger(n) || n < 1 || n > 180) e.days = "Whole days, 1–180";
    if ((dose && !perDay) || (!dose && perDay)) e.dose = "Enter both the dose and how often, or leave both blank";
    if (dose && !(Number(dose) > 0)) e.dose = "Dose must be a positive number";
    if (dailyMg && dailyMg > 100000) e.dose = "That is more than 100 g a day. Check the unit";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setServerError(null);
    try {
      await api.recordAmcUse({
        antibiotic_id: drug.id, hospital, unit: ward.trim(), start_date: start, duration_days: n,
        daily_dose_mg: dailyMg, route, indication: indication.trim(),
      });
      onSaved(`${drug.generic_name}: ${n} day${n > 1 ? "s" : ""} recorded${dddPerDay ? ` (${(dddPerDay * n).toFixed(1)} DDD)` : " (dose estimated at 1 DDD/day)"}.`);
    } catch (err: any) {
      setServerError(err?.message ?? "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginBottom: 20 }}>
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700", marginBottom: 4 }}>Record antibiotic use</Text>
      <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 14, lineHeight: 19 }}>
        Courses started on patient records are counted automatically. Use this form for pharmacy or ward-stock
        data, or for patients who are not registered, so nothing is counted twice.
      </Text>
      {serverError ? <View style={{ marginBottom: 12 }}><Callout tone="danger">{serverError}</Callout></View> : null}

      <Field label="Antibiotic" required error={errors.drug}>
        {drug ? (
          <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
            <Text style={{ color: colors.text, fontWeight: "700", fontSize: 15 }}>{drug.generic_name}</Text>
            <AwareBadge category={drug.aware_category} />
            <Text style={{ color: colors.subtext, fontSize: 12 }}>{drug.atc_code}</Text>
            <Button size="sm" variant="ghost" label="Change" onPress={() => { setDrug(null); setQuery(""); }} />
          </View>
        ) : (
          <>
            <Input value={query} onChangeText={setQuery} placeholder="Search antibiotics" accessibilityLabel="Search antibiotics" />
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
              {matches.map((a: any) => (
                <Pressable key={a.id} onPress={() => { setDrug(a); setErrors((x) => ({ ...x, drug: "" })); }}
                  accessibilityRole="button" accessibilityLabel={a.generic_name}
                  style={{ flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: 999, paddingLeft: 10, paddingRight: 4, paddingVertical: 4 }}>
                  <Text style={{ color: colors.text, fontSize: 13 }}>{a.generic_name}</Text>
                  <AwareBadge category={a.aware_category} />
                </Pressable>
              ))}
            </View>
          </>
        )}
      </Field>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <View style={{ minWidth: 200 }}>
          <Field label="Route" required error={errors.route}>
            <Chips options={ROUTES} value={route} onChange={setRoute} getLabel={(r) => (r === "PO" ? "Oral" : r)} />
          </Field>
        </View>
        <View style={{ minWidth: 260, flex: 1 }}>
          <Field label="Start date" required error={errors.start}>
            <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
              <View style={{ width: 140 }}><Input value={start} onChangeText={setStart} invalid={!!errors.start} /></View>
              <Chips options={[kampalaDate(), kampalaDate(-1)]} value={start} onChange={setStart}
                getLabel={(d) => (d === kampalaDate() ? "Today" : "Yesterday")} />
            </View>
          </Field>
        </View>
        <View style={{ width: 120 }}>
          <Field label="Days" required error={errors.days}>
            <Input value={days} onChangeText={(t) => setDays(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="e.g. 5" invalid={!!errors.days} />
          </Field>
        </View>
      </View>

      <Field label="Dose per administration and frequency (optional)" error={errors.dose}
        hint={dddPerDay ? `= ${dailyMg! >= 1000 ? `${dailyMg! / 1000} g` : `${dailyMg} mg`} a day ≈ ${dddPerDay.toFixed(2)} WHO DDD per day`
          : "Without a dose, 1 DDD per day is assumed (WHO GLASS fallback). Real doses give a more accurate picture."}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <View style={{ width: 100 }}><Input value={dose} onChangeText={(t) => setDose(t.replace(/[^0-9.]/g, ""))} keyboardType="decimal-pad" placeholder="500" invalid={!!errors.dose} /></View>
          <Chips options={["mg", "g"] as const} value={unit} onChange={setUnit} />
        </View>
        <View style={{ marginTop: 8 }}>
          <Chips options={PER_DAY} value={perDay} onChange={setPerDay} getLabel={(v) => `${PER_DAY_LABEL[v]} daily`} />
        </View>
      </Field>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
        <View style={{ flex: 1, minWidth: 200 }}><Field label="Ward / unit"><Input value={ward} onChangeText={setWard} placeholder="e.g. ICU, Medical ward 4B" /></Field></View>
        <View style={{ flex: 1, minWidth: 200 }}><Field label="Indication"><Input value={indication} onChangeText={setIndication} placeholder="e.g. Surgical prophylaxis" /></Field></View>
      </View>
      <Text style={{ color: colors.subtext, fontSize: 12, marginBottom: 12 }}>Recorded for {hospital || "your facility"}.</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label="Save" icon="checkmark" loading={busy} onPress={save} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </Card>
  );
}

export function PatientDaysForm({
  hospital, existing, onSaved, onCancel,
}: { hospital: string; existing: any[]; onSaved: (msg: string) => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const recent = [monthsBack(1), monthsBack(0), monthsBack(2)];
  const [period, setPeriod] = useState(monthsBack(1));
  const [pd, setPd] = useState("");
  const [admissions, setAdmissions] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const current = existing.find((a) => a.period === period && a.hospital === hospital);

  const save = async () => {
    const e: Record<string, string> = {};
    if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) e.period = "Use YYYY-MM";
    else if (period > kampalaDate().slice(0, 7)) e.period = "Cannot be a future month";
    if (!pd || Number(pd) < 1) e.pd = "Enter the patient-days for the month";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    setServerError(null);
    try {
      await api.recordAmcActivity({ hospital, period, patient_days: Number(pd), admissions: admissions ? Number(admissions) : 0 });
      onSaved(`${monthLabel(period)}: ${Number(pd).toLocaleString()} patient-days saved.`);
    } catch (err: any) {
      setServerError(err?.message ?? "Could not save.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginBottom: 20 }}>
      <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700", marginBottom: 4 }}>Monthly patient-days</Text>
      <Text style={{ color: colors.subtext, fontSize: 13, marginBottom: 14, lineHeight: 19 }}>
        Patient-days are the sum of inpatients counted at midnight each day of the month (from the ward census or HMIS).
        They are the denominator for DDD and days of therapy per 100 patient-days.
      </Text>
      {serverError ? <View style={{ marginBottom: 12 }}><Callout tone="danger">{serverError}</Callout></View> : null}
      <Field label="Month" required error={errors.period}>
        <View style={{ flexDirection: "row", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <View style={{ width: 110 }}><Input value={period} onChangeText={setPeriod} placeholder="YYYY-MM" invalid={!!errors.period} /></View>
          <Chips options={recent} value={period} onChange={setPeriod} getLabel={monthLabel} />
        </View>
      </Field>
      {current ? (
        <View style={{ marginBottom: 12 }}>
          <Badge tone="warning" label={`Already recorded: ${current.patient_days.toLocaleString()} patient-days. Saving replaces it.`} />
        </View>
      ) : null}
      <View style={{ flexDirection: "row", gap: 16, flexWrap: "wrap" }}>
        <View style={{ width: 170 }}>
          <Field label="Patient-days" required error={errors.pd}>
            <Input value={pd} onChangeText={(t) => setPd(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" placeholder="e.g. 3200" invalid={!!errors.pd} />
          </Field>
        </View>
        <View style={{ width: 170 }}>
          <Field label="Admissions (optional)">
            <Input value={admissions} onChangeText={(t) => setAdmissions(t.replace(/[^0-9]/g, ""))} keyboardType="number-pad" />
          </Field>
        </View>
      </View>
      <Text style={{ color: colors.subtext, fontSize: 12, marginBottom: 12 }}>For {hospital || "your facility"}.</Text>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label="Save" icon="checkmark" loading={busy} onPress={save} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </Card>
  );
}
