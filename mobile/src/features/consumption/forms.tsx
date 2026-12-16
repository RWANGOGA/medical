import { useState } from "react";
import { Text, View } from "react-native";
import { api } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { Badge, Button, Callout, Card, Field, Input } from "../../components/ui";
import { Select } from "../../components/select";

import { kampalaDate } from "../../utils/dates";
export { kampalaDate };

export function monthsBack(n: number) {
  const [y, m] = kampalaDate().slice(0, 7).split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 - n, 1));
  return d.toISOString().slice(0, 7);
}

export function monthLabel(month: string) {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, 1)).toLocaleDateString("en-GB", { month: "short", year: "numeric", timeZone: "UTC" });
}


export function PatientDaysForm({
  hospital, existing, onSaved, onCancel,
}: { hospital: string; existing: any[]; onSaved: (msg: string) => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const months = Array.from({ length: 12 }, (_, i) => monthsBack(i)).map((m, i) => {
    const had = existing.find((a) => a.period === m && a.hospital === hospital);
    return { value: m, label: monthLabel(m), description: had ? `Recorded: ${had.patient_days.toLocaleString()} patient-days` : i === 0 ? "Month in progress" : "Not recorded yet" };
  });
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
        <View style={{ maxWidth: 320 }}>
          <Select value={period} options={months} onChange={setPeriod} title="Month" invalid={!!errors.period} />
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
