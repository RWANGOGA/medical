import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { Screen } from "../../components/screen";
import { Badge, Button, Callout, Card, Grid, PageHeader, Section } from "../../components/ui";
import { AlertList, HospitalPicker, IndicatorTiles } from "../surveillance/widgets";
import { UGANDA_PRIORITY_PATHOGENS } from "../../constants/uganda";
import { downloadApk } from "../../constants/downloads";
import { useResponsive } from "../../utils/responsive";
import { navRole } from "../../constants/navigation";

const INSTALL_DISMISSED = "steward:install-banner:dismissed";

/** Phone-web only, dismissible once: replaces the old modal shown on every page. */
function InstallBanner() {
  const { isPhone } = useResponsive();
  const [show, setShow] = useState(false);
  useEffect(() => {
    if (Platform.OS !== "web" || !isPhone) return;
    AsyncStorage.getItem(INSTALL_DISMISSED).then((v) => setShow(!v)).catch(() => undefined);
  }, [isPhone]);
  if (!show) return null;
  const dismiss = () => {
    setShow(false);
    AsyncStorage.setItem(INSTALL_DISMISSED, "1").catch(() => undefined);
  };
  return (
    <View style={{ marginBottom: 16 }}>
      <Callout
        tone="info"
        icon="phone-portrait-outline"
        title="Use Steward AMR as an app"
        action={
          <Pressable onPress={dismiss} accessibilityLabel="Dismiss" hitSlop={10}>
            <Ionicons name="close" size={18} color="#64748B" />
          </Pressable>
        }
      >
        <Text style={{ fontSize: 13, lineHeight: 19, color: "#334155" }}>
          Download the Android app for offline use on the ward.{" "}
          <Text style={{ fontWeight: "700", color: "#0369A1" }} onPress={() => { downloadApk().catch(() => undefined); dismiss(); }}>
            Download APK
          </Text>
        </Text>
      </Callout>
    </View>
  );
}

function SearchBox() {
  const { colors } = useTheme();
  const router = useRouter();
  const [q, setQ] = useState("");
  const go = () => router.push(q.trim() ? (`/search?q=${encodeURIComponent(q.trim())}` as any) : "/search");
  return (
    <View style={[styles.search, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Ionicons name="search" size={18} color={colors.subtext} />
      <TextInput
        value={q}
        onChangeText={setQ}
        onSubmitEditing={go}
        placeholder="Search an organism or antibiotic, e.g. Klebsiella, ceftriaxone"
        placeholderTextColor={colors.subtext}
        style={[styles.searchInput, { color: colors.text }]}
        returnKeyType="search"
        accessibilityLabel="Search organisms and antibiotics"
      />
      <Button label="Search" size="sm" onPress={go} />
    </View>
  );
}

/** Public landing page and the home for students. */
export function PublicHome() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const [hospital, setHospital] = useState("");
  const role = navRole(user);

  return (
    <Screen>
      <InstallBanner />
      <PageHeader
        eyebrow={role === "student" ? "Student access" : "Antimicrobial stewardship · Uganda"}
        title={role === "student" ? `Welcome, ${user?.full_name?.split(" ")[0] ?? ""}` : "Know your local resistance before you prescribe"}
        subtitle="Hospital antibiograms built from real culture results, WHO AWaRe guidance and Uganda Clinical Guidelines 2023, working offline on any device."
      />
      <SearchBox />

      {!isAuthenticated ? (
        <Card style={{ marginTop: 16 }}>
          <View style={styles.cta}>
            <View style={{ flex: 1, minWidth: 220 }}>
              <Text style={[styles.ctaTitle, { color: colors.text }]}>Working in a Ugandan health facility?</Text>
              <Text style={[styles.ctaText, { color: colors.subtext }]}>
                Create an account to record patients, cultures and antibiotic courses. Clinical accounts are verified by your administrator.
              </Text>
            </View>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <Button label="Create account" onPress={() => router.push("/register")} />
              <Button label="Sign in" variant="secondary" onPress={() => router.push("/login")} />
            </View>
          </View>
        </Card>
      ) : null}

      <Section title="Resistance indicators" style={{ marginTop: 24 }} action={<HospitalPickerCompact value={hospital} onChange={setHospital} />}>
        <IndicatorTiles hospital={hospital} />
        <Text style={[styles.note, { color: colors.subtext }]}>
          Calculated from first isolates recorded in Steward AMR (WHO GLASS first-isolate rule). Small numbers are shown with their denominators. Interpret them with caution.
        </Text>
      </Section>

      <Section title="Alerts">
        <AlertList hospital={hospital} />
      </Section>

      <Section title="Where to go next">
        <Grid columns={3} phoneColumns={1}>
          <Shortcut icon="pulse-outline" title="Antibiogram" text="% susceptible by organism and drug, with trends." route="/resistance" />
          <Shortcut icon="book-outline" title="Treatment guidelines" text="UCG 2023 first-line therapy for common infections." route="/guidelines" />
          <Shortcut icon="bar-chart-outline" title="Antibiotic consumption" text="DDD per 100 patient-days and AWaRe balance." route="/consumption" />
          {role === "student" ? (
            <Shortcut icon="medkit-outline" title="Decision support" text="Practise choosing therapy for a case." route="/cds" />
          ) : null}
        </Grid>
      </Section>

      <Section title="WHO priority pathogens in Uganda">
        <Card padded={false}>
          {UGANDA_PRIORITY_PATHOGENS.map((p, i) => (
            <View key={p.name} style={[styles.pathogen, { borderBottomColor: colors.border, borderBottomWidth: i === UGANDA_PRIORITY_PATHOGENS.length - 1 ? 0 : StyleSheet.hairlineWidth }]}>
              <View style={{ flex: 1 }}>
                <Text style={[styles.pathTitle, { color: colors.text }]}>{p.name}</Text>
                <Text style={[styles.pathText, { color: colors.subtext }]}>{p.localNote}</Text>
              </View>
              <Badge label={p.concern} tone={p.concern === "Critical" ? "danger" : p.concern === "High" ? "warning" : "neutral"} />
            </View>
          ))}
        </Card>
      </Section>
    </Screen>
  );
}

function HospitalPickerCompact(props: { value: string; onChange: (h: string) => void }) {
  return <View style={{ maxWidth: 640 }}><HospitalPicker {...props} /></View>;
}

function Shortcut({ icon, title, text, route }: { icon: any; title: string; text: string; route: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Card onPress={() => router.push(route as any)} accessibilityLabel={title} style={{ minHeight: 110 }}>
      <View style={[styles.scIcon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={[styles.ctaTitle, { color: colors.text, marginTop: 10 }]}>{title}</Text>
      <Text style={[styles.ctaText, { color: colors.subtext }]}>{text}</Text>
    </Card>
  );
}

/** Signed in, waiting for an administrator to verify the clinical role. */
export function PendingHome() {
  const { colors } = useTheme();
  const { user, refreshUser, logout } = useAuth();
  const router = useRouter();
  const [checking, setChecking] = useState(false);
  return (
    <Screen wide={false}>
      <PageHeader eyebrow="Account verification" title="Your account is waiting for approval" />
      <Callout tone="warning" title="Patient data is locked until you are verified">
        <Text style={{ color: colors.text, fontSize: 13, lineHeight: 20 }}>
          An administrator at {user?.hospital || "your facility"} needs to confirm that you are a registered{" "}
          {user?.role === "lab_attendant" ? "laboratory officer" : user?.role ?? "clinician"}. This protects patient records
          and the clinical discussion. You will have full access as soon as you are approved.
        </Text>
      </Callout>
      <View style={{ flexDirection: "row", gap: 8, marginTop: 16, flexWrap: "wrap" }}>
        <Button
          label="Check again"
          icon="refresh"
          loading={checking}
          onPress={async () => { setChecking(true); await refreshUser(); setChecking(false); }}
        />
        <Button label="Sign out" variant="secondary" onPress={logout} />
      </View>
      <Section title="Available while you wait" style={{ marginTop: 28 }}>
        <Grid columns={2} phoneColumns={1}>
          <Shortcut icon="pulse-outline" title="Antibiogram" text="Local resistance from recorded isolates." route="/resistance" />
          <Shortcut icon="book-outline" title="Guidelines" text="UCG 2023 first-line therapy." route="/guidelines" />
        </Grid>
      </Section>
    </Screen>
  );
}

const styles = StyleSheet.create({
  search: { flexDirection: "row", alignItems: "center", gap: 10, borderWidth: 1, borderRadius: 12, paddingLeft: 14, paddingRight: 6, height: 52 },
  searchInput: { flex: 1, fontSize: 15, height: "100%" },
  cta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 },
  ctaTitle: { fontSize: 15, fontWeight: "700" },
  ctaText: { fontSize: 13, lineHeight: 19, marginTop: 4 },
  note: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  pathogen: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  pathTitle: { fontSize: 14, fontWeight: "600" },
  pathText: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  scIcon: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
});
