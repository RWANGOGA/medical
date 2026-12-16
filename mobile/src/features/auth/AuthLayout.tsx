import React, { ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { Card } from "../../components/ui";

/** Centred card used by sign-in and registration. */
export function AuthLayout({ title, subtitle, children, footer }: {
  title: string; subtitle: string; children: ReactNode; footer?: ReactNode;
}) {
  const { colors } = useTheme();
  return (
    <Screen wide={false} keyboardAvoid contentStyle={{ maxWidth: 460 }}>
      <View style={styles.head}>
        <View style={[styles.logo, { backgroundColor: colors.primary }]}>
          <Ionicons name="shield-checkmark" size={24} color={colors.onPrimary} />
        </View>
        <Text style={[styles.title, { color: colors.text }]} accessibilityRole="header">{title}</Text>
        <Text style={[styles.sub, { color: colors.subtext }]}>{subtitle}</Text>
      </View>
      <Card style={{ padding: 20 }}>{children}</Card>
      {footer ? <View style={{ marginTop: 16, alignItems: "center" }}>{footer}</View> : null}
    </Screen>
  );
}

const styles = StyleSheet.create({
  head: { alignItems: "center", paddingTop: 40, paddingBottom: 20 },
  logo: { width: 48, height: 48, borderRadius: 14, alignItems: "center", justifyContent: "center", marginBottom: 14 },
  title: { fontSize: 24, fontWeight: "700" },
  sub: { fontSize: 14, marginTop: 6, textAlign: "center", lineHeight: 20 },
});
