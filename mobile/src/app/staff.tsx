import React, { useState } from "react";
import { Alert, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import { Badge, Button, Card, Chips, EmptyState, ErrorState, Input, LoadingState, PageHeader } from "../components/ui";
import { Row } from "../features/home/ClinicianHome";
import { ROLE_LABEL } from "../constants/navigation";
import { formatUgandaDate } from "../constants/uganda";

const FILTERS = ["pending", "active", "suspended", "all"] as const;
const FILTER_LABEL: Record<string, string> = { pending: "Awaiting verification", active: "Active", suspended: "Suspended", all: "Everyone" };

export default function StaffScreen() {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("pending");
  const [search, setSearch] = useState("");
  const { isAdmin } = useAuth();
  const q = useQuery({
    enabled: isAdmin,
    queryKey: ["admin-staff", filter, search],
    queryFn: () => api.getAdminStaff(filter === "all" ? undefined : filter, search || undefined),
  });

  const act = async (fn: () => Promise<any>) => {
    try {
      await fn();
      qc.invalidateQueries({ queryKey: ["admin-staff"] });
      qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
    } catch (e: any) {
      Alert.alert("Action failed", e?.message ?? "Please try again.");
    }
  };

  const confirmDelete = (d: any) =>
    Alert.alert("Delete account", `Permanently delete ${d.full_name}? Their patient records are kept.`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: () => act(() => api.deleteAdminDoctor(d.id)) },
    ]);

  const staff: any[] = q.data?.doctors ?? [];

  return (
    <Screen>
      <PageHeader
        title="Staff & approvals"
        subtitle="Verify new clinical accounts and manage access. Only verified staff can open patient records and the clinical discussion."
      />
      <View style={{ gap: 12, marginBottom: 16 }}>
        <Chips options={FILTERS} value={filter} onChange={setFilter} getLabel={(f) => FILTER_LABEL[f]} />
        <Input value={search} onChangeText={setSearch} placeholder="Search by name, username or facility" accessibilityLabel="Search staff" />
      </View>

      <Card padded={false}>
        {q.isLoading ? (
          <LoadingState />
        ) : q.isError ? (
          <ErrorState onRetry={() => q.refetch()} />
        ) : staff.length === 0 ? (
          <EmptyState icon="people-outline" title={filter === "pending" ? "No one is waiting for verification" : "No staff found"} />
        ) : (
          staff.map((d) => {
            const status = d.approval_status ?? "approved";
            return (
              <Row
                key={d.id}
                avatar={d.full_name}
                title={d.full_name}
                meta={`${ROLE_LABEL[d.role] ?? d.role} · ${d.hospital || "No facility"}${d.license_number ? ` · Licence ${d.license_number}` : ""} · joined ${formatUgandaDate(d.created_at)}`}
                actions={
                  <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap", justifyContent: "flex-end" }}>
                    {status === "pending" ? <Badge label="Pending" tone="warning" /> : null}
                    {status === "rejected" ? <Badge label="Rejected" tone="danger" /> : null}
                    {!d.is_active ? <Badge label="Suspended" tone="danger" /> : null}
                    {status !== "approved" ? (
                      <Button size="sm" label="Approve" icon="checkmark" onPress={() => act(() => api.approveStaff(d.id))} />
                    ) : null}
                    {status === "pending" ? (
                      <Button size="sm" variant="secondary" label="Reject" onPress={() => act(() => api.rejectStaff(d.id))} />
                    ) : null}
                    {status === "approved" ? (
                      d.is_active ? (
                        <Button size="sm" variant="secondary" label="Suspend" onPress={() => act(() => api.suspendDoctor(d.id, "Suspended by admin"))} />
                      ) : (
                        <Button size="sm" variant="secondary" label="Reactivate" onPress={() => act(() => api.activateDoctor(d.id))} />
                      )
                    ) : null}
                    <Button size="sm" variant="ghost" label="Delete" onPress={() => confirmDelete(d)} />
                  </View>
                }
              />
            );
          })
        )}
      </Card>
      <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 10 }}>
        Approving gives access to identifiable patient data at the person&apos;s facility. Check their practising licence first.
      </Text>
    </Screen>
  );
}
