import React from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { Badge, Button, Card, EmptyState, Grid, PageHeader, Section, StatTile } from "../../components/ui";
import { AlertList, IndicatorTiles } from "../surveillance/widgets";
import { formatUgandaDate } from "../../constants/uganda";
import { kampalaDate } from "../../utils/dates";
import { navRole } from "../../constants/navigation";

function greeting() {
  const h = Number(
    new Intl.DateTimeFormat("en-GB", { hour: "numeric", hour12: false, timeZone: "Africa/Kampala" }).format(new Date())
  );
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

function todayLabel() {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long", day: "numeric", month: "long", timeZone: "Africa/Kampala",
  }).format(new Date());
}

/** Home for verified doctors, nurses, pharmacists and laboratory staff. */
export function ClinicianHome() {
  const { user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const isLab = navRole(user) === "lab";
  const hospital = user?.hospital || undefined;

  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients });
  const reviews = useQuery({ queryKey: ["reviews-due"], queryFn: api.getReviewsDue });
  const labs = useQuery({ queryKey: ["recent-labs"], queryFn: () => api.getRecentLabResults(6) });
  // Last 7 days, from the same builder as the stewardship report.
  const week = useQuery({ queryKey: ["home-week"], queryFn: () => api.getReportSummary({ from: kampalaDate(-6), to: kampalaDate() }) });

  const admitted = (patients.data ?? []).filter((p: any) => (p.status ?? "admitted") === "admitted");
  const overdue = (reviews.data ?? []).filter((r) => r.review_state === "overdue").length;

  return (
    <Screen
      refreshing={patients.isFetching}
      onRefresh={() => { patients.refetch(); reviews.refetch(); labs.refetch(); week.refetch(); }}
    >
      <PageHeader
        eyebrow={todayLabel()}
        title={`${greeting()}, ${user?.full_name?.split(" ").slice(0, 2).join(" ") ?? ""}`}
        subtitle={user?.hospital || "No hospital set on your profile"}
        actions={
          <>
            {!isLab ? <Button label="Register patient" icon="person-add-outline" onPress={() => router.push("/add-patient")} /> : null}
            {!isLab ? <Button label="Decision support" icon="medkit-outline" variant="secondary" onPress={() => router.push("/cds")} /> : null}
            <Button
              label="Enter lab result"
              icon="flask-outline"
              variant={isLab ? "primary" : "secondary"}
              onPress={() => router.push("/add-lab-result")}
            />
          </>
        }
      />

      <Grid columns={4} phoneColumns={2}>
        <StatTile label="Admitted patients" value={patients.isLoading ? "…" : admitted.length} icon="bed-outline"
          onPress={() => router.push("/patients")} />
        <StatTile label="Reviews due" value={reviews.isLoading ? "…" : reviews.data?.length ?? 0}
          icon="timer-outline" tone={overdue ? "danger" : (reviews.data?.length ? "warning" : "success")}
          hint={overdue ? `${overdue} overdue (>72 h)` : "48–72 h antibiotic time-out"} />
        <StatTile label="Lab results, last 7 days" value={week.isLoading ? "…" : week.data?.workload.lab_results ?? 0} icon="flask-outline"
          tone="info" hint={week.data ? `${week.data.alerts.length} high-resistance pairs` : undefined} onPress={() => router.push("/resistance")} />
        <StatTile label="Access share, last 7 days" value={week.isLoading ? "…" : week.data?.consumption.total_ddd ? `${week.data.consumption.access_pct}%` : "—"}
          icon="leaf-outline" tone={!week.data?.consumption.total_ddd ? "neutral" : week.data.consumption.access_pct >= 60 ? "success" : "warning"}
          hint="WHO target ≥ 60%" onPress={() => router.push("/consumption")} />
      </Grid>

      <Section title="Resistance alerts · your hospital" style={{ marginTop: 12 }}>
        <AlertList hospital={hospital} />
      </Section>

      <View style={styles.cols}>
        <View style={styles.col}>
          <Section
            title="Antibiotic time-outs"
            action={<Text style={[styles.link, { color: colors.primary }]} onPress={() => router.push("/patients")}>All patients</Text>}
          >
            <Card padded={false}>
              {reviews.data?.length ? (
                reviews.data.slice(0, 6).map((r) => (
                  <Row
                    key={r.course_id}
                    icon="timer-outline"
                    title={`${r.drug} · ${r.patient_name}`}
                    meta={`${r.ward || "Ward not set"} · started ${formatUgandaDate(r.start_date)}`}
                    right={<Badge label={r.review_state === "overdue" ? "Overdue" : "Due"} tone={r.review_state === "overdue" ? "danger" : "warning"} />}
                    onPress={() => router.push(`/patient/${r.patient_id}`)}
                  />
                ))
              ) : (
                <EmptyState icon="checkmark-done-outline" title="No reviews due"
                  message="Courses appear here 48 hours after they start so the team can continue, narrow, switch to oral or stop." />
              )}
            </Card>
          </Section>

          <Section title="Recently admitted">
            <Card padded={false}>
              {admitted.length ? (
                admitted.slice(0, 5).map((p: any) => (
                  <Row
                    key={p.id}
                    avatar={p.name}
                    title={p.name}
                    meta={`${p.age}y · ${p.sex} · ${p.diagnosis || "No diagnosis"}${p.ward ? ` · ${p.ward}` : ""}`}
                    onPress={() => router.push(`/patient/${p.id}`)}
                  />
                ))
              ) : (
                <EmptyState icon="people-outline" title="No admitted patients"
                  action={!isLab ? <Button size="sm" label="Register patient" icon="add" onPress={() => router.push("/add-patient")} /> : undefined} />
              )}
            </Card>
          </Section>
        </View>

        <View style={styles.col}>
          <Section
            title="Latest lab results"
            action={<Text style={[styles.link, { color: colors.primary }]} onPress={() => router.push("/add-lab-result")}>Add</Text>}
          >
            <Card padded={false}>
              {labs.data?.length ? (
                labs.data.map((l: any) => {
                  const r = Object.values(l.susceptibility || {}).filter((v) => v === "R").length;
                  return (
                    <Row
                      key={l.id}
                      icon="flask-outline"
                      title={`${l.organism_id ? organismLabel(l.organism_id) : "Isolate"} · ${l.specimen || "specimen"}`}
                      meta={`${l.patient_name || "Unlinked"} · ${formatUgandaDate(l.collection_date || l.created_at)}`}
                      right={r ? <Badge label={`${r} R`} tone="danger" /> : <Badge label="No R" tone="success" />}
                      onPress={l.patient_id ? () => router.push(`/patient/${l.patient_id}`) : undefined}
                    />
                  );
                })
              ) : (
                <EmptyState icon="flask-outline" title="No lab results yet"
                  message="Culture and susceptibility results build your hospital antibiogram." />
              )}
            </Card>
          </Section>

          <Section title="Resistance indicators">
            <IndicatorTiles hospital={hospital} />
          </Section>
        </View>
      </View>
    </Screen>
  );
}

const ORG: Record<string, string> = {
  ecoli: "E. coli", kpneumo: "K. pneumoniae", saureus: "S. aureus", pseudo: "P. aeruginosa",
  efaecium: "E. faecium", ecloacae: "E. cloacae", abaumannii: "A. baumannii", smaltophilia: "S. maltophilia",
  styphi: "S. Typhi", shigella: "Shigella", gonorrhoeae: "N. gonorrhoeae", pneumoniae: "S. pneumoniae",
};
export const organismLabel = (id: string) => ORG[id] ?? id;

export function Row({
  title, meta, right, onPress, icon, avatar, actions,
}: {
  title: string; meta?: string; right?: React.ReactNode; onPress?: () => void; icon?: any; avatar?: string;
  /** Buttons shown under the text (wraps nicely on phones) */
  actions?: React.ReactNode;
}) {
  const { colors } = useTheme();
  const content = (
    <>
      {avatar ? (
        <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
          <Text style={{ color: colors.primary, fontWeight: "800", fontSize: 13 }}>{avatar.slice(0, 1).toUpperCase()}</Text>
        </View>
      ) : icon ? (
        <View style={[styles.avatar, { backgroundColor: colors.surfaceAlt }]}>
          <Ionicons name={icon} size={16} color={colors.subtext} />
        </View>
      ) : null}
      <View style={{ flex: 1, minWidth: 0 }}>
        <Text style={[styles.rowTitle, { color: colors.text }]} numberOfLines={1}>{title}</Text>
        {meta ? <Text style={[styles.rowMeta, { color: colors.subtext }]} numberOfLines={actions ? 2 : 1}>{meta}</Text> : null}
        {actions ? <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8, alignItems: "center" }}>{actions}</View> : null}
      </View>
      {right}
      {onPress ? <Ionicons name="chevron-forward" size={16} color={colors.subtext} /> : null}
    </>
  );
  // A row with its own buttons must not sit inside a disabled pressable:
  // on the web that marks the buttons as disabled too.
  if (!onPress) return <View style={[styles.row, { borderBottomColor: colors.border }]}>{content}</View>;
  return (
    <Pressable
      onPress={onPress}
      style={({ pressed }) => [styles.row, { borderBottomColor: colors.border }, pressed && { backgroundColor: colors.surfaceAlt }]}
      accessibilityRole="button"
    >
      {content}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  cols: { flexDirection: "row", flexWrap: "wrap", gap: 24 },
  col: { flexGrow: 1, flexBasis: 300, flexShrink: 1, minWidth: 0 },
  link: { fontSize: 13, fontWeight: "600" },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  rowTitle: { fontSize: 14, fontWeight: "600" },
  rowMeta: { fontSize: 12, marginTop: 2 },
});
