import React, { useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../services/api";
import { useTheme } from "../context/ThemeContext";
import { Screen } from "../components/screen";
import { Select } from "../components/select";
import { AwareBadge, Badge, Button, Callout, Card, ErrorState, Field, Input, LoadingState, PageHeader } from "../components/ui";

type Tier = "first_line" | "second_line" | "reserve";
const TIERS: { key: Tier; label: string; tone: "success" | "warning" | "danger"; hint: string }[] = [
  { key: "first_line", label: "First choice", tone: "success", hint: "Offered first, in this order" },
  { key: "second_line", label: "Alternatives", tone: "warning", hint: "When first choices are excluded or resistant" },
  { key: "reserve", label: "Reserve", tone: "danger", hint: "Last resort, needs AMS approval" },
];

/** The stewardship team adapts decision support to the local antibiogram. */
export default function ProtocolsScreen() {
  const { colors } = useTheme();
  const qc = useQueryClient();
  const protocols = useQuery({ queryKey: ["admin-protocols"], queryFn: api.getProtocols });
  const drugs = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const [orgId, setOrgId] = useState("");
  const current = (protocols.data ?? []).find((p: any) => p.organism_id === orgId) ?? protocols.data?.[0];
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  return (
    <Screen>
      <PageHeader title="Treatment protocols" subtitle="The antibiotic order decision support uses for each organism. Adjust it when your antibiogram shows high resistance to a first choice." />
      {protocols.isLoading || drugs.isLoading ? <LoadingState /> : protocols.isError ? <ErrorState onRetry={() => protocols.refetch()} /> : current ? (
        <>
          <View style={{ maxWidth: 420, marginBottom: 16 }}>
            <Field label="Organism">
              <Select value={current.organism_id} onChange={(v) => { setOrgId(v); setNotice(null); }} searchable title="Organism"
                options={(protocols.data ?? []).map((p: any) => ({ value: p.organism_id, label: p.organism, description: `First choice: ${p.first_line.map((d: any) => d.name).join(", ")}` }))} />
            </Field>
          </View>
          {notice ? <View style={{ marginBottom: 12 }}><Callout tone={notice.tone}>{notice.text}</Callout></View> : null}
          {/* Keyed so the editor starts fresh for each organism and after each save. */}
          <ProtocolEditor key={`${current.organism_id}-${protocols.dataUpdatedAt}`} current={current} drugs={drugs.data ?? []}
            onSaved={(text, ok) => { setNotice({ tone: ok ? "success" : "danger", text }); if (ok) qc.invalidateQueries({ queryKey: ["admin-protocols"] }); }} />
        </>
      ) : null}
    </Screen>
  );
}

function ProtocolEditor({ current, drugs, onSaved }: { current: any; drugs: any[]; onSaved: (text: string, ok: boolean) => void }) {
  const { colors } = useTheme();
  const [draft, setDraft] = useState<Record<Tier, string[]>>(() => ({
    first_line: current.first_line.map((d: any) => d.id),
    second_line: current.second_line.map((d: any) => d.id),
    reserve: current.reserve.map((d: any) => d.id),
  }));
  const [duration, setDuration] = useState<string>(current.duration);
  const [busy, setBusy] = useState(false);

  const byId: Record<string, any> = Object.fromEntries(drugs.map((d: any) => [d.id, d]));
  const used = new Set([...draft.first_line, ...draft.second_line, ...draft.reserve]);
  const move = (tier: Tier, id: string, dir: -1 | 1) => setDraft((d) => {
    const list = [...d[tier]]; const i = list.indexOf(id); const j = i + dir;
    if (j < 0 || j >= list.length) return d;
    [list[i], list[j]] = [list[j], list[i]];
    return { ...d, [tier]: list };
  });
  const remove = (tier: Tier, id: string) => setDraft((d) => ({ ...d, [tier]: d[tier].filter((x) => x !== id) }));
  const add = (tier: Tier, id: string) => setDraft((d) => ({ ...d, [tier]: [...d[tier], id] }));

  const save = async () => {
    setBusy(true);
    try {
      await api.updateProtocol(current.organism_id, { ...draft, duration });
      onSaved(`Saved. Decision support for ${current.organism} now uses this order.`, true);
    } catch (e: any) {
      onSaved(e?.message ?? "Could not save.", false);
    } finally { setBusy(false); }
  };

  return (
        <>
          <View style={{ gap: 12 }}>
            {TIERS.map((t) => (
              <Card key={t.key}>
                <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
                  <Badge label={t.label} tone={t.tone} />
                  <Text style={{ color: colors.subtext, fontSize: 12 }}>{t.hint}</Text>
                </View>
                {draft[t.key].map((id, i) => (
                  <View key={id} style={{ flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 8, borderBottomWidth: 1, borderBottomColor: colors.border }}>
                    <Text style={{ color: colors.subtext, width: 18 }}>{i + 1}</Text>
                    <Text style={{ color: colors.text, fontSize: 14, fontWeight: "600", flex: 1 }}>{byId[id]?.generic_name ?? id}</Text>
                    <AwareBadge category={byId[id]?.aware_category} />
                    <IconBtn icon="arrow-up" label="Move up" onPress={() => move(t.key, id, -1)} disabled={i === 0} />
                    <IconBtn icon="arrow-down" label="Move down" onPress={() => move(t.key, id, 1)} disabled={i === draft[t.key].length - 1} />
                    <IconBtn icon="close" label="Remove" onPress={() => remove(t.key, id)} />
                  </View>
                ))}
                <View style={{ marginTop: 10, maxWidth: 360 }}>
                  <Select value="" placeholder="Add an antibiotic…" searchable title={`Add to ${t.label}`} onChange={(id) => add(t.key, id)}
                    options={drugs.filter((d: any) => !used.has(d.id)).map((d: any) => ({ value: d.id, label: d.generic_name, description: `${d.aware_category} · ${d.drug_class}` }))} />
                </View>
              </Card>
            ))}
            <Card>
              <Field label="Usual duration"><Input value={duration} onChangeText={setDuration} maxLength={300} /></Field>
              <Text style={{ color: colors.subtext, fontSize: 12 }}>Allergy, pregnancy, site, resistance markers and culture results still remove unsuitable drugs automatically.</Text>
            </Card>
          </View>
          <View style={{ flexDirection: "row", gap: 8, marginTop: 16 }}>
            <Button label="Save protocol" icon="checkmark" loading={busy} onPress={save} disabled={!draft.first_line.length} />
          </View>
        </>
  );
}

function IconBtn({ icon, label, onPress, disabled }: { icon: any; label: string; onPress: () => void; disabled?: boolean }) {
  const { colors } = useTheme();
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityLabel={label} hitSlop={6}
      style={{ width: 30, height: 30, borderRadius: 8, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border, opacity: disabled ? 0.35 : 1 }}>
      <Ionicons name={icon} size={14} color={colors.text} />
    </Pressable>
  );
}
