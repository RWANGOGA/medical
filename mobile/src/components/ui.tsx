/**
 * Shared building blocks so every screen looks and behaves the same:
 * one page header, consistent cards, status badges, buttons and
 * loading / empty / error states.
 */
import React, { ReactNode } from "react";
import {
  ActivityIndicator,
  Pressable,
  StyleProp,
  StyleSheet,
  Text,
  TextInput,
  TextInputProps,
  View,
  ViewStyle,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useTheme } from "../context/ThemeContext";
import { useResponsive } from "../utils/responsive";
import type { Palette } from "../constants/branding";

type IconName = keyof typeof Ionicons.glyphMap;

/* ------------------------------------------------------------------ */
/* Page header                                                         */
/* ------------------------------------------------------------------ */

export function PageHeader({
  title,
  subtitle,
  back,
  actions,
  eyebrow,
}: {
  title: string;
  subtitle?: string;
  /** Show a back arrow (true = router.back(), string = route) */
  back?: boolean | string;
  actions?: ReactNode;
  eyebrow?: string;
}) {
  const { colors } = useTheme();
  const router = useRouter();
  const { isPhone } = useResponsive();
  const goBack = () => {
    if (typeof back === "string") router.replace(back as any);
    else if (router.canGoBack()) router.back();
    else router.replace("/");
  };
  return (
    <View style={[styles.header, isPhone && styles.headerPhone]}>
      <View style={styles.headerRow}>
        {back ? (
          <Pressable
            onPress={goBack}
            style={[styles.backBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
            accessibilityRole="button"
            accessibilityLabel="Go back"
          >
            <Ionicons name="arrow-back" size={18} color={colors.text} />
          </Pressable>
        ) : null}
        <View style={{ flex: 1, minWidth: 0 }}>
          {eyebrow ? (
            <Text style={[styles.eyebrow, { color: colors.primary }]} numberOfLines={1}>
              {eyebrow}
            </Text>
          ) : null}
          <Text style={[styles.title, isPhone && styles.titlePhone, { color: colors.text }]} accessibilityRole="header">
            {title}
          </Text>
          {subtitle ? (
            <Text style={[styles.subtitle, { color: colors.subtext }]}>{subtitle}</Text>
          ) : null}
        </View>
        {actions && !isPhone ? <View style={styles.actions}>{actions}</View> : null}
      </View>
      {actions && isPhone ? <View style={[styles.actions, { marginTop: 12 }]}>{actions}</View> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Cards & sections                                                    */
/* ------------------------------------------------------------------ */

export function Card({
  children,
  style,
  padded = true,
  onPress,
  accessibilityLabel,
}: {
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
  padded?: boolean;
  onPress?: () => void;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const base = [
    styles.card,
    padded && styles.cardPadded,
    { backgroundColor: colors.surface, borderColor: colors.border },
    style,
  ];
  if (onPress) {
    return (
      <Pressable
        onPress={onPress}
        style={({ pressed }) => [...base, pressed && { opacity: 0.85 }]}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
      >
        {children}
      </Pressable>
    );
  }
  return <View style={base}>{children}</View>;
}

export function Section({
  title,
  action,
  children,
  style,
}: {
  title?: string;
  action?: ReactNode;
  children: ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const { colors } = useTheme();
  return (
    <View style={[styles.section, style]}>
      {title || action ? (
        <View style={styles.sectionHead}>
          {title ? (
            <Text style={[styles.sectionTitle, { color: colors.subtext }]} accessibilityRole="header">
              {title}
            </Text>
          ) : <View />}
          {action}
        </View>
      ) : null}
      {children}
    </View>
  );
}

/** Lays children out in N equal columns on wide screens, stacked on phones. */
export function Grid({
  children,
  columns = 3,
  phoneColumns = 1,
  gap = 12,
}: {
  children: ReactNode;
  columns?: number;
  phoneColumns?: number;
  gap?: number;
}) {
  const { isPhone, isTablet } = useResponsive();
  const cols = isPhone ? phoneColumns : isTablet ? Math.min(columns, 2) : columns;
  const items = React.Children.toArray(children).filter(Boolean);
  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", marginHorizontal: -gap / 2 }}>
      {items.map((child, i) => (
        <View key={i} style={{ width: `${100 / cols}%`, paddingHorizontal: gap / 2, marginBottom: gap }}>
          {child}
        </View>
      ))}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Stats & badges                                                      */
/* ------------------------------------------------------------------ */

export type Tone = "neutral" | "primary" | "success" | "warning" | "danger" | "info";

export function toneColors(colors: Palette, tone: Tone) {
  switch (tone) {
    case "primary": return { fg: colors.primary, bg: colors.primarySoft };
    case "success": return { fg: colors.success, bg: colors.successSoft };
    case "warning": return { fg: colors.warning, bg: colors.warningSoft };
    case "danger": return { fg: colors.danger, bg: colors.dangerSoft };
    case "info": return { fg: colors.info, bg: colors.infoSoft };
    default: return { fg: colors.subtext, bg: colors.surfaceAlt };
  }
}

export function Badge({ label, tone = "neutral", icon }: { label: string; tone?: Tone; icon?: IconName }) {
  const { colors } = useTheme();
  const t = toneColors(colors, tone);
  return (
    <View style={[styles.badge, { backgroundColor: t.bg }]}>
      {icon ? <Ionicons name={icon} size={11} color={t.fg} /> : null}
      <Text style={[styles.badgeText, { color: t.fg }]} numberOfLines={1}>{label}</Text>
    </View>
  );
}

export function AwareBadge({ category }: { category?: string }) {
  if (!category) return null;
  const tone: Tone = category === "Access" ? "success" : category === "Watch" ? "warning" : "danger";
  return <Badge label={category} tone={tone} />;
}

export function StatTile({
  label,
  value,
  hint,
  icon,
  tone = "primary",
  onPress,
}: {
  label: string;
  value: string | number;
  hint?: string;
  icon?: IconName;
  tone?: Tone;
  onPress?: () => void;
}) {
  const { colors } = useTheme();
  const t = toneColors(colors, tone);
  return (
    <Card onPress={onPress} accessibilityLabel={`${label}: ${value}`} style={{ minHeight: 96 }}>
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8, marginBottom: 8 }}>
        {icon ? (
          <View style={[styles.statIcon, { backgroundColor: t.bg }]}>
            <Ionicons name={icon} size={15} color={t.fg} />
          </View>
        ) : null}
        <Text style={[styles.statLabel, { color: colors.subtext }]} numberOfLines={2}>{label}</Text>
      </View>
      <Text style={[styles.statValue, { color: colors.text }]}>{value}</Text>
      {hint ? <Text style={[styles.statHint, { color: colors.subtext }]} numberOfLines={2}>{hint}</Text> : null}
    </Card>
  );
}

/* ------------------------------------------------------------------ */
/* Buttons                                                             */
/* ------------------------------------------------------------------ */

export function Button({
  label,
  onPress,
  variant = "primary",
  icon,
  disabled,
  loading,
  size = "md",
  full,
  accessibilityLabel,
}: {
  label: string;
  onPress?: () => void;
  variant?: "primary" | "secondary" | "ghost" | "danger";
  icon?: IconName;
  disabled?: boolean;
  loading?: boolean;
  size?: "sm" | "md";
  full?: boolean;
  accessibilityLabel?: string;
}) {
  const { colors } = useTheme();
  const palette = {
    primary: { bg: colors.primary, fg: colors.onPrimary, border: colors.primary },
    secondary: { bg: colors.surface, fg: colors.text, border: colors.border },
    ghost: { bg: "transparent", fg: colors.primary, border: "transparent" },
    danger: { bg: colors.danger, fg: "#FFFFFF", border: colors.danger },
  }[variant];
  const isDisabled = disabled || loading;
  return (
    <Pressable
      onPress={onPress}
      disabled={isDisabled}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      accessibilityState={{ disabled: !!isDisabled, busy: !!loading }}
      style={({ pressed }) => [
        styles.btn,
        size === "sm" && styles.btnSm,
        full && { alignSelf: "stretch" },
        { backgroundColor: palette.bg, borderColor: palette.border, opacity: isDisabled ? 0.55 : pressed ? 0.85 : 1 },
      ]}
    >
      {loading ? (
        <ActivityIndicator size="small" color={palette.fg} />
      ) : icon ? (
        <Ionicons name={icon} size={size === "sm" ? 15 : 17} color={palette.fg} />
      ) : null}
      <Text style={[styles.btnText, size === "sm" && { fontSize: 13 }, { color: palette.fg }]}>{label}</Text>
    </Pressable>
  );
}

/** Pill-style single choice (filters, segmented controls). */
export function Chips<T extends string>({
  options,
  value,
  onChange,
  getLabel,
}: {
  options: readonly T[];
  value: T | null | undefined;
  onChange: (v: T) => void;
  getLabel?: (v: T) => string;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.chips}>
      {options.map((opt) => {
        const on = opt === value;
        return (
          <Pressable
            key={opt}
            onPress={() => onChange(opt)}
            accessibilityRole="radio"
            accessibilityState={{ selected: on }}
            style={[
              styles.chip,
              { borderColor: on ? colors.primary : colors.border, backgroundColor: on ? colors.primarySoft : colors.surface },
            ]}
          >
            <Text style={[styles.chipText, { color: on ? colors.primary : colors.text }]}>
              {getLabel ? getLabel(opt) : opt}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/* ------------------------------------------------------------------ */
/* Forms                                                               */
/* ------------------------------------------------------------------ */

export function Field({
  label,
  hint,
  error,
  required,
  children,
}: {
  label: string;
  hint?: string;
  error?: string | null;
  required?: boolean;
  children: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={{ marginBottom: 14 }}>
      <Text style={[styles.fieldLabel, { color: colors.text }]}>
        {label}
        {required ? <Text style={{ color: colors.danger }}> *</Text> : null}
      </Text>
      {children}
      {error ? (
        <Text style={[styles.fieldHint, { color: colors.danger }]} accessibilityLiveRegion="polite">{error}</Text>
      ) : hint ? (
        <Text style={[styles.fieldHint, { color: colors.subtext }]}>{hint}</Text>
      ) : null}
    </View>
  );
}

export function Input(props: TextInputProps & { invalid?: boolean }) {
  const { colors } = useTheme();
  const { invalid, style, ...rest } = props;
  return (
    <TextInput
      placeholderTextColor={colors.subtext}
      {...rest}
      style={[
        styles.input,
        { color: colors.text, backgroundColor: colors.surface, borderColor: invalid ? colors.danger : colors.border },
        props.multiline && { minHeight: 84, textAlignVertical: "top", paddingTop: 10 },
        style,
      ]}
    />
  );
}

/* ------------------------------------------------------------------ */
/* States                                                              */
/* ------------------------------------------------------------------ */

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  const { colors } = useTheme();
  return (
    <View style={styles.state} accessibilityLiveRegion="polite">
      <ActivityIndicator color={colors.primary} />
      <Text style={[styles.stateText, { color: colors.subtext }]}>{label}</Text>
    </View>
  );
}

export function EmptyState({
  icon = "file-tray-outline",
  title,
  message,
  action,
}: {
  icon?: IconName;
  title: string;
  message?: string;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.state}>
      <View style={[styles.stateIcon, { backgroundColor: colors.surfaceAlt }]}>
        <Ionicons name={icon} size={24} color={colors.subtext} />
      </View>
      <Text style={[styles.stateTitle, { color: colors.text }]}>{title}</Text>
      {message ? <Text style={[styles.stateText, { color: colors.subtext }]}>{message}</Text> : null}
      {action ? <View style={{ marginTop: 12 }}>{action}</View> : null}
    </View>
  );
}

export function ErrorState({ message, onRetry }: { message?: string; onRetry?: () => void }) {
  return (
    <EmptyState
      icon="cloud-offline-outline"
      title="Couldn't load this"
      message={message ?? "Check your connection and try again. Saved data is shown when available."}
      action={onRetry ? <Button label="Try again" variant="secondary" size="sm" icon="refresh" onPress={onRetry} /> : undefined}
    />
  );
}

/** Coloured callout for alerts and safety notes. */
export function Callout({
  tone = "info",
  title,
  children,
  icon,
  action,
}: {
  tone?: Tone;
  title?: string;
  children?: ReactNode;
  icon?: IconName;
  action?: ReactNode;
}) {
  const { colors } = useTheme();
  const t = toneColors(colors, tone);
  const defaultIcon: IconName =
    tone === "danger" ? "alert-circle" : tone === "warning" ? "warning" : tone === "success" ? "checkmark-circle" : "information-circle";
  return (
    <View style={[styles.callout, { backgroundColor: t.bg, borderColor: t.fg + "33" }]} accessibilityRole="summary">
      <Ionicons name={icon ?? defaultIcon} size={18} color={t.fg} style={{ marginTop: 1 }} />
      <View style={{ flex: 1 }}>
        {title ? <Text style={[styles.calloutTitle, { color: t.fg }]}>{title}</Text> : null}
        {typeof children === "string" ? (
          <Text style={[styles.calloutText, { color: colors.text }]}>{children}</Text>
        ) : children}
      </View>
      {action}
    </View>
  );
}

/** Label / value row used in detail panels. */
export function KeyValue({ label, value, tone }: { label: string; value: ReactNode; tone?: Tone }) {
  const { colors } = useTheme();
  const t = tone ? toneColors(colors, tone) : null;
  return (
    <View style={[styles.kv, { borderBottomColor: colors.border }]}>
      <Text style={[styles.kvLabel, { color: colors.subtext }]}>{label}</Text>
      {typeof value === "string" || typeof value === "number" ? (
        <Text style={[styles.kvValue, { color: t ? t.fg : colors.text }]}>{value}</Text>
      ) : value}
    </View>
  );
}

const styles = StyleSheet.create({
  header: { paddingTop: 24, paddingBottom: 16 },
  headerPhone: { paddingTop: 16, paddingBottom: 12 },
  headerRow: { flexDirection: "row", alignItems: "center", gap: 12 },
  backBtn: { width: 36, height: 36, borderRadius: 10, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase", marginBottom: 2 },
  title: { fontSize: 26, fontWeight: "700", letterSpacing: -0.4 },
  titlePhone: { fontSize: 22 },
  subtitle: { fontSize: 14, marginTop: 4, lineHeight: 20 },
  actions: { flexDirection: "row", gap: 8, flexWrap: "wrap" },

  card: { borderWidth: 1, borderRadius: 12 },
  cardPadded: { padding: 16 },
  section: { marginBottom: 24 },
  sectionHead: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 10 },
  sectionTitle: { fontSize: 12, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase" },

  badge: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, alignSelf: "flex-start" },
  badgeText: { fontSize: 11, fontWeight: "700" },

  statIcon: { width: 28, height: 28, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  statLabel: { fontSize: 13, fontWeight: "600", flex: 1 },
  statValue: { fontSize: 26, fontWeight: "700", letterSpacing: -0.5 },
  statHint: { fontSize: 12, marginTop: 4 },

  btn: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 16, height: 42, borderRadius: 10, borderWidth: 1, alignSelf: "flex-start" },
  btnSm: { height: 34, paddingHorizontal: 12 },
  btnText: { fontSize: 14, fontWeight: "600" },

  chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  chip: { borderWidth: 1, borderRadius: 999, paddingHorizontal: 12, paddingVertical: 7 },
  chipText: { fontSize: 13, fontWeight: "600" },

  fieldLabel: { fontSize: 13, fontWeight: "600", marginBottom: 6 },
  fieldHint: { fontSize: 12, marginTop: 5, lineHeight: 17 },
  input: { borderWidth: 1, borderRadius: 10, paddingHorizontal: 12, height: 44, fontSize: 15 },

  state: { alignItems: "center", justifyContent: "center", paddingVertical: 40, paddingHorizontal: 24, gap: 6 },
  stateIcon: { width: 52, height: 52, borderRadius: 26, alignItems: "center", justifyContent: "center", marginBottom: 6 },
  stateTitle: { fontSize: 16, fontWeight: "700", textAlign: "center" },
  stateText: { fontSize: 14, textAlign: "center", lineHeight: 20, maxWidth: 420 },

  callout: { flexDirection: "row", gap: 10, padding: 12, borderRadius: 10, borderWidth: 1, alignItems: "flex-start" },
  calloutTitle: { fontSize: 14, fontWeight: "700", marginBottom: 2 },
  calloutText: { fontSize: 13, lineHeight: 19 },

  kv: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingVertical: 11, borderBottomWidth: StyleSheet.hairlineWidth, gap: 12 },
  kvLabel: { fontSize: 14 },
  kvValue: { fontSize: 14, fontWeight: "600", textAlign: "right", flexShrink: 1 },
});
