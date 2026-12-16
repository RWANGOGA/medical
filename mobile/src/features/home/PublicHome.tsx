import React, { useEffect, useState } from "react";
import { Platform, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { useQuery } from "@tanstack/react-query";
import { api } from "../../services/api";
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
  const { colors } = useTheme();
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
        title="Use AMR as an app"
        action={
          <Pressable onPress={dismiss} accessibilityLabel="Dismiss" hitSlop={10}>
            <Ionicons name="close" size={18} color={colors.subtext} />
          </Pressable>
        }
      >
        <Text style={{ fontSize: 13, lineHeight: 19, color: colors.text }}>
          Download the Android app for offline use on the ward.{" "}
          <Text style={{ fontWeight: "700", color: colors.primary }} onPress={() => { downloadApk().catch(() => undefined); dismiss(); }}>
            Download APK
          </Text>
        </Text>
      </Callout>
    </View>
  );
}

function SearchBox() {
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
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
        placeholder={isPhone ? "Organism or antibiotic…" : "Search an organism or antibiotic, e.g. Klebsiella, ceftriaxone"}
        placeholderTextColor={colors.subtext}
        style={[styles.searchInput, { color: colors.text }]}
        returnKeyType="search"
        accessibilityLabel="Search organisms and antibiotics"
      />
      {isPhone ? (
        <Pressable onPress={go} accessibilityRole="button" accessibilityLabel="Search" hitSlop={8}
          style={{ width: 40, height: 40, borderRadius: 10, backgroundColor: colors.primary, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="arrow-forward" size={18} color={colors.onPrimary} />
        </Pressable>
      ) : <Button label="Search" size="sm" onPress={go} />}
    </View>
  );
}

const HERO_BG = "#0C4A6E";
const HERO_SOFT = "#BAE6FD";

/** Public landing page and the home for students. */
export function PublicHome() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, isAuthenticated } = useAuth();
  const { isPhone } = useResponsive();
  const [hospital, setHospital] = useState("");
  const role = navRole(user);
  const stats = useQuery({ queryKey: ["public-stats"], queryFn: api.getPublicStats });
  const st = stats.data;

  return (
    <Screen>
      <InstallBanner />

      {/* Hero */}
      <View style={[styles.hero, { backgroundColor: HERO_BG, padding: isPhone ? 20 : 36 }]}>
        <Text style={[styles.heroEyebrow, { color: HERO_SOFT }]}>
          {role === "student" ? `Welcome, ${user?.full_name?.split(" ")[0] ?? ""} · student access` : "Antimicrobial resistance · Uganda"}
        </Text>
        <Text style={[styles.heroTitle, { fontSize: isPhone ? 28 : 40, lineHeight: isPhone ? 34 : 46 }]} accessibilityRole="header">
          Know your local resistance before you prescribe
        </Text>
        <Text style={styles.heroText}>
          Hospital antibiograms built from real culture results, antibiotic use measured the WHO way, and treatment guidance from the Uganda Clinical Guidelines 2023, on the web and as an Android app.
        </Text>
        <View style={{ marginTop: 20 }}><SearchBox /></View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 16 }}>
          {!isAuthenticated ? (
            <>
              <Button label="Create account" icon="person-add-outline" onPress={() => router.push("/register")} />
              <Button label="Sign in" variant="secondary" onPress={() => router.push("/login")} />
            </>
          ) : role === "student" ? (
            <Button label="Practise with decision support" icon="medkit-outline" onPress={() => router.push("/cds")} />
          ) : null}
          <Button label="See the antibiogram" icon="pulse-outline" variant={isAuthenticated ? "primary" : "secondary"} onPress={() => router.push("/resistance")} />
        </View>

        <View style={[styles.statsRow, { marginTop: isPhone ? 20 : 28 }]}>
          {[
            ["First isolates", st?.first_isolates],
            ["Facilities reporting", st?.facilities_reporting],
            ["Organisms tracked", st?.organisms],
            ["Antibiotics in reference", st?.antibiotics],
          ].map(([label, value]) => (
            <View key={label as string} style={[styles.stat, { flexBasis: isPhone ? "45%" : 0 }]}>
              <Text style={styles.statValue}>{value ?? "…"}</Text>
              <Text style={[styles.statLabel, { color: HERO_SOFT }]}>{label as string}</Text>
            </View>
          ))}
        </View>
      </View>

      {/* What it does */}
      <Section title="What AMR does" style={{ marginTop: 28 }}>
        <Grid columns={3} phoneColumns={1}>
          <Feature icon="pulse-outline" title="Surveillance" route="/resistance" link="Open antibiogram"
            text="Each culture entered by the lab updates the hospital antibiogram, counting one isolate per patient (WHO GLASS) and flagging percentages based on fewer than 30 isolates." />
          <Feature icon="bar-chart-outline" title="Stewardship" route="/consumption" link="Open consumption"
            text="Antibiotic use in WHO defined daily doses per 100 patient-days, with the Access / Watch / Reserve balance against the 60% Access target." />
          <Feature icon="book-outline" title="Treatment" route="/guidelines" link="Open guidelines"
            text="Uganda Clinical Guidelines 2023 regimens with section and page, and decision support that removes drugs the culture, allergy or pregnancy rule out." />
        </Grid>
      </Section>

      <Section title="Resistance indicators" action={<HospitalPickerCompact value={hospital} onChange={setHospital} />}>
        <IndicatorTiles hospital={hospital} />
        <Text style={[styles.note, { color: colors.subtext }]}>
          From first isolates recorded in AMR. Every percentage shows how many isolates it is based on; small numbers should be interpreted with caution.
        </Text>
      </Section>

      <Section title="Alerts">
        <AlertList hospital={hospital} />
      </Section>

      <Section title="How it works">
        <Grid columns={3} phoneColumns={1}>
          {[
            ["1", "The laboratory enters a culture", "Linked to a registered patient, with the organism and S, I or R for each antibiotic tested."],
            ["2", "The antibiogram updates", "Repeat cultures from the same patient are excluded, and resistance alerts are raised for MRSA, ESBL and CRE."],
            ["3", "Prescribers choose with local data", "Decision support and the empiric checker use your hospital's results, not a textbook average."],
          ].map(([n, title, text]) => (
            <Card key={n}>
              <View style={[styles.stepNum, { backgroundColor: colors.primarySoft }]}><Text style={{ color: colors.primary, fontWeight: "800" }}>{n}</Text></View>
              <Text style={[styles.ctaTitle, { color: colors.text, marginTop: 10 }]}>{title}</Text>
              <Text style={[styles.ctaText, { color: colors.subtext }]}>{text}</Text>
            </Card>
          ))}
        </Grid>
      </Section>

      <Section title="Priority pathogens (WHO list 2024)">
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

      {/* Footer */}
      <View style={[styles.footer, { borderTopColor: colors.border }]}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 16 }}>
          <Text style={[styles.footLink, { color: colors.primary }]} onPress={() => router.push("/about")}>About AMR</Text>
          <Text style={[styles.footLink, { color: colors.primary }]} onPress={() => router.push("/publications")}>Publications</Text>
          {Platform.OS === "web" ? <Text style={[styles.footLink, { color: colors.primary }]} onPress={() => downloadApk().catch(() => undefined)}>Android app</Text> : null}
        </View>
        <Text style={[styles.note, { color: colors.subtext, marginTop: 10 }]}>
          Sources: Uganda Clinical Guidelines 2023, WHO AWaRe 2023, WHO GLASS, WHO ATC/DDD index, CLSI M39. AMR supports clinical judgement; it does not replace it.
        </Text>
      </View>
    </Screen>
  );
}

function Feature({ icon, title, text, route, link }: { icon: any; title: string; text: string; route: string; link: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Card onPress={() => router.push(route as any)} accessibilityLabel={title} style={{ minHeight: 170 }}>
      <View style={[styles.scIcon, { backgroundColor: colors.primarySoft }]}>
        <Ionicons name={icon} size={18} color={colors.primary} />
      </View>
      <Text style={[styles.ctaTitle, { color: colors.text, marginTop: 10, fontSize: 16 }]}>{title}</Text>
      <Text style={[styles.ctaText, { color: colors.subtext }]}>{text}</Text>
      <Text style={{ color: colors.primary, fontWeight: "700", fontSize: 13, marginTop: 10 }}>{link} →</Text>
    </Card>
  );
}

function HospitalPickerCompact(props: { value: string; onChange: (h: string) => void }) {
  return <View style={{ width: 260 }}><HospitalPicker {...props} label={false} /></View>;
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
  searchInput: { flex: 1, minWidth: 0, fontSize: 15, height: "100%" },
  cta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 16 },
  ctaTitle: { fontSize: 15, fontWeight: "700" },
  ctaText: { fontSize: 13, lineHeight: 19, marginTop: 4 },
  note: { fontSize: 12, marginTop: 4, lineHeight: 17 },
  pathogen: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14 },
  pathTitle: { fontSize: 14, fontWeight: "600" },
  pathText: { fontSize: 12, marginTop: 2, lineHeight: 17 },
  scIcon: { width: 34, height: 34, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  hero: { borderRadius: 20, marginTop: 8, overflow: "hidden" },
  heroEyebrow: { fontSize: 13, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" },
  heroTitle: { color: "#FFFFFF", fontWeight: "800", marginTop: 8, maxWidth: 760 },
  heroText: { color: "#E0F2FE", fontSize: 16, lineHeight: 24, marginTop: 12, maxWidth: 720 },
  statsRow: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
  stat: { flexGrow: 1, backgroundColor: "rgba(255,255,255,0.08)", borderRadius: 14, padding: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.15)" },
  statValue: { color: "#FFFFFF", fontSize: 26, fontWeight: "800" },
  statLabel: { fontSize: 12, marginTop: 2 },
  stepNum: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  footer: { borderTopWidth: 1, marginTop: 32, paddingTop: 16, paddingBottom: 8 },
  footLink: { fontSize: 14, fontWeight: "600" },
});
