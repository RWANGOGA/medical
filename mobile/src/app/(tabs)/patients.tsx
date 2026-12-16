import React, { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { api } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { Badge, Button, Card, Chips, EmptyState, ErrorState, Input, LoadingState, PageHeader } from "../../components/ui";
import { Row } from "../../features/home/ClinicianHome";
import { navRole } from "../../constants/navigation";

const FILTERS = ["admitted", "discharged", "all"] as const;
const LABEL: Record<string, string> = { admitted: "Admitted", discharged: "Discharged / transferred", all: "All" };

export default function PatientsScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { user } = useAuth();
  const isLab = navRole(user) === "lab";
  const [filter, setFilter] = useState<(typeof FILTERS)[number]>("admitted");
  const [query, setQuery] = useState("");
  const allowed = ["clinician", "lab", "admin"].includes(navRole(user));
  const patients = useQuery({ queryKey: ["patients"], queryFn: api.getPatients, enabled: allowed });
  const reviews = useQuery({ queryKey: ["reviews-due"], queryFn: api.getReviewsDue, enabled: allowed });

  const dueFor = useMemo(() => {
    const m = new Map<number, string>();
    for (const r of reviews.data ?? []) {
      if (m.get(r.patient_id) !== "overdue") m.set(r.patient_id, r.review_state);
    }
    return m;
  }, [reviews.data]);

  const list = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (patients.data ?? [])
      .filter((p: any) => {
        const s = p.status ?? "admitted";
        if (filter === "admitted" && s !== "admitted") return false;
        if (filter === "discharged" && s === "admitted") return false;
        if (!q) return true;
        return [p.name, p.national_id, p.hospital_number, p.diagnosis, p.ward].some((v) => (v ?? "").toLowerCase().includes(q));
      })
      .sort((a: any, b: any) => (b.created_at ?? "").localeCompare(a.created_at ?? ""));
  }, [patients.data, filter, query]);

  return (
    <Screen refreshing={patients.isFetching} onRefresh={() => { patients.refetch(); reviews.refetch(); }}>
      <PageHeader
        title="Patients"
        subtitle={user?.role === "admin" ? "All facilities" : `${user?.hospital ?? ""} · plus patients you registered elsewhere`}
        actions={!isLab ? <Button label="Register patient" icon="person-add-outline" onPress={() => router.push("/add-patient")} /> : undefined}
      />
      <View style={{ gap: 12, marginBottom: 16 }}>
        <Input value={query} onChangeText={setQuery} placeholder="Search by name, national ID, hospital number, diagnosis or ward" accessibilityLabel="Search patients" />
        <Chips options={FILTERS} value={filter} onChange={setFilter} getLabel={(f) => LABEL[f]} />
      </View>
      <Card padded={false}>
        {patients.isLoading ? (
          <LoadingState label="Loading patients…" />
        ) : patients.isError ? (
          <ErrorState onRetry={() => patients.refetch()} />
        ) : list.length === 0 ? (
          <EmptyState
            icon="people-outline"
            title={query ? "No matching patients" : filter === "admitted" ? "No admitted patients" : "No patients"}
            action={!isLab && !query ? <Button size="sm" label="Register patient" icon="add" onPress={() => router.push("/add-patient")} /> : undefined}
          />
        ) : (
          list.map((p: any) => {
            const due = dueFor.get(p.id);
            const status = p.status ?? "admitted";
            return (
              <Row
                key={p.id}
                avatar={p.name}
                title={p.name}
                meta={[`${p.age}y · ${p.sex}`, p.diagnosis, p.ward, user?.role === "admin" ? p.hospital : null].filter(Boolean).join(" · ")}
                right={
                  <View style={{ flexDirection: "row", gap: 6, flexWrap: "wrap", justifyContent: "flex-end" }}>
                    {due ? <Badge label={due === "overdue" ? "Review overdue" : "Review due"} tone={due === "overdue" ? "danger" : "warning"} icon="timer-outline" /> : null}
                    {(p.allergies ?? []).length ? <Badge label="Allergy" tone="danger" /> : null}
                    {status !== "admitted" ? <Badge label={status} /> : null}
                  </View>
                }
                onPress={() => router.push(`/patient/${p.id}`)}
              />
            );
          })
        )}
      </Card>
      {list.length ? (
        <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 8 }}>{list.length} patient{list.length === 1 ? "" : "s"}</Text>
      ) : null}
    </Screen>
  );
}
