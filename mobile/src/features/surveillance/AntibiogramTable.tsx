import React from "react";
import { ScrollView, StyleSheet, Text, View } from "react-native";
import { useTheme } from "../../context/ThemeContext";

export interface AbgCell { drug: string; n: number; pct_s: number | null }
export interface AbgRow { organism: string; cells: AbgCell[] }

/** CLSI M39: fewer than 30 isolates is too few for a reliable percentage. */
const MIN_N = 30;

/**
 * Antibiogram: each cell is the % of first isolates SUSCEPTIBLE, with the
 * number tested underneath. Green = usually reliable empirically (≥90%),
 * amber = 60–89%, red = <60% (avoid empirically).
 */
export function AntibiogramTable({ drugs, rows }: { drugs: string[]; rows: AbgRow[] }) {
  const { colors, isDark } = useTheme();
  const tint = (pct: number | null) => {
    if (pct === null) return { bg: "transparent", fg: colors.subtext };
    if (pct >= 90) return { bg: isDark ? "#064E3B" : "#D1FAE5", fg: isDark ? "#A7F3D0" : "#065F46" };
    if (pct >= 60) return { bg: isDark ? "#78350F" : "#FEF3C7", fg: isDark ? "#FDE68A" : "#92400E" };
    return { bg: isDark ? "#7F1D1D" : "#FEE2E2", fg: isDark ? "#FECACA" : "#991B1B" };
  };

  return (
    <View>
      <ScrollView horizontal showsHorizontalScrollIndicator>
        <View style={[styles.table, { borderColor: colors.border, backgroundColor: colors.surface }]}>
          <View style={[styles.row, { backgroundColor: colors.surfaceAlt }]}>
            <Text style={[styles.head, styles.orgCol, { color: colors.subtext }]}>Organism</Text>
            {drugs.map((d) => (
              <Text key={d} style={[styles.head, styles.cell, { color: colors.subtext }]} numberOfLines={2}>{d}</Text>
            ))}
          </View>
          {rows.map((r) => (
            <View key={r.organism} style={[styles.row, { borderTopColor: colors.border, borderTopWidth: 1 }]}>
              <Text style={[styles.org, styles.orgCol, { color: colors.text }]}>{r.organism}</Text>
              {drugs.map((d) => {
                const c = r.cells.find((x) => x.drug === d);
                const t = tint(c && c.n ? c.pct_s : null);
                return (
                  <View key={d} style={[styles.cell, styles.cellBox, { backgroundColor: t.bg }]}
                    accessibilityLabel={c && c.n ? `${r.organism}, ${d}: ${c.pct_s}% susceptible of ${c.n}` : `${r.organism}, ${d}: not tested`}>
                    {c && c.n ? (
                      <>
                        <Text style={[styles.pct, { color: t.fg }]}>{c.pct_s}%{c.n < MIN_N ? "*" : ""}</Text>
                        <Text style={[styles.n, { color: t.fg }]}>n={c.n}</Text>
                      </>
                    ) : (
                      <Text style={[styles.n, { color: colors.subtext }]}>—</Text>
                    )}
                  </View>
                );
              })}
            </View>
          ))}
        </View>
      </ScrollView>
      <View style={styles.legend}>
        {[["≥90% S", 95], ["60–89% S", 70], ["<60% S", 10]].map(([l, v]) => (
          <View key={l as string} style={styles.legendItem}>
            <View style={[styles.swatch, { backgroundColor: tint(v as number).bg }]} />
            <Text style={[styles.legendText, { color: colors.subtext }]}>{l}</Text>
          </View>
        ))}
        <Text style={[styles.legendText, { color: colors.subtext }]}>* fewer than {MIN_N} isolates. Interpret with caution · — not tested</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  table: { borderWidth: 1, borderRadius: 10, overflow: "hidden" },
  row: { flexDirection: "row", alignItems: "stretch" },
  head: { fontSize: 11, fontWeight: "700", paddingVertical: 10, paddingHorizontal: 8, textAlign: "center" },
  orgCol: { width: 150, textAlign: "left", paddingHorizontal: 12 },
  org: { fontSize: 13, fontStyle: "italic", fontWeight: "600", paddingVertical: 10, alignSelf: "center" },
  cell: { width: 92 },
  cellBox: { alignItems: "center", justifyContent: "center", paddingVertical: 8 },
  pct: { fontSize: 14, fontWeight: "700" },
  n: { fontSize: 10, marginTop: 1 },
  legend: { flexDirection: "row", flexWrap: "wrap", gap: 12, marginTop: 10, alignItems: "center" },
  legendItem: { flexDirection: "row", alignItems: "center", gap: 6 },
  swatch: { width: 14, height: 14, borderRadius: 3 },
  legendText: { fontSize: 12 },
});
