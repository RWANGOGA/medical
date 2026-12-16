/**
 * Dropdown: a compact field that opens a searchable list in a sheet.
 * Replaces long rows of pills so a form shows one control per question.
 */
import React, { ReactNode, useMemo, useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../context/ThemeContext";

export interface SelectOption<T extends string = string> {
  value: T;
  label: string;
  description?: string;
  right?: ReactNode;
}

export function Select<T extends string>({
  value,
  options,
  onChange,
  placeholder = "Choose…",
  searchable,
  invalid,
  accessibilityLabel,
  title,
}: {
  value: T | "" | null | undefined;
  options: SelectOption<T>[];
  onChange: (v: T) => void;
  placeholder?: string;
  searchable?: boolean;
  invalid?: boolean;
  accessibilityLabel?: string;
  title?: string;
}) {
  const { colors } = useTheme();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const selected = options.find((o) => o.value === value);
  const filtered = useMemo(() => {
    const s = q.trim().toLowerCase();
    return s ? options.filter((o) => `${o.label} ${o.description ?? ""}`.toLowerCase().includes(s)) : options;
  }, [options, q]);

  return (
    <>
      <Pressable
        onPress={() => { setQ(""); setOpen(true); }}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel ?? title ?? placeholder}
        accessibilityHint="Opens a list to choose from"
        style={[styles.field, { borderColor: invalid ? colors.danger : colors.border, backgroundColor: colors.surface }]}
      >
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={{ color: selected ? colors.text : colors.subtext, fontSize: 15 }} numberOfLines={1}>
            {selected ? selected.label : placeholder}
          </Text>
          {selected?.description ? (
            <Text style={{ color: colors.subtext, fontSize: 12 }} numberOfLines={1}>{selected.description}</Text>
          ) : null}
        </View>
        {selected?.right}
        <Ionicons name="chevron-down" size={18} color={colors.subtext} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)} accessibilityLabel="Close list" />
        <View style={styles.sheetWrap} pointerEvents="box-none">
          <View style={[styles.sheet, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <View style={styles.sheetHead}>
              <Text style={{ color: colors.text, fontWeight: "700", fontSize: 16, flex: 1 }}>{title ?? placeholder}</Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={10} accessibilityLabel="Close">
                <Ionicons name="close" size={22} color={colors.subtext} />
              </Pressable>
            </View>
            {searchable ? (
              <TextInput
                value={q}
                onChangeText={setQ}
                autoFocus
                placeholder="Type to search"
                placeholderTextColor={colors.subtext}
                style={[styles.search, { color: colors.text, borderColor: colors.border, backgroundColor: colors.background }]}
                accessibilityLabel="Search the list"
              />
            ) : null}
            <FlatList
              data={filtered}
              keyExtractor={(o) => o.value}
              keyboardShouldPersistTaps="handled"
              style={{ maxHeight: 420 }}
              ListEmptyComponent={<Text style={{ color: colors.subtext, padding: 16 }}>No matches</Text>}
              renderItem={({ item }) => {
                const on = item.value === value;
                return (
                  <Pressable
                    onPress={() => { onChange(item.value); setOpen(false); }}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: on }}
                    style={({ pressed }) => [styles.option, { borderBottomColor: colors.border }, (pressed || on) && { backgroundColor: colors.primarySoft }]}
                  >
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: on ? colors.primary : colors.text, fontWeight: on ? "700" : "500", fontSize: 15 }}>{item.label}</Text>
                      {item.description ? <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 1 }}>{item.description}</Text> : null}
                    </View>
                    {item.right}
                    {on ? <Ionicons name="checkmark" size={18} color={colors.primary} /> : null}
                  </Pressable>
                );
              }}
            />
          </View>
        </View>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  field: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, minHeight: 46, paddingVertical: 6 },
  backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(15,23,42,0.45)" },
  sheetWrap: { flex: 1, justifyContent: "center", alignItems: "center", padding: 16 },
  sheet: { width: "100%", maxWidth: 480, borderRadius: 14, borderWidth: 1, overflow: "hidden" },
  sheetHead: { flexDirection: "row", alignItems: "center", paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 },
  search: { marginHorizontal: 16, marginBottom: 8, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 42, fontSize: 15 },
  option: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, paddingVertical: 12, borderBottomWidth: StyleSheet.hairlineWidth },
});
