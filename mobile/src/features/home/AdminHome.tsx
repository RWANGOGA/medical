import React, { useState } from "react";
import { Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { Screen } from "../../components/screen";
import { Badge, Button, Callout, Card, EmptyState, Grid, PageHeader, Section, StatTile } from "../../components/ui";
import { AlertList } from "../surveillance/widgets";
import { Row } from "./ClinicianHome";
import { ROLE_LABEL } from "../../constants/navigation";
import { formatUgandaDate, formatUgandaDateTime } from "../../constants/uganda";

/** The administrator's control centre: who has access, data health, and every tool. */
export function AdminHome() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["admin-dashboard"], queryFn: api.getAdminDashboard });
  const pending = useQuery({ queryKey: ["admin-staff", "pending", ""], queryFn: () => api.getAdminStaff("pending") });
  const facilities = useQuery({ queryKey: ["facilities"], queryFn: api.getFacilities });
  const activity = useQuery({ queryKey: ["audit", "home"], queryFn: () => api.getAuditLogs(6) });
  const [notice, setNotice] = useState<string | null>(null);

  const decide = async (d: any, approve: boolean) => {
    try {
      if (approve) await api.approveStaff(d.id); else await api.rejectStaff(d.id);
      setNotice(`${d.full_name} ${approve ? "approved" : "rejected"}.`);
    } catch (e: any) { setNotice(e?.message ?? "Action failed."); }
    qc.invalidateQueries({ queryKey: ["admin-staff"] });
    qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
    qc.invalidateQueries({ queryKey: ["audit"] });
  };

  const s = stats.data ?? {};
  const pendingList: any[] = pending.data?.doctors ?? [];
  const fac: any[] = facilities.data ?? [];
  const missingPd = fac.filter((f) => f.antibiotic_entries > 0 && f.patient_day_months === 0);

  const tools = [
    { icon: "id-card-outline", title: "Staff & approvals", text: "Verify accounts, set roles and facilities, suspend access.", route: "/staff", badge: s.pending_verification ? `${s.pending_verification} pending` : undefined },
    { icon: "business-outline", title: "Facilities", text: "See what each facility records; merge misspelt names.", route: "/facilities", badge: fac.length ? `${fac.length}` : undefined },
    { icon: "git-branch-outline", title: "Treatment protocols", text: "Order of antibiotics decision support offers per organism.", route: "/protocols" },
    { icon: "newspaper-outline", title: "Publications", text: "Curate guidance and research for clinicians.", route: "/publications" },
    { icon: "document-text-outline", title: "Stewardship report", text: "Network report for any period; CSV and print.", route: "/reports" },
    { icon: "list-outline", title: "Activity log", text: "Every change, by whom and when.", route: "/audit" },
  ];

  return (
    <Screen refreshing={stats.isFetching} onRefresh={() => { stats.refetch(); pending.refetch(); facilities.refetch(); activity.refetch(); }}>
      <PageHeader
        eyebrow="Administration"
        title="Control centre"
        subtitle={`Signed in as ${user?.full_name ?? "administrator"} · all facilities`}
        actions={<Button label="Manage staff" icon="id-card-outline" onPress={() => router.push("/staff")} />}
      />

      <Grid columns={4} phoneColumns={2}>
        <StatTile label="Awaiting verification" value={s.pending_verification ?? "…"} icon="hourglass-outline"
          tone={s.pending_verification ? "warning" : "success"} onPress={() => router.push("/staff")} />
        <StatTile label="Active staff" value={s.active_doctors ?? "…"} icon="people-outline"
          hint={s.suspended_doctors ? `${s.suspended_doctors} suspended` : undefined} onPress={() => router.push("/staff")} />
        <StatTile label="Admitted patients" value={s.admitted_patients ?? "…"} icon="bed-outline"
          hint={s.total_patients !== undefined ? `${s.total_patients} records in total` : undefined} onPress={() => router.push("/patients")} />
        <StatTile label="Facilities" value={s.total_hospitals ?? "…"} icon="business-outline" tone="info"
          hint={s.total_lab_results !== undefined ? `${s.total_lab_results} lab results` : undefined} onPress={() => router.push("/facilities")} />
      </Grid>

      {notice ? <View style={{ marginTop: 12 }}><Callout tone="info">{notice}</Callout></View> : null}
      {missingPd.length ? (
        <View style={{ marginTop: 12 }}>
          <Callout tone="warning" title={`${missingPd.length} facilit${missingPd.length === 1 ? "y has" : "ies have"} antibiotic use but no patient-days`}
            action={<Button size="sm" variant="secondary" label="View" onPress={() => router.push("/facilities")} />}>
            {`${missingPd.slice(0, 3).map((f) => f.name).join(", ")}${missingPd.length > 3 ? "…" : ""}: consumption rates cannot be calculated until patient-days are entered.`}
          </Callout>
        </View>
      ) : null}

      <Section title="Tools" style={{ marginTop: 20 }}>
        <Grid columns={3} phoneColumns={1}>
          {tools.map((t) => (
            <Card key={t.route} onPress={() => router.push(t.route as any)} accessibilityLabel={t.title}>
              <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
                <View style={{ width: 36, height: 36, borderRadius: 10, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
                  <Ionicons name={t.icon as any} size={18} color={colors.primary} />
                </View>
                <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", flex: 1 }}>{t.title}</Text>
                {t.badge ? <Badge label={t.badge} tone={t.badge.includes("pending") ? "warning" : "neutral"} /> : null}
              </View>
              <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 8, lineHeight: 19 }}>{t.text}</Text>
            </Card>
          ))}
        </Grid>
      </Section>

      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 24 }}>
        <View style={{ flexGrow: 1, flexBasis: 340, minWidth: 0 }}>
          <Section title={`Verification requests${pendingList.length ? ` (${pendingList.length})` : ""}`}>
            <Card padded={false}>
              {pendingList.length ? pendingList.slice(0, 5).map((d) => (
                <Row key={d.id} avatar={d.full_name} title={`${d.full_name} · ${ROLE_LABEL[d.role] ?? d.role}`}
                  meta={`${d.hospital || "No facility"} · ${d.license_number ? `Licence ${d.license_number}` : "No licence number"} · ${formatUgandaDate(d.created_at)}`}
                  actions={<>
                    <Button size="sm" label="Approve" icon="checkmark" onPress={() => decide(d, true)} />
                    <Button size="sm" label="Reject" variant="secondary" onPress={() => decide(d, false)} />
                  </>} />
              )) : (
                <EmptyState icon="checkmark-done-outline" title="No pending requests"
                  message="New doctors, nurses, pharmacists and laboratory staff appear here after they register." />
              )}
            </Card>
            {pendingList.length > 5 ? <Button size="sm" variant="ghost" label={`See all ${pendingList.length}`} onPress={() => router.push("/staff")} /> : null}
          </Section>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 340, minWidth: 0 }}>
          <Section title="Recent activity" action={<Button size="sm" variant="ghost" label="Activity log" onPress={() => router.push("/audit")} />}>
            <Card padded={false}>
              {(activity.data ?? []).length ? (activity.data ?? []).map((l: any) => (
                <Row key={l.id} icon="time-outline" title={`${(l.action || "").replace(/_/g, " ").toLowerCase()} · ${l.username || "system"}`}
                  meta={`${formatUgandaDateTime(l.timestamp)}${l.details ? ` · ${l.details}` : ""}`} />
              )) : <EmptyState icon="list-outline" title="No activity yet" />}
            </Card>
          </Section>
        </View>
      </View>

      <Section title="Resistance alerts · all facilities">
        <AlertList />
      </Section>
    </Screen>
  );
}
