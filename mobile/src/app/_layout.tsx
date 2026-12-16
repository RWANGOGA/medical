import { Stack, useRouter, useSegments } from "expo-router";
// Web Alert.alert shim — must load before any screen renders
import "../setup/alert-shim";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ActivityIndicator, View, StyleSheet } from "react-native";
import { AuthProvider, useAuth } from "../context/AuthContext";
import { AssistantProvider } from "../context/AssistantContext";
import { ThemeProvider, useTheme } from "../context/ThemeContext";
import { I18nProvider } from "../context/I18nContext";
import { ApiError, flushPendingMutations } from "../services/api";
import { onOfflineSynced, refreshPendingCount, initCacheScope } from "../services/offline";
import { AppShell } from "../components/shell";
import { ADMIN_ROUTES, CLINICAL_ROUTES, SIGNED_IN_ROUTES, navRole } from "../constants/navigation";
import { OnboardingTour } from "../components/onboarding-tour";

function AppContent() {
  const { isAuthenticated, isLoading, user } = useAuth();
  const { colors } = useTheme();
  const router = useRouter();
  const segments = useSegments();

  useEffect(() => {
    if (isLoading) return;
    // Group segments such as "(tabs)" are not part of the URL.
    const route = segments.find((s) => !s.startsWith("(")) ?? "";
    const role = navRole(user);

    if (!isAuthenticated && (CLINICAL_ROUTES.includes(route) || SIGNED_IN_ROUTES.includes(route))) {
      router.replace("/login");
      return;
    }
    if (isAuthenticated && CLINICAL_ROUTES.includes(route) && !["clinician", "lab", "admin"].includes(role)) {
      // Students and unverified accounts land on the home screen, which
      // explains what they can do and how verification works.
      router.replace("/");
      return;
    }
    if (ADMIN_ROUTES.includes(route) && role !== "admin") {
      router.replace("/");
      return;
    }
    if (isAuthenticated && (route === "login" || route === "register")) {
      router.replace("/");
    }
  }, [isAuthenticated, segments, isLoading, user]);

  if (isLoading) {
    return (
      <View style={[styles.loading, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <AppShell>
      <Stack screenOptions={{ headerShown: false, contentStyle: { backgroundColor: colors.background } }} />
      <OnboardingTour />
    </AppShell>
  );
}

export default function RootLayout() {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            // Auth failures are handled by the auth flow; retrying just spams 401s
            retry: (failureCount, error) =>
              (error as ApiError)?.status !== 401 && failureCount < 2,
          },
        },
      })
  );

  // Replay offline writes and refresh every cached query after a sync.
  useEffect(() => {
    initCacheScope()
      .then(() => refreshPendingCount().catch(() => undefined))
      .then(() => flushPendingMutations().catch(() => undefined))
      .catch(() => undefined);
    return onOfflineSynced(() => {
      queryClient.invalidateQueries();
    });
  }, [queryClient]);

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <I18nProvider>
          <AuthProvider>
            <AssistantProvider>
              <AppContent />
            </AssistantProvider>
          </AuthProvider>
        </I18nProvider>
      </ThemeProvider>
    </QueryClientProvider>
  );
}

const styles = StyleSheet.create({
  loading: {
    flex: 1,
    justifyContent: "center",
    alignItems: "center",
  },
});