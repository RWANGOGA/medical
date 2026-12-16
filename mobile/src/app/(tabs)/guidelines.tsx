import { useMemo, useState } from "react";
import { Text, View } from "react-native";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, Guideline } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { Select } from "../../components/select";
import { TabBar } from "../../components/tabs";
import { Badge, Button, Callout, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader } from "../../components/ui";

type Tab = "guidelines" | "mechanisms";

const SYNDROMES = [
  { value: "all", label: "All infections" },
  { value: "respiratory", label: "Respiratory" },
  { value: "urinary", label: "Urinary tract" },
  { value: "systemic", label: "Fever, sepsis and systemic" },
];

export default function GuidelinesScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>("guidelines");
  const [q, setQ] = useState("");
  const [syndrome, setSyndrome] = useState("all");
  const [open, setOpen] = useState<string | null>(null);

  const g = useQuery({ queryKey: ["guidelines-v2"], queryFn: api.getGuidelines });
  const m = useQuery({ queryKey: ["mechanisms"], queryFn: api.getMechanisms, enabled: tab === "mechanisms" });

  const list = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return (g.data ?? []).filter((x) => {
      if (syndrome !== "all" && x.syndrome !== syndrome) return false;
      const hay = [x.title, x.summary, ...x.tags, ...x.regimens.flatMap((r) => [...r.first_line, ...r.alternatives])].join(" ").toLowerCase();
      return terms.every((t) => hay.includes(t));
    });
  }, [g.data, q, syndrome]);

  const mechanisms = Object.entries((m.data ?? {}) as Record<string, any>);

  return (
    <Screen>
      <PageHeader
        title="Guidelines"
        subtitle="Antibiotic treatment from the Uganda Clinical Guidelines 2023, with the section and page to check in the source."
        actions={<Button label="Drug & organism reference" icon="search-outline" variant="secondary" onPress={() => router.push("/search")} />}
      />
      <TabBar<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "guidelines", label: "Treatment guidelines", icon: "book-outline", count: g.data?.length },
          { key: "mechanisms", label: "Resistance mechanisms", icon: "git-network-outline" },
        ]}
      />

      {tab === "guidelines" ? (
        <>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <View style={{ flexGrow: 2, flexBasis: 260 }}>
              <Input value={q} onChangeText={setQ} placeholder="Search condition or drug, e.g. typhoid, ceftriaxone" accessibilityLabel="Search guidelines" />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 200 }}>
              <Select value={syndrome} options={SYNDROMES} onChange={setSyndrome} title="Infection type" accessibilityLabel="Infection type" />
            </View>
          </View>
          {g.isLoading ? <LoadingState /> : g.isError ? <ErrorState onRetry={() => g.refetch()} /> : list.length === 0 ? (
            <Card><EmptyState icon="book-outline" title="No guideline matches" message="Try another word, or clear the filter." /></Card>
          ) : (
            <View style={{ gap: 12 }}>
              {list.map((x) => <GuidelineCard key={x.id} g={x} open={open === x.id} onToggle={() => setOpen(open === x.id ? null : x.id)} />)}
            </View>
          )}
          <View style={{ marginTop: 16 }}>
            <Callout tone="info" title="Use with your local antibiogram">
              These regimens are the national first choice. Where your hospital&apos;s resistance data show high resistance to a drug, use the Resistance screen and Decision support before prescribing.
            </Callout>
          </View>
        </>
      ) : m.isLoading ? <LoadingState /> : m.isError ? <ErrorState onRetry={() => m.refetch()} /> : (
        <View style={{ gap: 12 }}>
          {mechanisms.map(([key, mech]) => <MechanismCard key={key} m={mech} />)}
        </View>
      )}
    </Screen>
  );
}

function GuidelineCard({ g, open, onToggle }: { g: Guideline; open: boolean; onToggle: () => void }) {
  const { colors } = useTheme();
  return (
    <Card>
      <View style={{ flexDirection: "row", gap: 12, alignItems: "flex-start" }}>
        <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
          <Ionicons name="book-outline" size={18} color={colors.primary} />
        </View>
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 16, fontWeight: "700" }}>{g.title}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>{g.source} · section {g.section} · p. {g.pages}</Text>
          <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, marginTop: 8 }}>{g.summary}</Text>
        </View>
      </View>

      {open ? (
        <View style={{ marginTop: 14, gap: 12 }}>
          {g.regimens.map((r, i) => (
            <View key={i} style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 10, padding: 12 }}>
              <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 }}>{r.setting}</Text>
              <RegimenList label="First line" items={r.first_line} tone="success" />
              {r.alternatives.length ? <RegimenList label="Alternatives" items={r.alternatives} tone="neutral" /> : null}
            </View>
          ))}
          {g.notes.length ? (
            <View style={{ gap: 4 }}>
              {g.notes.map((n, i) => (
                <View key={i} style={{ flexDirection: "row", gap: 8 }}>
                  <Ionicons name="information-circle-outline" size={16} color={colors.subtext} />
                  <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, flex: 1 }}>{n}</Text>
                </View>
              ))}
            </View>
          ) : null}
          <AiExplanation id={g.id} />
        </View>
      ) : null}

      <View style={{ flexDirection: "row", marginTop: 12 }}>
        <Button size="sm" variant="ghost" icon={open ? "chevron-up" : "chevron-down"} label={open ? "Hide regimens" : "Show regimens"} onPress={onToggle} />
      </View>
    </Card>
  );
}

function RegimenList({ label, items, tone }: { label: string; items: string[]; tone: "success" | "neutral" }) {
  const { colors } = useTheme();
  return (
    <View style={{ marginTop: 10 }}>
      <Badge label={label} tone={tone} />
      {items.map((it, i) => (
        <View key={i} style={{ flexDirection: "row", gap: 8, marginTop: 6 }}>
          <Text style={{ color: colors.primary, fontWeight: "800" }}>•</Text>
          <Text style={{ color: colors.text, fontSize: 14, lineHeight: 20, flex: 1 }}>{it}</Text>
        </View>
      ))}
    </View>
  );
}

const AI_SECTIONS = [
  "clinical_context", "diagnostic_approach", "first_line_therapy", "alternatives", "monitoring", "escalation_criteria", "evidence_base",
] as const;

/** Optional AI explanation, generated from the guideline text on the server. */
function AiExplanation({ id }: { id: string }) {
  const { colors } = useTheme();
  const { isAuthenticated } = useAuth();
  const qc = useQueryClient();
  const cached = qc.getQueryData<any>(["guideline-ai", id]);
  const mut = useMutation({
    mutationFn: () => api.expandGuideline(id),
    onSuccess: (data) => qc.setQueryData(["guideline-ai", id], data),
  });
  const data = cached ?? mut.data;

  if (!isAuthenticated) return null;
  if (!data) {
    return (
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <Button size="sm" variant="secondary" icon="sparkles-outline" label="Explain with AI" loading={mut.isPending} onPress={() => mut.mutate()} />
        {mut.isError ? <Text style={{ color: colors.danger, fontSize: 12 }}>{(mut.error as any)?.message ?? "Not available right now."}</Text> : null}
      </View>
    );
  }
  return (
    <View style={{ borderTopWidth: 1, borderTopColor: colors.border, paddingTop: 12, gap: 10 }}>
      <Callout tone="warning" title="AI-generated">{data.notice}</Callout>
      {AI_SECTIONS.map((k) => data[k] ? (
        <View key={k}>
          <Text style={{ color: colors.text, fontWeight: "700", fontSize: 14 }}>{data[k].heading}</Text>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 4 }}>{data[k].body}</Text>
          {(data[k].bullets ?? []).map((b: string, i: number) => (
            <Text key={i} style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 2 }}>• {b}</Text>
          ))}
        </View>
      ) : null)}
    </View>
  );
}

function MechanismCard({ m }: { m: any }) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  return (
    <Card onPress={() => setOpen(!open)} accessibilityLabel={m.name}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Ionicons name="git-network-outline" size={18} color={colors.primary} />
        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", flex: 1 }}>{m.name}</Text>
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.subtext} />
      </View>
      <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 8 }}>{m.significance}</Text>
      {open ? (
        <View style={{ marginTop: 10, gap: 8 }}>
          <Text style={{ color: colors.subtext, fontSize: 13, lineHeight: 19 }}>{m.molecular}</Text>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: "700" }}>Affected:</Text>
            {m.affected.map((a: string) => <Badge key={a} label={a} tone="danger" />)}
          </View>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
            <Text style={{ color: colors.subtext, fontSize: 12, fontWeight: "700" }}>Usually still active:</Text>
            {m.stillEffective.map((a: string) => <Badge key={a} label={a} tone="success" />)}
          </View>
          <Text style={{ color: colors.text, fontSize: 13 }}><Text style={{ fontWeight: "700" }}>Detection: </Text>{m.detection}</Text>
          <Text style={{ color: colors.text, fontSize: 13 }}><Text style={{ fontWeight: "700" }}>Treatment: </Text>{m.alternatives}</Text>
        </View>
      ) : null}
    </Card>
  );
}
