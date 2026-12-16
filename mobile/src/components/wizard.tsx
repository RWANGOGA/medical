/**
 * Step-by-step flow inside the content area.
 *
 * The app shell (sidebar on desktop, bottom bar on phones) never changes;
 * only this frame swaps the step on screen. Entered data lives in the parent
 * screen's state, so moving back and forth never loses anything.
 */
import React, { ReactNode } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../context/ThemeContext";
import { useResponsive } from "../utils/responsive";
import { Screen } from "./screen";
import { Button, PageHeader } from "./ui";

export interface WizardStep {
  key: string;
  title: string;
  /** Short line under the step title */
  hint?: string;
}

export function WizardFrame({
  title,
  back,
  steps,
  current,
  maxReached,
  onJump,
  children,
  onBack,
  onNext,
  nextLabel = "Next",
  nextIcon = "arrow-forward",
  nextLoading,
  summary,
  error,
  hideFooter,
}: {
  title: string;
  back?: boolean | string;
  steps: WizardStep[];
  current: number;
  /** Highest step the user has reached; earlier steps can be revisited */
  maxReached: number;
  onJump: (index: number) => void;
  children: ReactNode;
  onBack?: () => void;
  onNext: () => void;
  nextLabel?: string;
  nextIcon?: any;
  nextLoading?: boolean;
  summary?: string;
  error?: string | null;
  hideFooter?: boolean;
}) {
  const { colors } = useTheme();
  const { isPhone } = useResponsive();
  const insets = useSafeAreaInsets();
  const step = steps[current];

  return (
    <View style={{ flex: 1, backgroundColor: colors.background }}>
      <Screen wide={false} keyboardAvoid scrollToTopKey={current}>
        <PageHeader back={back} title={title} />

        {/* Progress */}
        <View style={styles.progress} accessibilityRole="progressbar"
          accessibilityValue={{ min: 1, max: steps.length, now: current + 1, text: `Step ${current + 1} of ${steps.length}: ${step.title}` }}>
          {steps.map((s, i) => {
            const done = i < current;
            const active = i === current;
            const reachable = i <= maxReached && i !== current;
            return (
              <Pressable key={s.key} disabled={!reachable} onPress={() => onJump(i)} style={styles.stepItem}
                accessibilityRole="button" accessibilityLabel={`Step ${i + 1}: ${s.title}`} accessibilityState={{ selected: active, disabled: !reachable }}>
                <View style={[styles.bar, { backgroundColor: done || active ? colors.primary : colors.border }]} />
                {!isPhone ? (
                  <View style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
                    <View style={[styles.num, { backgroundColor: active ? colors.primary : done ? colors.primarySoft : colors.surfaceAlt }]}>
                      {done ? <Ionicons name="checkmark" size={12} color={colors.primary} /> :
                        <Text style={{ fontSize: 11, fontWeight: "800", color: active ? colors.onPrimary : colors.subtext }}>{i + 1}</Text>}
                    </View>
                    <Text style={{ fontSize: 13, fontWeight: active ? "700" : "500", color: active ? colors.text : reachable ? colors.primary : colors.subtext }} numberOfLines={1}>
                      {s.title}
                    </Text>
                  </View>
                ) : null}
              </Pressable>
            );
          })}
        </View>

        <View style={{ marginBottom: 16 }}>
          <Text style={[styles.eyebrow, { color: colors.primary }]}>Step {current + 1} of {steps.length}</Text>
          <Text style={[styles.stepTitle, { color: colors.text }]} accessibilityRole="header">{step.title}</Text>
          {step.hint ? <Text style={[styles.hint, { color: colors.subtext }]}>{step.hint}</Text> : null}
        </View>

        {children}
        <View style={{ height: 24 }} />
      </Screen>

      {!hideFooter ? (
        <View style={[styles.footer, { backgroundColor: colors.surface, borderTopColor: colors.border, paddingBottom: 10 + insets.bottom }]}>
          <View style={styles.footerInner}>
            {current > 0 && onBack ? (
              <Button label="Back" icon="arrow-back" variant="secondary" onPress={onBack} />
            ) : null}
            <View style={{ flex: 1, minWidth: 0 }}>
              {error ? (
                <Text style={{ color: colors.danger, fontSize: 13 }} numberOfLines={3}>{error}</Text>
              ) : summary ? (
                <Text style={{ color: colors.subtext, fontSize: 13 }} numberOfLines={2}>{summary}</Text>
              ) : null}
            </View>
            <Button label={nextLabel} icon={nextIcon} loading={nextLoading} onPress={onNext} />
          </View>
        </View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  progress: { flexDirection: "row", gap: 8, marginBottom: 20 },
  stepItem: { flex: 1, gap: 8 },
  bar: { height: 4, borderRadius: 2 },
  num: { width: 20, height: 20, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  eyebrow: { fontSize: 12, fontWeight: "700", letterSpacing: 0.4, textTransform: "uppercase" },
  stepTitle: { fontSize: 20, fontWeight: "700", marginTop: 2 },
  hint: { fontSize: 14, marginTop: 4, lineHeight: 20 },
  footer: { borderTopWidth: 1, paddingTop: 10 },
  footerInner: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 16, width: "100%", maxWidth: 760, alignSelf: "center" },
});
