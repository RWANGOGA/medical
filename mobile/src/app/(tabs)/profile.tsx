import React, { useState } from "react";
import { Platform, Text, View } from "react-native";
import { useRouter } from "expo-router";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { useI18n } from "../../context/I18nContext";
import { useAssistant } from "../../context/AssistantContext";
import { Screen } from "../../components/screen";
import { Badge, Button, Callout, Card, Chips, Field, Input, KeyValue, PageHeader, Section } from "../../components/ui";
import { api } from "../../services/api";
import { Row } from "../../features/home/ClinicianHome";
import { initials } from "../../components/shell";
import { ROLE_LABEL, itemsFor, navRole, primaryFor } from "../../constants/navigation";
import { LOCALES, LOCALE_LABEL_KEY } from "../../i18n";
import { downloadApk, openInstallHelp } from "../../constants/downloads";
import { formatUgandaDate } from "../../constants/uganda";
import { useResponsive } from "../../utils/responsive";

/** Account, settings and — on phones — every section not in the bottom bar. */
export default function ProfileScreen() {
  const router = useRouter();
  const { colors, mode, setMode } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const { openAssistant } = useAssistant();
  const { isDesktopOrLarger } = useResponsive();
  const role = navRole(user);
  const primaryKeys = new Set(primaryFor(role).map((i) => i.key));
  const more = itemsFor(role).filter((i) => !primaryKeys.has(i.key));
  const status = user?.approval_status ?? "approved";

  return (
    <Screen wide={false}>
      <PageHeader title={isAuthenticated ? "Account" : "More"} />

      {isAuthenticated && user ? (
        <Card style={{ marginBottom: 24 }}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 14, marginBottom: 8 }}>
            <View style={{ width: 52, height: 52, borderRadius: 26, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
              <Text style={{ color: colors.primary, fontWeight: "800", fontSize: 18 }}>{initials(user.full_name)}</Text>
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 18, fontWeight: "700" }}>{user.full_name}</Text>
              <Text style={{ color: colors.subtext, fontSize: 13 }}>
                {ROLE_LABEL[user.role] ?? user.role}{user.specialization ? ` · ${user.specialization}` : ""}
              </Text>
            </View>
            <Badge
              label={status === "approved" ? "Verified" : status === "pending" ? "Awaiting verification" : "Not verified"}
              tone={status === "approved" ? "success" : status === "pending" ? "warning" : "danger"}
            />
          </View>
          <KeyValue label="Facility" value={user.hospital || "—"} />
          <KeyValue label="Email" value={user.email || "—"} />
          <KeyValue label="Username" value={user.username} />
          {user.license_number ? <KeyValue label="Licence number" value={user.license_number} /> : null}
          {user.created_at ? <KeyValue label="Member since" value={formatUgandaDate(user.created_at)} /> : null}
        </Card>
      ) : (
        <Card style={{ marginBottom: 24 }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>Sign in to record patients and lab results</Text>
          <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 4, marginBottom: 12 }}>
            Surveillance data and guidelines are open to everyone.
          </Text>
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Button label="Sign in" onPress={() => router.push("/login")} />
            <Button label="Create account" variant="secondary" onPress={() => router.push("/register")} />
          </View>
        </Card>
      )}

      {!isDesktopOrLarger && more.length ? (
        <Section title="Sections">
          <Card padded={false}>
            {more.map((item) => (
              <Row key={item.key} icon={item.icon} title={t(item.i18n ?? "", item.label)} onPress={() => router.push(item.route as any)} />
            ))}
            {role !== "public" && role !== "pending" ? (
              <Row icon="sparkles-outline" title="Clinical assistant" onPress={() => openAssistant()} />
            ) : null}
          </Card>
        </Section>
      ) : null}

      {isAuthenticated ? <PasswordSection /> : null}

      <Section title="Preferences">
        <Card>
          <Text style={{ color: colors.text, fontWeight: "600", marginBottom: 8 }}>Appearance</Text>
          <Chips options={["system", "light", "dark"] as const} value={mode} onChange={setMode}
            getLabel={(m) => m[0].toUpperCase() + m.slice(1)} />
          <Text style={{ color: colors.text, fontWeight: "600", marginTop: 16, marginBottom: 8 }}>Language</Text>
          <Chips options={LOCALES} value={locale} onChange={setLocale} getLabel={(l) => t(LOCALE_LABEL_KEY[l])} />
        </Card>
      </Section>

      <Section title="App">
        <Card padded={false}>
          {Platform.OS === "web" ? (
            <>
              <Row icon="logo-android" title="Download the Android app" meta="Works offline on the ward" onPress={() => downloadApk().catch(() => undefined)} />
              <Row icon="help-circle-outline" title="Installation help" onPress={() => openInstallHelp().catch(() => undefined)} />
            </>
          ) : null}
          <Row icon="information-circle-outline" title="About AMR" meta="Standards, data sources and version" onPress={() => router.push("/about")} />
        </Card>
      </Section>

      {isAuthenticated ? (
        <Button label="Sign out" icon="log-out-outline" variant="secondary" full onPress={logout} />
      ) : null}
    </Screen>
  );
}


function PasswordSection() {
  const [open, setOpen] = useState(false);
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const problem = next && next.length < 8 ? "At least 8 characters" : next && !(/[a-z]/i.test(next) && /\d/.test(next)) ? "Use letters and at least one number" : confirm && confirm !== next ? "The two new passwords differ" : null;

  const save = async () => {
    setBusy(true); setMsg(null);
    try {
      await api.changePassword(current, next);
      setMsg({ tone: "success", text: "Password changed. Use the new password next time you sign in." });
      setCurrent(""); setNext(""); setConfirm(""); setOpen(false);
    } catch (e: any) {
      setMsg({ tone: "danger", text: e?.message ?? "Could not change the password." });
    } finally { setBusy(false); }
  };

  return (
    <Section title="Security">
      {msg ? <View style={{ marginBottom: 10 }}><Callout tone={msg.tone}>{msg.text}</Callout></View> : null}
      <Card>
        {!open ? (
          <Button label="Change password" icon="key-outline" variant="secondary" onPress={() => setOpen(true)} />
        ) : (
          <>
            <Field label="Current password"><Input value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" /></Field>
            <Field label="New password" error={problem && next && problem !== "The two new passwords differ" ? problem : undefined}>
              <Input value={next} onChangeText={setNext} secureTextEntry autoComplete="new-password" />
            </Field>
            <Field label="Repeat new password" error={problem === "The two new passwords differ" ? problem : undefined}>
              <Input value={confirm} onChangeText={setConfirm} secureTextEntry autoComplete="new-password" />
            </Field>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Save password" icon="checkmark" loading={busy} onPress={save} disabled={!current || !next || !confirm || !!problem} />
              <Button label="Cancel" variant="ghost" onPress={() => { setOpen(false); setCurrent(""); setNext(""); setConfirm(""); }} />
            </View>
          </>
        )}
      </Card>
    </Section>
  );
}
