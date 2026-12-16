import React from "react";
import { Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api } from "../../services/api";
import { useTheme } from "../../context/ThemeContext";
import { useAuth } from "../../context/AuthContext";
import { Screen } from "../../components/screen";
import { Button, Card, EmptyState, Grid, PageHeader, Section, StatTile } from "../../components/ui";
import { AlertList, IndicatorTiles } from "../surveillance/widgets";
import { Row } from "./ClinicianHome";
import { ROLE_LABEL } from "../../constants/navigation";
import { formatUgandaDate } from "../../constants/uganda";

export function AdminHome() {
  const { colors } = useTheme();
  const { user } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const stats = useQuery({ queryKey: ["admin-dashboard"], queryFn: api.getAdminDashboard });
  const pending = useQuery({ queryKey: ["admin-staff", "pending", ""], queryFn: () => api.getAdminStaff("pending") });

  const decide = async (id: number, approve: boolean) => {
    if (approve) await api.approveStaff(id);
    else await api.rejectStaff(id);
    qc.invalidateQueries({ queryKey: ["admin-staff"] });
    qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
  };

  const s = stats.data ?? {};
  const pendingList: any[] = pending.data?.doctors ?? [];

  return (
    <Screen refreshing={stats.isFetching} onRefresh={() => { stats.refetch(); pending.refetch(); }}>
      <PageHeader
        eyebrow="Administration"
        title="Network overview"
        subtitle={`Signed in as ${user?.full_name ?? "administrator"}`}
        actions={<Button label="Manage staff" icon="id-card-outline" onPress={() => router.push("/staff")} />}
      />

      <Grid columns={4} phoneColumns={2}>
        <StatTile label="Awaiting verification" value={s.pending_verification ?? "…"} icon="hourglass-outline"
          tone={s.pending_verification ? "warning" : "success"} onPress={() => router.push("/staff")} />
        <StatTile label="Active staff" value={s.active_doctors ?? "…"} icon="people-outline"
          hint={s.suspended_doctors ? `${s.suspended_doctors} suspended` : undefined} onPress={() => router.push("/staff")} />
        <StatTile label="Admitted patients" value={s.admitted_patients ?? "…"} icon="bed-outline"
          hint={s.total_patients !== undefined ? `${s.total_patients} records in total` : undefined} onPress={() => router.push("/patients")} />
        <StatTile label="Facilities reporting" value={s.total_hospitals ?? "…"} icon="business-outline" tone="info"
          hint={s.total_lab_results !== undefined ? `${s.total_lab_results} lab results` : undefined} onPress={() => router.push("/resistance")} />
      </Grid>

      <Section title={`Verification requests${pendingList.length ? ` (${pendingList.length})` : ""}`} style={{ marginTop: 12 }}>
        <Card padded={false}>
          {pendingList.length ? (
            pendingList.map((d) => (
              <Row
                key={d.id}
                avatar={d.full_name}
                title={`${d.full_name} · ${ROLE_LABEL[d.role] ?? d.role}`}
                meta={`${d.hospital || "No facility"}${d.license_number ? ` · Licence ${d.license_number}` : " · No licence number"} · ${d.email} · ${formatUgandaDate(d.created_at)}`}
                actions={
                  <View style={{ flexDirection: "row", gap: 6 }}>
                    <Button size="sm" label="Approve" icon="checkmark" onPress={() => decide(d.id, true)} />
                    <Button size="sm" label="Reject" variant="secondary" onPress={() => decide(d.id, false)} />
                  </View>
                }
              />
            ))
          ) : (
            <EmptyState icon="checkmark-done-outline" title="No pending requests"
              message="New doctors, nurses, pharmacists and laboratory staff appear here after they register." />
          )}
        </Card>
        <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 8 }}>
          Check the practising licence with the UMDPC, UNMC or Allied Health Professionals Council before approving.
        </Text>
      </Section>

      <Section title="Resistance alerts · all facilities">
        <AlertList />
      </Section>
      <Section title="Resistance indicators · all facilities">
        <IndicatorTiles />
      </Section>
    </Screen>
  );
}

