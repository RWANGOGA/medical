import React, { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { StyleSheet, Text, View, ScrollView, useWindowDimensions, ActivityIndicator, TouchableOpacity } from "react-native";
import { useRouter } from "expo-router";
import Svg, { Path, Circle, Line, Text as SvgText } from "react-native-svg";
import { api } from "../../services/api";
import { Palette } from "../../constants/branding";
import { useTheme } from "../../context/ThemeContext";
import { CONTENT_MAX_WIDTH, CONTENT_MAX_WIDTH_WIDE, Screen } from "../../components/screen";
import { Button, Callout, Card, EmptyState, PageHeader, Section } from "../../components/ui";
import { Select } from "../../components/select";
import { TabBar } from "../../components/tabs";
import { FilterRow, HospitalPicker, IndicatorTiles } from "../../features/surveillance/widgets";
import { AntibiogramTable } from "../../features/surveillance/AntibiogramTable";
import { useResponsive } from "../../utils/responsive";

const H = 220;
const L = 34, R = 12, T = 12, B = 30;
const MIN_N = 30; // CLSI M39

function QualityCard({ quality, loading, colors, styles }: any) {
  if (loading) return <ActivityIndicator color={colors.primary} />;
  if (!quality) return null;
  const items = [
    { label: "First isolates", value: `${quality.first_isolates}/${quality.total_isolates}` },
    { label: "Repeat isolates", value: `${quality.duplicate_pct}%` },
    { label: "Patient identity", value: `${quality.identified_pct}%` },
    { label: "Infection origin", value: `${quality.origin_known_pct}%` },
    { label: "AST standard", value: `${quality.ast_standard_pct}%` },
    { label: "Invasive (blood/CSF)", value: `${quality.invasive_pct}%` },
  ];
  return (
    <View>
      <View style={styles.qualityGrid}>
        {items.map((item) => (
          <View key={item.label} style={styles.qualityItem}>
            <Text style={[styles.qualityValue, { color: colors.text }]}>{item.value}</Text>
            <Text style={[styles.qualityLabel, { color: colors.subtext }]}>{item.label}</Text>
          </View>
        ))}
      </View>
      <Text style={styles.footnote}>
        {quality.method}. Repeat cultures from the same episode are excluded from the
        antibiogram below.
      </Text>
    </View>
  );
}

function StratifiedCard({ data, colors, styles }: any) {
  const [dimension, setDimension] = useState("age_group");
  const [pair, setPair] = useState<string | null>(null);

  const dims = data?.dimensions || {};
  const dimKeys = Object.keys(dims);
  const cells = dimKeys.flatMap((key) =>
    dims[key].groups.flatMap((group: any) => group.cells || [])
  );
  const pairs = Array.from(
    new Set(cells.map((cell: any) => `${cell.organism} · ${cell.drug}`))
  ).sort() as string[];
  const activePair = pair && pairs.includes(pair) ? pair : pairs[0];
  const groups = dims[dimension]?.groups || [];

  if (!dimKeys.length) {
    return <EmptyState icon="pulse-outline" title="No isolates to stratify" message="Add lab results to see GLASS resistance breakdowns." />;
  }

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={{ marginBottom: 8 }}>
        {dimKeys.map((key) => (
          <TouchableOpacity
            key={key}
            style={[styles.chip, dimension === key && styles.chipActive, { marginRight: 6 }]}
            onPress={() => setDimension(key)}
          >
            <Text style={[styles.chipText, dimension === key && styles.chipTextActive]}>
              {dims[key].label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {activePair ? (
        <>
          <View style={{ maxWidth: 420, marginBottom: 12 }}>
            <Text style={{ fontSize: 12, fontWeight: "600", color: colors.subtext, marginBottom: 6 }}>Organism and antibiotic</Text>
            <Select value={activePair} onChange={setPair} searchable title="Organism and antibiotic"
              options={pairs.map((p) => ({ value: p, label: p }))} />
          </View>

          {groups.map((group: any) => {
            const [organism, drug] = activePair.split(" · ");
            const cell = (group.cells || []).find(
              (c: any) => c.organism === organism && c.drug === drug
            );
            return (
              <View key={group.key} style={styles.stratRow}>
                <Text style={[styles.stratLabel, { color: colors.text }]} numberOfLines={1}>
                  {group.label}
                </Text>
                <View style={[styles.stratTrack, { backgroundColor: colors.background }]}>
                  <View
                    style={[
                      styles.stratFill,
                      {
                        width: cell ? `${cell.pct_r}%` : "0%",
                        backgroundColor: colors.reserve,
                      },
                    ]}
                  />
                </View>
                <Text style={[styles.stratValue, { color: colors.text }]}>
                  {cell ? `${cell.pct_r}% R` : "—"}
                </Text>
                <Text style={[styles.stratNote, { color: colors.subtext }]}>
                  {cell ? `n=${cell.n}` : `n=0`}
                </Text>
                {cell?.small_sample && (
                  <Text style={[styles.stratNote, { color: colors.watch }]}>⚠</Text>
                )}
              </View>
            );
          })}
        </>
      ) : (
        <Text style={styles.footnote}>No S/I/R cells yet for these isolates.</Text>
      )}

      <Text style={styles.footnote}>
        {data.method}. ⚠ marks groups with fewer than {data.min_reliable_n} isolates — interpret
        with caution.{data.public_min_cell ? ` Public view: wards and groups with fewer than ${data.public_min_cell} isolates are hidden to protect patients; sign in for the full breakdown.` : ""}
      </Text>
    </View>
  );
}

/** Yearly indicator lines on a 0–100% scale; gaps where nothing was tested. */
function TrendChart({ trends, W, colors }: { trends: any[]; W: number; colors: Palette }) {
  const series = [
    { key: "esbl_ecoli", name: "3GC-R E. coli", color: colors.primary },
    { key: "mrsa", name: "MRSA", color: colors.watch },
    { key: "cre", name: "CRE", color: colors.reserve },
  ];
  const years = trends.map((t) => t.year);
  const pw = W - L - R;
  const ph = H - T - B;
  const x = (i: number) => L + (years.length <= 1 ? pw / 2 : (i * pw) / (years.length - 1));
  const y = (v: number) => T + ph - (v / 100) * ph;
  return (
    <View>
      <Svg width={W} height={H} accessibilityLabel="Resistance indicator trend by year">
        {[0, 25, 50, 75, 100].map((v) => (
          <React.Fragment key={v}>
            <Line x1={L} x2={W - R} y1={y(v)} y2={y(v)} stroke={colors.border} strokeWidth={1} />
            <SvgText x={L - 6} y={y(v) + 4} fontSize={10} fill={colors.subtext} textAnchor="end">{v}%</SvgText>
          </React.Fragment>
        ))}
        {years.map((yr, i) => (
          <SvgText key={yr} x={x(i)} y={H - 8} fontSize={10} fill={colors.subtext} textAnchor="middle">{yr}</SvgText>
        ))}
        {series.map((s) => {
          // Break the line wherever a year has no tested isolates.
          let d = "";
          let pen = false;
          trends.forEach((t, i) => {
            const v = t[s.key];
            if (v === null || v === undefined) { pen = false; return; }
            d += `${pen ? "L" : "M"}${x(i)},${y(v)} `;
            pen = true;
          });
          return (
            <React.Fragment key={s.key}>
              {d ? <Path d={d} stroke={s.color} strokeWidth={2.5} fill="none" /> : null}
              {trends.map((t, i) => (t[s.key] === null || t[s.key] === undefined ? null : (
                <Circle key={i} cx={x(i)} cy={y(t[s.key])} r={4} fill={s.color} />
              )))}
            </React.Fragment>
          );
        })}
      </Svg>
      <View style={stylesStatic.legendRow}>
        {series.map((s) => (
          <View key={s.key} style={stylesStatic.legendItem}>
            <View style={[stylesStatic.legendDot, { backgroundColor: s.color }]} />
            <Text style={{ fontSize: 12, color: colors.subtext }}>{s.name}</Text>
          </View>
        ))}
      </View>
      <Text style={{ fontSize: 12, color: colors.subtext, marginTop: 8 }}>
        {trends.map((t) => `${t.year}: n=${t.esbl_ecoli_n}/${t.mrsa_n}/${t.cre_n}`).join(" · ")} (E. coli / S. aureus / Enterobacterales tested)
      </Text>
    </View>
  );
}

/** Local share of resistant results per organism, with isolate counts. */
function OrganismBars({ rows, colors }: { rows: any[]; colors: Palette }) {
  return (
    <View style={{ gap: 10 }}>
      {rows.map((r) => {
        const pct = r.pct_r ?? 0;
        const color = pct >= 50 ? colors.reserve : pct >= 20 ? colors.watch : colors.access;
        return (
          <View key={r.id} accessibilityLabel={`${r.name}: ${pct}% of results resistant, ${r.isolates} isolates`}>
            <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
              <Text style={{ fontSize: 13, fontStyle: "italic", fontWeight: "600", color: colors.text }}>{r.name}</Text>
              <Text style={{ fontSize: 12, color: colors.subtext }}>
                <Text style={{ fontWeight: "800", color }}>{pct}% R</Text> · {r.isolates} isolate{r.isolates === 1 ? "" : "s"}
              </Text>
            </View>
            <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.surfaceAlt, marginTop: 4, overflow: "hidden" }}>
              <View style={{ width: `${pct}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
            </View>
          </View>
        );
      })}
    </View>
  );
}


function EmpiricChecker({ stats, colors, styles }: any) {
  const organisms: string[] = stats?.organisms ?? [];
  const [org, setOrg] = useState<string>("");
  // Default to E. coli when it has data, otherwise the first organism. The old
  // version hard-coded "E. coli" and crashed when there were no E. coli isolates.
  const active = organisms.includes(org) ? org : organisms.includes("E. coli") ? "E. coli" : organisms[0];
  if (!active) {
    return <EmptyState icon="flask-outline" title="No susceptibility results yet" message="Lab results entered in AMR build this checker." />;
  }
  const cells = stats.cells?.[active] ?? {};
  const drugs = (stats.drugs as string[])
    .map((d) => ({ drug: d, ...(cells[d] ?? { n: 0, pct_s: 0 }) }))
    .filter((c: any) => c.n > 0)
    .sort((a: any, b: any) => b.pct_s - a.pct_s || b.n - a.n);
  const reliable = drugs.filter((c: any) => c.pct_s >= 90 && c.n >= MIN_N);
  const promising = drugs.filter((c: any) => c.pct_s >= 90 && c.n < MIN_N);
  const color = (p: number) => (p >= 90 ? colors.access : p >= 70 ? colors.watch : colors.reserve);

  return (
    <View>
      <View style={{ maxWidth: 360, marginBottom: 14 }}>
        <Text style={{ fontSize: 12, fontWeight: "600", color: colors.subtext, marginBottom: 6 }}>Organism</Text>
        <Select value={active} onChange={setOrg} title="Organism" searchable={organisms.length > 8}
          options={organisms.map((o) => ({ value: o, label: o, description: `${Math.max(0, ...Object.values(stats.cells?.[o] ?? {}).map((c: any) => c.n))} isolates` }))} />
      </View>
      <View style={{ marginBottom: 14 }}>
        <Callout tone={reliable.length ? "success" : "warning"} title={reliable.length ? "Reliable empirical options" : "No reliable empirical option yet"}>
          {reliable.length
            ? `${reliable.map((g: any) => g.drug).join(", ")}: at least 90% susceptible in 30 or more ${active} isolates.`
            : promising.length
              ? `${promising.map((g: any) => g.drug).join(", ")} reached 90% but with fewer than 30 isolates, so the estimate is uncertain. Send cultures.`
              : `No agent reaches 90% susceptibility for ${active}. Send cultures before empirical escalation.`}
        </Callout>
      </View>
      {drugs.map((c: any) => (
        <View key={c.drug} style={styles.empRow}>
          <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
            <Text style={styles.empDrug}>{c.drug}</Text>
            <Text style={[styles.empPct, { color: color(c.pct_s) }]}>{c.pct_s}% S</Text>
          </View>
          <View style={styles.barTrack}>
            <View style={[styles.barFill, { width: `${c.pct_s}%`, backgroundColor: color(c.pct_s) }]} />
          </View>
          <Text style={styles.empN}>n={c.n} isolates{c.n < MIN_N ? " · fewer than 30, interpret with caution" : ""}</Text>
        </View>
      ))}
    </View>
  );
}

type Tab = "antibiogram" | "empiric" | "organisms" | "breakdown" | "quality";

export default function ResistanceScreen() {
  const router = useRouter();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { isDesktopOrLarger } = useResponsive();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  // Chart width follows the content column (sidebar takes 252px on desktop).
  const W = Math.max(280, Math.min(width - (isDesktopOrLarger ? 252 : 0), CONTENT_MAX_WIDTH_WIDE) - (isDesktopOrLarger ? 100 : 66));

  const [hospital, setHospital] = useState("");
  const [tab, setTab] = useState<Tab>("antibiogram");
  const active = hospital || undefined;

  // Each query runs only when its tab is open, so the screen loads quickly.
  const { data: stats, isLoading: la } = useQuery({ queryKey: ["abx-stats", hospital], queryFn: () => api.getAntibiogramStats(active), enabled: tab === "antibiogram" || tab === "empiric" });
  const { data: trends, isLoading: lt } = useQuery({ queryKey: ["trends", hospital], queryFn: () => api.getDashboardTrends(active), enabled: tab === "organisms" });
  const { data: orgRes, isLoading: lo } = useQuery({ queryKey: ["organism-resistance", hospital], queryFn: () => api.getOrganismResistance(active), enabled: tab === "organisms" });
  const { data: quality, isLoading: lq } = useQuery({ queryKey: ["surveillance-quality", hospital], queryFn: () => api.getSurveillanceQuality(active), enabled: tab === "quality" });
  const { data: stratified, isLoading: ls } = useQuery({ queryKey: ["antibiogram-stratified", hospital], queryFn: () => api.getAntibiogramStratified(active), enabled: tab === "breakdown" });

  const abgRows = (stats?.organisms ?? []).map((org: string) => ({
    organism: org,
    cells: (stats?.drugs ?? []).map((d: string) => ({ drug: d, n: stats.cells[org][d].n, pct_s: stats.cells[org][d].pct_s })),
  }));

  return (
    <Screen>
      <PageHeader
        title="Resistance"
        subtitle="Antibiogram and WHO resistance indicators from recorded culture results (first isolates only)."
        actions={<Button label="Consumption" icon="bar-chart-outline" variant="secondary" onPress={() => router.push("/consumption")} />}
      />
      <FilterRow><HospitalPicker value={hospital} onChange={setHospital} /></FilterRow>

      <Section title="Headline indicators"><IndicatorTiles hospital={hospital} linkToResistance={false} /></Section>

      <TabBar<Tab>
        value={tab}
        onChange={setTab}
        tabs={[
          { key: "antibiogram", label: "Antibiogram", icon: "grid-outline" },
          { key: "empiric", label: "Empiric checker", icon: "checkmark-circle-outline" },
          { key: "organisms", label: "Organisms & trend", icon: "trending-up-outline" },
          { key: "breakdown", label: "Breakdown", icon: "layers-outline" },
          { key: "quality", label: "Data quality", icon: "checkmark-done-outline" },
        ]}
      />

      {tab === "antibiogram" ? (
        <Card>
          {la ? <ActivityIndicator color={colors.primary} /> : abgRows.length ? (
            <>
              <Text style={[styles.footnote, { marginTop: 0, marginBottom: 10 }]}>% of first isolates susceptible, with the number tested. Green ≥ 90%, amber 60–89%, red below 60%.</Text>
              <AntibiogramTable drugs={stats.drugs} rows={abgRows} />
            </>
          ) : (
            <EmptyState icon="flask-outline" title="No susceptibility results yet" message="Lab results entered in AMR build this table." />
          )}
        </Card>
      ) : null}

      {tab === "empiric" ? (
        <Card>{la ? <ActivityIndicator color={colors.primary} /> : <EmpiricChecker stats={stats} colors={colors} styles={styles} />}</Card>
      ) : null}

      {tab === "organisms" ? (
        <View style={styles.cols}>
          <View style={styles.col}>
            <Section title="Resistance by organism">
              <Card>
                {lo ? <ActivityIndicator color={colors.primary} /> : orgRes?.length ? (
                  <>
                    <OrganismBars rows={orgRes} colors={colors} />
                    <Text style={styles.footnote}>Share of all S/I/R results for that organism that were resistant, first isolates only. Use the antibiogram for drug-by-drug decisions.</Text>
                  </>
                ) : <EmptyState icon="flask-outline" title="No isolates recorded" />}
              </Card>
            </Section>
          </View>
          <View style={styles.col}>
            <Section title="Indicator trend by year">
              <Card>
                {lt ? <ActivityIndicator color={colors.primary} /> : trends?.length ? (
                  <TrendChart trends={trends} W={isDesktopOrLarger ? Math.min(W / 2 - 20, 560) : W} colors={colors} />
                ) : <EmptyState icon="trending-up-outline" title="Not enough data for a trend" message="Trends appear once isolates with collection dates are recorded." />}
              </Card>
            </Section>
          </View>
        </View>
      ) : null}

      {tab === "breakdown" ? (
        <Card>{ls ? <ActivityIndicator color={colors.primary} /> : <StratifiedCard data={stratified} colors={colors} styles={styles} />}</Card>
      ) : null}

      {tab === "quality" ? (
        <Card><QualityCard quality={quality} loading={lq} colors={colors} styles={styles} /></Card>
      ) : null}
    </Screen>
  );
}


// Layout-only styles shared with chart legends (no colors)
const stylesStatic = StyleSheet.create({
  legendRow: { flexDirection: "row", flexWrap: "wrap", justifyContent: "center", gap: 12, marginTop: 8 },
  legendItem: { flexDirection: "row", alignItems: "center" },
  legendDot: { width: 10, height: 10, borderRadius: 5, marginRight: 6 },
});

function makeStyles(c: Palette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    cols: { flexDirection: "row", flexWrap: "wrap", gap: 24 },
    col: { flexGrow: 1, flexBasis: 300, flexShrink: 1, minWidth: 0 },
    header: { backgroundColor: c.surface, paddingBottom: 16, borderBottomWidth: 1, borderBottomColor: c.border },
    headerInner: { paddingHorizontal: 20, width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
    title: { fontSize: 22, fontWeight: "800", color: c.text },
    subtitle: { color: c.subtext, marginTop: 4, fontSize: 13 },
    chipRow: { maxHeight: 46, borderBottomWidth: 1, borderBottomColor: c.border, flexGrow: 0 },
    chip: { paddingHorizontal: 12, paddingVertical: 6, borderRadius: 16, backgroundColor: c.surface, borderWidth: 1, borderColor: c.border },
    chipActive: { backgroundColor: c.primary, borderColor: c.primary },
    chipText: { fontSize: 12, color: c.text },
    chipTextActive: { color: c.onPrimary, fontWeight: "700" },
    contentColumn: { width: "100%", maxWidth: CONTENT_MAX_WIDTH, alignSelf: "center" },
    card: { backgroundColor: c.surface, margin: 16, marginBottom: 0, marginTop: 16, padding: 16, borderRadius: 16, borderWidth: 1, borderColor: c.border },
    cardTitle: { fontSize: 12, fontWeight: "700", color: c.subtext, letterSpacing: 0.5, marginBottom: 12, textTransform: "uppercase" },
    deltaRow: { flexDirection: "row", justifyContent: "space-between", marginTop: 10, flexWrap: "wrap", gap: 6 },
    deltaChip: { flex: 1, minWidth: 90, alignItems: "center", backgroundColor: c.background, borderRadius: 10, padding: 8, marginHorizontal: 3 },
    deltaName: { fontSize: 10, fontWeight: "700" },
    deltaValue: { fontSize: 16, fontWeight: "800", color: c.text, marginTop: 2 },
    heatRow: { flexDirection: "row", marginBottom: 8 },
    heatHeaderCell: { flex: 1, minWidth: 44, justifyContent: "center", alignItems: "center", padding: 4 },
    heatHeaderText: { fontSize: 10, fontWeight: "700", color: c.subtext, textTransform: "uppercase" },
    orgName: { fontSize: 11, fontWeight: "700", fontStyle: "italic", color: c.text },
    heatCell: { flex: 1, minWidth: 44, height: 42, justifyContent: "center", alignItems: "center", borderRadius: 8, marginHorizontal: 2 },
    heatCellText: { fontSize: 14, fontWeight: "800" },
    heatN: { fontSize: 8, color: c.subtext },
    footnote: { fontSize: 10, color: c.subtext, marginTop: 8, lineHeight: 15 },
    qualityGrid: { flexDirection: "row", flexWrap: "wrap", justifyContent: "space-between", gap: 8 },
    qualityItem: { minWidth: 92, flex: 1, backgroundColor: c.background, borderRadius: 10, padding: 10, alignItems: "center" },
    qualityValue: { fontSize: 16, fontWeight: "800" },
    qualityLabel: { fontSize: 10, textAlign: "center", marginTop: 2 },
    stratRow: { flexDirection: "row", alignItems: "center", marginBottom: 10, gap: 6 },
    stratLabel: { width: 90, fontSize: 11, fontWeight: "600" },
    stratTrack: { flex: 1, height: 12, borderRadius: 6, overflow: "hidden" },
    stratFill: { height: 12, borderRadius: 6 },
    stratValue: { width: 48, fontSize: 11, fontWeight: "800", textAlign: "right" },
    stratNote: { fontSize: 9 },
    empRow: { marginBottom: 12 },
    empDrug: { fontSize: 13, fontWeight: "700", color: c.text },
    empPct: { fontSize: 12, fontWeight: "800" },
    barTrack: { height: 8, backgroundColor: c.background, borderRadius: 4, marginTop: 4, overflow: "hidden" },
    barFill: { height: 8, borderRadius: 4 },
    empN: { fontSize: 9, color: c.subtext, marginTop: 2 },
    verdict: { borderRadius: 10, padding: 10, marginTop: 6 },
  });
}
