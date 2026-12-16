import React, { useState } from "react";
import { Text, View } from "react-native";
import { useInfiniteQuery, useQuery } from "@tanstack/react-query";
import { api } from "../services/api";
import { useAuth } from "../context/AuthContext";
import { useTheme } from "../context/ThemeContext";
import { Screen } from "../components/screen";
import { Select } from "../components/select";
import { Badge, Button, Card, EmptyState, ErrorState, LoadingState, PageHeader } from "../components/ui";
import { formatUgandaDateTime } from "../constants/uganda";
import { PERIOD_OPTIONS, PeriodKey, periodRange } from "../features/surveillance/period";

const PAGE = 50;
const tone = (action: string): any => {
  const a = (action || "").toUpperCase();
  if (/DELETE|REJECT|SUSPEND/.test(a)) return "danger";
  if (/APPROVE|CREATE|ADD|REACTIVAT/.test(a)) return "success";
  if (/UPDATE|RENAME|PROTOCOL|ROLE/.test(a)) return "info";
  return "neutral";
};
const pretty = (action: string) => (action || "").replace(/_/g, " ").toLowerCase().replace(/^\w/, (c) => c.toUpperCase());

export default function AuditScreen() {
  const { colors } = useTheme();
  const { isAdmin } = useAuth();
  const [action, setAction] = useState("");
  const [person, setPerson] = useState("");
  const [period, setPeriod] = useState<PeriodKey | "any">("any");
  const range = period === "any" ? null : periodRange(period);
  const facets = useQuery({ queryKey: ["audit-facets"], queryFn: api.getAuditFacets });
  const q = useInfiniteQuery({
    queryKey: ["audit", action, person, period],
    queryFn: ({ pageParam }) => api.getAuditLogs(PAGE, { action, username: person, beforeId: pageParam || undefined, from: range?.from, to: range?.to }),
    initialPageParam: 0,
    getNextPageParam: (last: any[]) => (last.length === PAGE ? last[last.length - 1].id : undefined),
  });
  const list = q.data?.pages.flat() ?? [];

  return (
    <Screen refreshing={q.isFetching} onRefresh={() => q.refetch()}>
      <PageHeader title="Activity log" subtitle={isAdmin ? "Every change to patients, results, staff, facilities and protocols, by whom and when." : "Your own actions, for accountability."} />
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
        <View style={{ flexGrow: 1, flexBasis: 200 }}>
          <Select value={action} onChange={setAction} title="Action" searchable
            options={[{ value: "", label: "All actions" }, ...(facets.data?.actions ?? []).map((a) => ({ value: a, label: pretty(a) }))]} />
        </View>
        {isAdmin ? (
          <View style={{ flexGrow: 1, flexBasis: 200 }}>
            <Select value={person} onChange={setPerson} title="Person" searchable
              options={[{ value: "", label: "Everyone" }, ...(facets.data?.users ?? []).map((u) => ({ value: u, label: u }))]} />
          </View>
        ) : null}
        <View style={{ flexGrow: 1, flexBasis: 180 }}>
          <Select value={period} onChange={(p) => setPeriod(p as any)} title="When"
            options={[{ value: "any", label: "Any time" }, ...PERIOD_OPTIONS.filter((o) => o.value !== "all")]} />
        </View>
      </View>
      <Card padded={false}>
        {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState onRetry={() => q.refetch()} /> : list.length === 0 ? (
          <EmptyState icon="list-outline" title="No activity matches" />
        ) : list.map((l: any) => (
          <View key={l.id} style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border }}>
            <View style={{ width: 150 }}>
              <Text style={{ color: colors.subtext, fontSize: 12 }}>{formatUgandaDateTime(l.timestamp)}</Text>
              <Text style={{ color: colors.text, fontSize: 12, fontWeight: "700", marginTop: 2 }}>{l.username || "system"}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 200, gap: 4, alignItems: "flex-start" }}>
              <Badge label={pretty(l.action)} tone={tone(l.action)} />
              {l.details ? <Text style={{ color: colors.text, fontSize: 13 }}>{l.details}</Text> : null}
            </View>
          </View>
        ))}
      </Card>
      {q.hasNextPage ? <View style={{ alignItems: "center", marginTop: 12 }}><Button variant="secondary" label="Load older" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} /></View> : null}
    </Screen>
  );
}
