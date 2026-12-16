import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { api, setAuthToken } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Badge, Button, Callout, Chips, Field, Input } from "../components/ui";
import { AuthLayout } from "../features/auth/AuthLayout";
import { UGANDA_REFERRAL_HOSPITALS } from "../constants/uganda";

const ROLES = ["doctor", "nurse", "pharmacist", "lab_attendant", "student"] as const;
const ROLE_LABEL: Record<string, string> = {
  doctor: "Doctor", nurse: "Nurse", pharmacist: "Pharmacist", lab_attendant: "Laboratory", student: "Student",
};
const LICENCE_HINT: Record<string, string> = {
  doctor: "UMDPC registration number",
  nurse: "UNMC registration number",
  pharmacist: "Pharmaceutical Society of Uganda number",
  lab_attendant: "Allied Health Professionals Council number",
};

export default function RegisterScreen() {
  const router = useRouter();
  const { login } = useAuth();
  const { colors } = useTheme();
  const [role, setRole] = useState<(typeof ROLES)[number]>("doctor");
  const [f, setF] = useState({ full_name: "", email: "", username: "", password: "", confirm: "", hospital: "", specialization: "", license_number: "" });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const clinical = role !== "student";

  useEffect(() => { setAuthToken(null); }, []);

  const set = (k: keyof typeof f) => (v: string) => { setF({ ...f, [k]: v }); setErrors({ ...errors, [k]: "" }); };

  const validate = () => {
    const e: Record<string, string> = {};
    if (f.full_name.trim().length < 2) e.full_name = "Enter your full name";
    if (!/^\S+@\S+\.\S+$/.test(f.email.trim())) e.email = "Enter a valid email address";
    if (f.username.trim().length < 3) e.username = "At least 3 characters";
    if (f.password.length < 8) e.password = "At least 8 characters";
    if (f.confirm !== f.password) e.confirm = "Passwords do not match";
    if (f.hospital.trim().length < 2) e.hospital = "Enter your facility";
    if (clinical && f.license_number.trim().length < 3) e.license_number = "Needed so an administrator can verify you";
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const submit = async () => {
    if (!validate()) return;
    setLoading(true);
    setServerError(null);
    try {
      const { confirm, ...payload } = f;
      const res = await api.register({ ...payload, role });
      await login(res.access_token, {
        id: res.user_id, username: res.username, full_name: res.full_name, role: res.role,
        hospital: res.hospital, specialization: res.specialization,
        approval_status: res.approval_status, email: res.email,
      });
      router.replace("/");
    } catch (e: any) {
      setServerError(e?.message || "Could not create the account.");
    } finally {
      setLoading(false);
    }
  };

  const suggestions = f.hospital.length >= 2
    ? UGANDA_REFERRAL_HOSPITALS.filter((h) => h.toLowerCase().includes(f.hospital.toLowerCase()) && h !== f.hospital).slice(0, 4)
    : [];

  return (
    <AuthLayout
      title="Create your account"
      subtitle="For health workers and students in Ugandan facilities"
      footer={
        <Text style={{ color: colors.subtext, fontSize: 14 }}>
          Already registered?{" "}
          <Text style={{ color: colors.primary, fontWeight: "700" }} onPress={() => router.push("/login")}>Sign in</Text>
        </Text>
      }
    >
      {serverError ? <View style={{ marginBottom: 14 }}><Callout tone="danger">{serverError}</Callout></View> : null}
      <Field label="I am a" hint={clinical
        ? "Clinical accounts can see patient records once an administrator verifies your licence."
        : "Students can use guidelines, surveillance data and decision support, but not patient records."}>
        <Chips options={ROLES} value={role} onChange={setRole} getLabel={(r) => ROLE_LABEL[r]} />
      </Field>
      <Field label="Full name" required error={errors.full_name}>
        <Input value={f.full_name} onChangeText={set("full_name")} invalid={!!errors.full_name} placeholder="e.g. Dr. Sarah Nakato" autoComplete="name" />
      </Field>
      <Field label="Email" required error={errors.email}>
        <Input value={f.email} onChangeText={set("email")} invalid={!!errors.email} autoCapitalize="none" keyboardType="email-address" autoComplete="email" />
      </Field>
      <Field label="Facility" required error={errors.hospital}>
        <Input value={f.hospital} onChangeText={set("hospital")} invalid={!!errors.hospital} placeholder="e.g. Mulago National Referral Hospital" />
      </Field>
      {suggestions.length ? (
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: -6, marginBottom: 12 }}>
          {suggestions.map((h) => (
            <Pressable key={h} onPress={() => set("hospital")(h)}><Badge label={h} tone="primary" /></Pressable>
          ))}
        </View>
      ) : null}
      {clinical ? (
        <Field label="Professional licence number" required error={errors.license_number} hint={LICENCE_HINT[role]}>
          <Input value={f.license_number} onChangeText={set("license_number")} invalid={!!errors.license_number} autoCapitalize="characters" />
        </Field>
      ) : null}
      <Field label={role === "student" ? "Programme (optional)" : "Specialty or department (optional)"}>
        <Input value={f.specialization} onChangeText={set("specialization")} placeholder={role === "student" ? "e.g. MBChB Year 4" : "e.g. Internal Medicine"} />
      </Field>
      <Field label="Username" required error={errors.username}>
        <Input value={f.username} onChangeText={set("username")} invalid={!!errors.username} autoCapitalize="none" autoComplete="username" />
      </Field>
      <Field label="Password" required error={errors.password} hint="At least 8 characters">
        <Input value={f.password} onChangeText={set("password")} invalid={!!errors.password} secureTextEntry autoComplete="new-password" />
      </Field>
      <Field label="Confirm password" required error={errors.confirm}>
        <Input value={f.confirm} onChangeText={set("confirm")} invalid={!!errors.confirm} secureTextEntry onSubmitEditing={submit} />
      </Field>
      <Button label="Create account" onPress={submit} loading={loading} full />
    </AuthLayout>
  );
}
