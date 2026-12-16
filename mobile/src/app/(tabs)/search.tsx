import React, { useMemo, useState } from "react";
import { Pressable, Text, View } from "react-native";
import { useQuery } from "@tanstack/react-query";
import { useLocalSearchParams, useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api } from "../../services/api";
import { navRole } from "../../constants/navigation";
import { brandsFor } from "../../constants/uganda";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { TabBar } from "../../components/tabs";
import { AwareBadge, Badge, Button, Card, EmptyState, ErrorState, Input, LoadingState, PageHeader, Section } from "../../components/ui";
import { useDebounced } from "../../utils/useDebounced";

type Tab = "all" | "organisms" | "antibiotics" | "patients";

/** Common short names, so "E. coli", "MRSA" or "typhoid" find the organism. */
const ORGANISM_ALIASES: Record<string, string[]> = {
  ecoli: ["e coli", "e. coli", "esbl", "3gc"],
  kpneumo: ["klebsiella", "k pneumoniae", "cre", "kpc"],
  saureus: ["mrsa", "staph", "s aureus"],
  pseudo: ["pseudomonas", "p aeruginosa"],
  abaumannii: ["acinetobacter", "a baumannii", "crab"],
  styphi: ["typhoid", "enteric fever", "salmonella"],
  pneumoniae: ["pneumococcus", "s pneumoniae"],
  gonorrhoeae: ["gonorrhoea", "gonorrhea", "gonococcus"],
  efaecium: ["vre", "enterococcus"],
};

const norm = (s: string) => s.toLowerCase().replace(/[.\-_/]/g, " ").replace(/\s+/g, " ").trim();
const abbreviate = (name: string) => {
  const [genus, species] = name.split(" ");
  return species ? `${genus[0]} ${species}` : name;
};
const matches = (hay: string, terms: string[]) => terms.every((t) => hay.includes(t));

export default function SearchScreen() {
  const { user } = useAuth();
  const params = useLocalSearchParams<{ q?: string }>();
  const canSeePatients = ["clinician", "lab", "admin"].includes(navRole(user));
  const [q, setQ] = useState(params.q ?? "");
  const [tab, setTab] = useState<Tab>("all");
  const query = norm(q);
  const terms = query ? query.split(" ") : [];
  const debounced = useDebounced(q.trim(), 300);

  const orgs = useQuery({ queryKey: ["organisms-public"], queryFn: api.getOrganismsPublic });
  const abx = useQuery({ queryKey: ["antibiotics-public"], queryFn: api.getAntibioticsPublic });
  const pats = useQuery({
    queryKey: ["patient-search", debounced],
    queryFn: () => api.searchPatients(debounced),
    enabled: canSeePatients && debounced.length >= 2,
  });

  const orgResults = useMemo(() => (orgs.data ?? []).filter((o: any) => {
    const hay = norm([o.name, abbreviate(o.name), o.gram, ...(o.diseases ?? []), ...(ORGANISM_ALIASES[o.id] ?? [])].join(" | "));
    return matches(hay, terms);
  }), [orgs.data, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const abxResults = useMemo(() => (abx.data ?? []).filter((a: any) => {
    const hay = norm([a.generic_name, a.drug_class, a.atc_code, a.aware_category, ...brandsFor(a.generic_name, a.brand_names)].join(" | "));
    return matches(hay, terms);
  }), [abx.data, query]); // eslint-disable-line react-hooks/exhaustive-deps

  const patients: any[] = debounced.length >= 2 ? pats.data?.patients ?? [] : [];

  const tabs = [
    { key: "all" as Tab, label: "All", icon: "apps-outline" as const },
    { key: "organisms" as Tab, label: "Organisms", icon: "bug-outline" as const, count: orgResults.length },
    { key: "antibiotics" as Tab, label: "Antibiotics", icon: "medkit-outline" as const, count: abxResults.length },
    ...(canSeePatients ? [{ key: "patients" as Tab, label: "Patients", icon: "people-outline" as const, count: debounced.length >= 2 ? patients.length : undefined }] : []),
  ];

  return (
    <Screen>
      <PageHeader
        title="Search"
        subtitle={canSeePatients
          ? "Organisms, antibiotics (including Uganda brand names) and patients at your hospital."
          : "Organisms and antibiotics, including brand names sold in Uganda."}
      />
      <View style={{ marginBottom: 12 }}>
        <Input value={q} onChangeText={setQ} autoFocus
          placeholder={canSeePatients ? "Name, hospital number, organism, drug or brand…" : "e.g. Klebsiella, MRSA, Rocephin, ceftriaxone"}
          accessibilityLabel="Search" />
      </View>
      <TabBar<Tab> tabs={tabs} value={tab} onChange={setTab} />

      {tab === "all" ? (
        !query ? <SearchHints onPick={setQ} canSeePatients={canSeePatients} /> : (
          <>
            {canSeePatients ? (
              <Section title="Patients" action={patients.length > 3 ? <Button size="sm" variant="ghost" label={`All ${patients.length}`} onPress={() => setTab("patients")} /> : undefined}>
                <PatientResults q={debounced} loading={pats.isFetching} error={pats.isError} patients={patients.slice(0, 3)} compact />
              </Section>
            ) : null}
            <Section title="Organisms" action={orgResults.length > 3 ? <Button size="sm" variant="ghost" label={`All ${orgResults.length}`} onPress={() => setTab("organisms")} /> : undefined}>
              {orgResults.length ? <View style={{ gap: 10 }}>{orgResults.slice(0, 3).map((o: any) => <OrganismCard key={o.id} o={o} canPrescribe={canSeePatients} />)}</View>
                : <Muted>No organism matches.</Muted>}
            </Section>
            <Section title="Antibiotics" action={abxResults.length > 3 ? <Button size="sm" variant="ghost" label={`All ${abxResults.length}`} onPress={() => setTab("antibiotics")} /> : undefined}>
              {abxResults.length ? <View style={{ gap: 10 }}>{abxResults.slice(0, 3).map((a: any) => <AntibioticCard key={a.id} a={a} />)}</View>
                : <Muted>No antibiotic matches.</Muted>}
            </Section>
          </>
        )
      ) : null}

      {tab === "organisms" ? (
        orgs.isLoading ? <LoadingState /> : orgs.isError ? <ErrorState onRetry={() => orgs.refetch()} /> : orgResults.length ? (
          <View style={{ gap: 10 }}>{orgResults.map((o: any) => <OrganismCard key={o.id} o={o} canPrescribe={canSeePatients} />)}</View>
        ) : <Card><EmptyState icon="bug-outline" title="No organisms match" message={`Nothing matches “${q}”.`} /></Card>
      ) : null}

      {tab === "antibiotics" ? (
        abx.isLoading ? <LoadingState /> : abx.isError ? <ErrorState onRetry={() => abx.refetch()} /> : abxResults.length ? (
          <View style={{ gap: 10 }}>{abxResults.map((a: any) => <AntibioticCard key={a.id} a={a} />)}</View>
        ) : <Card><EmptyState icon="medkit-outline" title="No antibiotics match" message={`Nothing matches “${q}”. Try the generic name or a brand.`} /></Card>
      ) : null}

      {tab === "patients" && canSeePatients ? (
        <PatientResults q={debounced} loading={pats.isFetching} error={pats.isError} patients={patients} />
      ) : null}
    </Screen>
  );
}

function SearchHints({ onPick, canSeePatients }: { onPick: (q: string) => void; canSeePatients: boolean }) {
  const { colors } = useTheme();
  const examples = ["E. coli", "MRSA", "Typhoid", "Ceftriaxone", "Augmentin", "Carbapenem"];
  return (
    <Card>
      <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>What are you looking for?</Text>
      <Text style={{ color: colors.subtext, fontSize: 13, marginTop: 4, lineHeight: 19 }}>
        Search by organism (or short names like MRSA), antibiotic, drug class, ATC code or a brand sold in Uganda.
        {canSeePatients ? " Patients can be found by name, national ID, hospital number or diagnosis." : ""}
      </Text>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12 }}>
        {examples.map((e) => (
          <Pressable key={e} onPress={() => onPick(e)} accessibilityRole="button"
            style={{ borderWidth: 1, borderColor: colors.border, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 }}>
            <Text style={{ color: colors.primary, fontSize: 13, fontWeight: "600" }}>{e}</Text>
          </Pressable>
        ))}
      </View>
    </Card>
  );
}

function PatientResults({ q, loading, error, patients, compact }: { q: string; loading: boolean; error: boolean; patients: any[]; compact?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  if (q.length < 2) return <Text style={{ color: colors.subtext, fontSize: 13 }}>Type at least two characters to search patients.</Text>;
  if (loading && !patients.length) return <LoadingState label="Searching patients…" />;
  if (error) return <Callout403 />;
  if (!patients.length) {
    return compact ? <Text style={{ color: colors.subtext, fontSize: 13 }}>No patients match.</Text>
      : <Card><EmptyState icon="people-outline" title="No patients match" message="Check the spelling, or search by hospital number." /></Card>;
  }
  return (
    <View style={{ gap: 10 }}>
      {patients.map((p) => (
        <Card key={p.id} onPress={() => router.push(`/patient/${p.id}`)} accessibilityLabel={`Open ${p.name}`}>
          <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <View style={{ width: 36, height: 36, borderRadius: 18, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
              <Ionicons name="person-outline" size={18} color={colors.primary} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>{p.name}</Text>
              <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>
                {[`${p.age} y`, p.sex, p.hospital_number && `No. ${p.hospital_number}`, p.ward, p.diagnosis].filter(Boolean).join(" · ")}
              </Text>
            </View>
            {p.status && p.status !== "admitted" ? <Badge label={p.status} /> : null}
            <Ionicons name="chevron-forward" size={16} color={colors.subtext} />
          </View>
        </Card>
      ))}
    </View>
  );
}

function Callout403() {
  const { colors } = useTheme();
  return <Text style={{ color: colors.danger, fontSize: 13 }}>Patient search is not available for your account.</Text>;
}

function OrganismCard({ o, canPrescribe }: { o: any; canPrescribe: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const local = o.local?.isolates;
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityLabel={o.name}
        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Ionicons name="bug-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700", fontStyle: "italic" }}>{o.name}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>{o.gram}</Text>
        </View>
        {local ? <Badge label={`${o.local.pct_r}% R locally · n=${local}`} tone={o.local.pct_r >= 50 ? "danger" : o.local.pct_r >= 20 ? "warning" : "success"} />
          : <Badge label="No local isolates" />}
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.subtext} />
      </Pressable>
      {open ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19 }}>{o.clinical_importance}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12, lineHeight: 18 }}>
            {local
              ? `${o.local.pct_r}% of ${o.local.tests} susceptibility results from ${local} first isolate(s) at your facilities were resistant.`
              : "No isolates recorded locally yet."} Published global estimate about {o.resistance_rate}% (reference only).
          </Text>
          {(o.diseases ?? []).length ? (
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{o.diseases.map((d: string) => <Badge key={d} label={d} />)}</View>
          ) : null}
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 4 }}>
            <Button size="sm" variant="secondary" icon="grid-outline" label="Antibiogram" onPress={() => router.push("/resistance")} />
            {canPrescribe ? <Button size="sm" variant="secondary" icon="medical-outline" label="Decision support" onPress={() => router.push(`/cds?prefill_organism=${o.id}`)} /> : null}
          </View>
        </View>
      ) : null}
    </Card>
  );
}

function AntibioticCard({ a }: { a: any }) {
  const { colors } = useTheme();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const brands = brandsFor(a.generic_name, a.brand_names);
  const rows: [string, string][] = [
    ["Spectrum", a.spectrum], ["Adult dosing", a.dosing_adult], ["Children", a.dosing_pediatric],
    ["Renal", a.renal_adjustment], ["Pregnancy", a.pregnancy_considerations], ["How it works", a.mechanism_of_action],
  ];
  return (
    <Card>
      <Pressable onPress={() => setOpen(!open)} accessibilityRole="button" accessibilityLabel={a.generic_name}
        style={{ flexDirection: "row", alignItems: "center", gap: 10 }}>
        <Ionicons name="medkit-outline" size={20} color={colors.primary} />
        <View style={{ flex: 1 }}>
          <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }}>{a.generic_name}</Text>
          <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }} numberOfLines={1}>
            {[a.drug_class, a.atc_code, brands.length ? `Brands: ${brands.slice(0, 3).join(", ")}` : ""].filter(Boolean).join(" · ")}
          </Text>
        </View>
        <AwareBadge category={a.aware_category} />
        <Ionicons name={open ? "chevron-up" : "chevron-down"} size={16} color={colors.subtext} />
      </Pressable>
      {open ? (
        <View style={{ marginTop: 12, gap: 8 }}>
          {rows.filter(([, v]) => v).map(([k, v]) => (
            <View key={k}>
              <Text style={{ color: colors.subtext, fontSize: 11, fontWeight: "700", textTransform: "uppercase", letterSpacing: 0.4 }}>{k}</Text>
              <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 2 }}>{v}</Text>
            </View>
          ))}
          {brands.length > 3 ? <Text style={{ color: colors.subtext, fontSize: 12 }}>All brands: {brands.join(", ")}</Text> : null}
          <View style={{ flexDirection: "row", marginTop: 4 }}>
            <Button size="sm" variant="secondary" icon="book-outline" label="Guidelines" onPress={() => router.push("/guidelines")} />
          </View>
        </View>
      ) : null}
    </Card>
  );
}

function Muted({ children }: { children: React.ReactNode }) {
  const { colors } = useTheme();
  return <Text style={{ color: colors.subtext, fontSize: 13 }}>{children}</Text>;
}
