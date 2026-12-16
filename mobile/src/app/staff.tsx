import React, { useState } from "react";
import { Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import { Select } from "../components/select";
import { TabBar } from "../components/tabs";
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Field, Input, LoadingState, PageHeader } from "../components/ui";
import { Row } from "../features/home/ClinicianHome";
import { ROLE_LABEL } from "../constants/navigation";
import { formatUgandaDate } from "../constants/uganda";
import { confirmAction } from "../utils/confirm";
import { useDebounced } from "../utils/useDebounced";

type Filter = "pending" | "active" | "suspended" | "all";
const ROLES = ["doctor", "nurse", "pharmacist", "lab_attendant", "student", "admin"].map((r) => ({
  value: r, label: ROLE_LABEL[r] ?? r,
  description: r === "admin" ? "Full control of the whole network" : r === "student" ? "Reference only, no patient data" : undefined,
}));
const SUSPEND_REASONS = ["Licence could not be verified", "Left the facility", "Misuse of patient data", "Requested by the facility"].map((r) => ({ value: r, label: r }));

export default function StaffScreen() {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const { isAdmin, user: me } = useAuth();
  const [filter, setFilter] = useState<Filter>("pending");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const term = useDebounced(search, 300);

  const q = useQuery({
    enabled: isAdmin,
    queryKey: ["admin-staff", filter, term],
    queryFn: () => api.getAdminStaff(filter === "all" ? undefined : filter, term || undefined),
  });
  const stats = useQuery({ queryKey: ["admin-dashboard"], queryFn: api.getAdminDashboard, enabled: isAdmin });
  const facilities = useQuery({ queryKey: ["facilities"], queryFn: api.getFacilities, enabled: isAdmin });

  const act = async (fn: () => Promise<any>, done: string) => {
    setNotice(null);
    try {
      await fn();
      setNotice({ tone: "success", text: done });
      qc.invalidateQueries({ queryKey: ["admin-staff"] });
      qc.invalidateQueries({ queryKey: ["admin-dashboard"] });
      qc.invalidateQueries({ queryKey: ["facilities"] });
    } catch (e: any) {
      setNotice({ tone: "danger", text: e?.message ?? "The action failed. Please try again." });
    }
  };

  const staff: any[] = q.data?.doctors ?? [];
  const s = stats.data ?? {};

  return (
    <Screen>
      <PageHeader
        title="Staff & approvals"
        subtitle="Verify new clinical accounts, set each person's role and facility, and suspend access when needed. Every change is recorded in the activity log."
      />
      <TabBar<Filter>
        value={filter}
        onChange={(f) => { setFilter(f); setOpen(null); }}
        tabs={[
          { key: "pending", label: "Awaiting verification", icon: "hourglass-outline", count: s.pending_verification },
          { key: "active", label: "Active", icon: "checkmark-circle-outline", count: s.active_doctors },
          { key: "suspended", label: "Suspended", icon: "ban-outline", count: s.suspended_doctors },
          { key: "all", label: "Everyone", icon: "people-outline" },
        ]}
      />
      <View style={{ marginBottom: 16 }}>
        <Input value={search} onChangeText={setSearch} placeholder="Search by name, username or facility" accessibilityLabel="Search staff" />
      </View>
      {notice ? <View style={{ marginBottom: 12 }}><Callout tone={notice.tone}>{notice.text}</Callout></View> : null}

      <Card padded={false}>
        {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState onRetry={() => q.refetch()} /> : staff.length === 0 ? (
          <EmptyState icon="people-outline" title={filter === "pending" ? "No one is waiting for verification" : "No staff found"} />
        ) : (
          staff.map((d) => {
            const status = d.approval_status ?? "approved";
            const isMe = d.id === me?.id;
            return (
              <View key={d.id}>
                <Row
                  avatar={d.full_name}
                  title={d.full_name}
                  meta={`${ROLE_LABEL[d.role] ?? d.role} · ${d.hospital || "No facility"}${d.license_number ? ` · Licence ${d.license_number}` : " · No licence number"} · joined ${formatUgandaDate(d.created_at)}`}
                  actions={
                    <>
                      {status === "pending" ? <Badge label="Pending" tone="warning" /> : null}
                      {status === "rejected" ? <Badge label="Rejected" tone="danger" /> : null}
                      {!d.is_active ? <Badge label="Suspended" tone="danger" /> : null}
                      {status !== "approved" ? (
                        <Button size="sm" label="Approve" icon="checkmark" onPress={() => act(() => api.approveStaff(d.id), `${d.full_name} approved.`)} />
                      ) : null}
                      {status === "pending" ? (
                        <Button size="sm" variant="secondary" label="Reject" onPress={() => act(() => api.rejectStaff(d.id), `${d.full_name} rejected.`)} />
                      ) : null}
                      {d.is_owner ? <Badge label="General administrator" tone="primary" icon="shield-checkmark" /> : null}
                      {isMe ? <Badge label="You" /> : !d.is_owner ? (
                        <Button size="sm" variant="ghost" icon={open === d.id ? "chevron-up" : "settings-outline"} label="Manage" onPress={() => setOpen(open === d.id ? null : d.id)} />
                      ) : null}
                    </>
                  }
                />
                {open === d.id ? (
                  <ManagePanel person={d} facilities={(facilities.data ?? []).map((f: any) => f.name)} onAct={act} onClose={() => setOpen(null)} />
                ) : null}
              </View>
            );
          })
        )}
      </Card>
      <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 10 }}>
        Approving gives access to identifiable patient data at the person&apos;s facility. Check the practising licence with the UMDPC, UNMC or Allied Health Professionals Council first.
      </Text>
    </Screen>
  );
}

function ManagePanel({ person, facilities, onAct, onClose }: {
  person: any; facilities: string[]; onAct: (fn: () => Promise<any>, done: string) => Promise<void>; onClose: () => void;
}) {
  const { colors } = useTheme();
  const [role, setRole] = useState<string>(person.role);
  const [facility, setFacility] = useState<string>(person.hospital || "");
  const [newFacility, setNewFacility] = useState("");
  const [reason, setReason] = useState("");
  const options = Array.from(new Set([...(person.hospital ? [person.hospital] : []), ...facilities]))
    .map((f) => ({ value: f, label: f }))
    .concat([{ value: "__new", label: "Another facility…" }]);
  const finalFacility = facility === "__new" ? newFacility.trim() : facility;
  const changed = role !== person.role || finalFacility !== (person.hospital || "");

  const save = async () => {
    if (role === "admin" && !(await confirmAction("Make administrator", `${person.full_name} will be able to approve staff, change roles and see every facility's patients.`, "Make admin"))) return;
    await onAct(() => api.updateUser(person.id, { role, hospital: finalFacility }), `${person.full_name} updated.`);
    onClose();
  };
  const remove = async () => {
    if (!(await confirmAction("Delete account", `Permanently delete ${person.full_name}? Patient records they entered are kept. Suspending is usually better.`, "Delete"))) return;
    await onAct(() => api.deleteAdminDoctor(person.id), `${person.full_name} deleted.`);
  };

  return (
    <View style={{ padding: 16, backgroundColor: colors.surfaceAlt, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 4 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12 }}>
        <View style={{ flexGrow: 1, flexBasis: 220 }}>
          <Field label="Role"><Select value={role} options={ROLES} onChange={setRole} title="Role" /></Field>
        </View>
        <View style={{ flexGrow: 1, flexBasis: 260 }}>
          <Field label="Facility" hint="Decides which patients this person can see">
            <Select value={facility} options={options} onChange={setFacility} searchable title="Facility" placeholder="Choose a facility" />
          </Field>
          {facility === "__new" ? <Input value={newFacility} onChangeText={setNewFacility} placeholder="Full facility name" /> : null}
        </View>
      </View>
      <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
        <Button size="sm" label="Save changes" icon="checkmark" onPress={save} disabled={!changed || (facility === "__new" && newFacility.trim().length < 3)} />
        {person.is_active ? (
          <>
            <View style={{ minWidth: 220 }}>
              <Select value={reason} options={SUSPEND_REASONS} onChange={setReason} placeholder="Reason for suspending…" title="Reason" />
            </View>
            <Button size="sm" variant="secondary" label="Suspend" icon="ban-outline" disabled={!reason}
              onPress={() => onAct(() => api.suspendDoctor(person.id, reason), `${person.full_name} suspended.`)} />
          </>
        ) : (
          <Button size="sm" variant="secondary" label="Reactivate" icon="refresh" onPress={() => onAct(() => api.activateDoctor(person.id), `${person.full_name} reactivated.`)} />
        )}
        <Button size="sm" variant="ghost" label="Delete account" onPress={remove} />
      </View>
    </View>
  );
}
