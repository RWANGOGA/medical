/**
 * Underlined tab bar that splits a long screen into views. Only the active
 * view is rendered, so each tab stays short and fast; the page header and
 * filters above it stay in place when switching.
 */
import React from "react";
import { Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../context/ThemeContext";

export interface TabItem<T extends string> {
  key: T;
  label: string;
  icon?: keyof typeof Ionicons.glyphMap;
  count?: number;
}

export function TabBar<T extends string>({
  tabs,
  value,
  onChange,
}: {
  tabs: TabItem<T>[];
  value: T;
  onChange: (t: T) => void;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.wrap, { borderBottomColor: colors.border }]}>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.row} accessibilityRole="tablist">
        {tabs.map((t) => {
          const on = t.key === value;
          return (
            <Pressable
              key={t.key}
              onPress={() => onChange(t.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected: on }}
              accessibilityLabel={t.count !== undefined ? `${t.label}, ${t.count}` : t.label}
              style={({ pressed }) => [styles.tab, { borderBottomColor: on ? colors.primary : "transparent" }, pressed && { opacity: 0.7 }]}
            >
              {t.icon ? <Ionicons name={t.icon} size={15} color={on ? colors.primary : colors.subtext} /> : null}
              <Text style={[styles.label, { color: on ? colors.primary : colors.subtext }]}>{t.label}</Text>
              {t.count !== undefined ? (
                <View style={[styles.count, { backgroundColor: on ? colors.primarySoft : colors.surfaceAlt }]}>
                  <Text style={[styles.countText, { color: on ? colors.primary : colors.subtext }]}>{t.count}</Text>
                </View>
              ) : null}
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: { borderBottomWidth: 1, marginBottom: 18 },
  row: { gap: 4 },
  tab: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 11, borderBottomWidth: 2, marginBottom: -1 },
  label: { fontSize: 14, fontWeight: "600" },
  count: { minWidth: 20, paddingHorizontal: 6, height: 18, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  countText: { fontSize: 11, fontWeight: "700" },
});
