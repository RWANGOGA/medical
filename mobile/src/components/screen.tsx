import React, { ReactNode, useEffect, useRef } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  RefreshControl,
  ScrollView,
  StyleProp,
  StyleSheet,
  View,
  ViewStyle,
} from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useResponsive } from "../utils/responsive";

/** Standard content widths: every page uses one of these two. */
export const CONTENT_MAX_WIDTH = 760; // forms and reading
export const CONTENT_MAX_WIDTH_WIDE = 1160; // dashboards and lists

interface ScreenProps {
  children: ReactNode;
  /** Wrap children in a ScrollView (default true) */
  scroll?: boolean;
  /** Avoid the on-screen keyboard (forms) */
  keyboardAvoid?: boolean;
  style?: StyleProp<ViewStyle>;
  contentStyle?: StyleProp<ViewStyle>;
  /** Kept for compatibility; the shell owns safe areas now. */
  edges?: unknown;
  keyboardShouldPersistTaps?: "always" | "never" | "handled";
  /** Use the wide column (dashboards, tables). Default: narrow on forms. */
  wide?: boolean;
  /** Pull-to-refresh */
  refreshing?: boolean;
  onRefresh?: () => void;
  /** Scroll back to the top whenever this value changes (step-by-step flows). */
  scrollToTopKey?: string | number;
}

/**
 * Page body inside the app shell. The shell already draws navigation and
 * handles safe areas; Screen only centres the content column and applies the
 * same horizontal padding on every page.
 */
export function Screen({
  children,
  scroll = true,
  keyboardAvoid = false,
  style,
  contentStyle,
  keyboardShouldPersistTaps = "handled",
  wide = true,
  refreshing,
  onRefresh,
  scrollToTopKey,
}: ScreenProps) {
  const scrollRef = useRef<ScrollView>(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [scrollToTopKey]);
  const { colors } = useTheme();
  const { isPhone, isDesktopOrLarger } = useResponsive();

  const maxWidth = wide ? CONTENT_MAX_WIDTH_WIDE : CONTENT_MAX_WIDTH;
  const padX = isPhone ? 16 : isDesktopOrLarger ? 32 : 24;

  const column = (
    <View style={[styles.column, { maxWidth, paddingHorizontal: padX }, !scroll && styles.flex, contentStyle]}>
      {children}
    </View>
  );

  let body: ReactNode = scroll ? (
    <ScrollView
      ref={scrollRef}
      style={styles.flex}
      contentContainerStyle={styles.scrollContent}
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      refreshControl={
        onRefresh ? <RefreshControl refreshing={!!refreshing} onRefresh={onRefresh} tintColor={colors.primary} /> : undefined
      }
    >
      {column}
    </ScrollView>
  ) : (
    column
  );

  if (keyboardAvoid) {
    body = (
      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        {body}
      </KeyboardAvoidingView>
    );
  }

  return <View style={[styles.container, { backgroundColor: colors.background }, style]}>{body}</View>;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  scrollContent: { flexGrow: 1, paddingBottom: 40 },
  column: { width: "100%", alignSelf: "center" },
});
