import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { Screen } from "../components/screen";
import { Badge, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader } from "../components/ui";
import { formatUgandaDateTime } from "../constants/uganda";

const TONE: Record<string, any> = { create: "success", update: "info", delete: "danger", enter: "primary" };

export default function AuditScreen() {
  const { colors } = useTheme();
  const [q, setQ] = useState("");
  const logs = useQuery({ queryKey: ["audit"], queryFn: () => api.getAuditLogs(200) });
  const list = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (logs.data ?? []).filter((l: any) => !s || `${l.action} ${l.username} ${l.details}`.toLowerCase().includes(s));
  }, [logs.data, q]);

  return (
    <Screen refreshing={logs.isFetching} onRefresh={() => logs.refetch()}>
      <PageHeader title="Activity log" subtitle="Who created, changed or deleted records, and when. Kept for accountability." />
      <View style={{ marginBottom: 16 }}>
        <Input value={q} onChangeText={setQ} placeholder="Filter by action, user or patient" accessibilityLabel="Filter activity" />
      </View>
      <Card padded={false}>
        {logs.isLoading ? <LoadingState /> : logs.isError ? <ErrorState onRetry={() => logs.refetch()} /> : list.length === 0 ? (
          <EmptyState icon="list-outline" title="No activity yet" />
        ) : (
          list.map((l: any) => {
            const verb = Object.keys(TONE).find((k) => (l.action || "").toLowerCase().includes(k));
            return (
              <View key={l.id} style={{ flexDirection: "row", gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                <View style={{ width: 140 }}>
                  <Text style={{ color: colors.subtext, fontSize: 12 }}>{formatUgandaDateTime(l.timestamp)}</Text>
                  <Text style={{ color: colors.text, fontSize: 12, fontWeight: "700", marginTop: 2 }}>{l.username || "system"}</Text>
                </View>
                <View style={{ flex: 1, gap: 4 }}>
                  <Badge label={l.action} tone={verb ? TONE[verb] : "neutral"} />
                  {l.details ? <Text style={{ color: colors.text, fontSize: 13 }}>{l.details}</Text> : null}
                </View>
              </View>
            );
          })
        )}
      </Card>
    </Screen>
  );
}
