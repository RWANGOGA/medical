import { useState } from "react";
import { Text, View } from "react-native";
import { useRouter } from "expo-router";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Button, Callout, Field, Input } from "../components/ui";
import { AuthLayout } from "../features/auth/AuthLayout";

export default function LoginScreen() {
  const router = useRouter();
  const { login } = useAuth();
  const { colors } = useTheme();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!username.trim() || !password) {
      setError("Enter your username and password.");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await api.login(username.trim(), password);
      await login(res.access_token, {
        id: res.user_id,
        username: res.username,
        full_name: res.full_name,
        role: res.role,
        hospital: res.hospital,
        specialization: res.specialization,
        approval_status: res.approval_status,
        email: res.email,
      });
      router.replace("/");
    } catch (e: any) {
      setError(e?.status === 401 ? "Incorrect username or password." : e?.message || "Could not sign in. Check your connection.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Antimicrobial resistance surveillance and stewardship for Ugandan hospitals"
      footer={
        <Text style={{ color: colors.subtext, fontSize: 14 }}>
          New here?{" "}
          <Text style={{ color: colors.primary, fontWeight: "700" }} onPress={() => router.push("/register")}>Create an account</Text>
        </Text>
      }
    >
      {error ? <View style={{ marginBottom: 14 }}><Callout tone="danger">{error}</Callout></View> : null}
      <Field label="Username or email">
        <Input value={username} onChangeText={setUsername} autoCapitalize="none" autoComplete="username" placeholder="e.g. dr.nakato" />
      </Field>
      <Field label="Password">
        <Input value={password} onChangeText={setPassword} secureTextEntry autoComplete="password" onSubmitEditing={submit} placeholder="••••••••" />
      </Field>
      <Button label="Sign in" onPress={submit} loading={loading} full />
    </AuthLayout>
  );
}
