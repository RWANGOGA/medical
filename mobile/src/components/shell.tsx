/**
 * App shell: the only place navigation is drawn.
 *
 * - Desktop (>= 1024px): fixed left sidebar with grouped destinations,
 *   connection status, language/theme and the account card.
 * - Phone / tablet: compact top bar + bottom tab bar (4 primary items + More).
 */
import React, { ReactNode } from "react";
import { Platform, Pressable, ScrollView, StyleSheet, Text, View } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { usePathname, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { useI18n } from "../context/I18nContext";
import { useAssistant } from "../context/AssistantContext";
import { useOffline } from "../hooks/use-offline";
import { usePwaInstall } from "../hooks/use-pwa-install";
import { useResponsive } from "../utils/responsive";
import { LOCALES, LOCALE_LABEL_KEY } from "../i18n";
import {
  NavItem,
  ROLE_LABEL,
  SECTIONS,
  isActive,
  itemsFor,
  navRole,
  primaryFor,
} from "../constants/navigation";
import { downloadApk } from "../constants/downloads";

/** Routes that render without the phone bottom bar. */
// Full-screen forms have their own action bar at the bottom.
const NO_BOTTOM_BAR = ["/login", "/register", "/chat", "/add-lab-result", "/add-patient", "/record-use", "/cds"];

export function AppShell({ children }: { children: ReactNode }) {
  const { colors } = useTheme();
  const { isDesktopOrLarger } = useResponsive();
  const pathname = usePathname() || "/";
  const path = pathname.replace(/^\/medical/, "") || "/";

  if (isDesktopOrLarger) {
    return (
      <View style={[styles.desktop, { backgroundColor: colors.background }]}>
        <Sidebar pathname={pathname} />
        <View style={styles.main}>{children}</View>
      </View>
    );
  }

  const showBottom = !NO_BOTTOM_BAR.some((r) => path.startsWith(r));
  return (
    <View style={[styles.phone, { backgroundColor: colors.background }]}>
      <MobileTopBar />
      <View style={styles.main}>{children}</View>
      {showBottom ? <BottomNav pathname={pathname} /> : null}
    </View>
  );
}

/* ------------------------------------------------------------------ */

function Brand({ compact }: { compact?: boolean }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push("/")}
      style={styles.brand}
      accessibilityRole="link"
      accessibilityLabel="AMR home"
    >
      <View style={[styles.logo, { backgroundColor: colors.primary }]}>
        <Ionicons name="shield-checkmark" size={compact ? 15 : 17} color={colors.onPrimary} />
      </View>
      <View>
        <Text style={[styles.brandName, { color: colors.text }]}>AMR</Text>
        {!compact ? (
          <Text style={[styles.brandSub, { color: colors.subtext }]}>Antimicrobial Resistance · Uganda</Text>
        ) : null}
      </View>
    </Pressable>
  );
}

function ConnectionPill() {
  const { colors } = useTheme();
  const { online, pending, syncing, syncNow } = useOffline();
  if (online && pending === 0) return null;
  const offline = !online;
  return (
    <Pressable
      onPress={online ? syncNow : undefined}
      accessibilityRole={online ? "button" : undefined}
      accessibilityLabel={offline ? "Offline. Showing saved data." : `Sync ${pending} queued changes`}
      style={[styles.pill, { backgroundColor: offline ? colors.warningSoft : colors.primarySoft }]}
    >
      <Ionicons
        name={offline ? "cloud-offline-outline" : syncing ? "sync" : "cloud-upload-outline"}
        size={13}
        color={offline ? colors.warning : colors.primary}
      />
      <Text style={[styles.pillText, { color: offline ? colors.warning : colors.primary }]}>
        {offline ? (pending ? `Offline · ${pending} queued` : "Offline") : syncing ? "Syncing…" : `Sync ${pending}`}
      </Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Desktop sidebar                                                     */
/* ------------------------------------------------------------------ */

function Sidebar({ pathname }: { pathname: string }) {
  const { colors, setMode, isDark } = useTheme();
  const { user, isAuthenticated, logout } = useAuth();
  const { t, locale, setLocale } = useI18n();
  const { openAssistant } = useAssistant();
  const { canInstall, install, installed } = usePwaInstall();
  const router = useRouter();
  const role = navRole(user);
  const items = itemsFor(role);

  return (
    <View style={[styles.sidebar, { backgroundColor: colors.sidebar, borderRightColor: colors.border }]}>
      <View style={styles.sidebarTop}>
        <Brand />
      </View>
      <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingHorizontal: 12, paddingBottom: 12 }}>
        {SECTIONS.map((section) => {
          const group = items.filter((i) => i.section === section);
          if (!group.length) return null;
          return (
            <View key={section} style={{ marginTop: 14 }}>
              <Text style={[styles.navSection, { color: colors.subtext }]}>{section}</Text>
              {group.map((item) => (
                <SideLink key={item.key} item={item} active={isActive(item, pathname)} label={t(item.i18n ?? "", item.label)} />
              ))}
            </View>
          );
        })}
        {role !== "public" && role !== "pending" ? (
          <Pressable
            onPress={() => openAssistant()}
            style={({ hovered }: any) => [styles.sideLink, hovered && { backgroundColor: colors.surfaceAlt }]}
            accessibilityRole="button"
          >
            <Ionicons name="sparkles-outline" size={18} color={colors.sidebarText} />
            <Text style={[styles.sideLinkText, { color: colors.sidebarText }]}>Clinical assistant</Text>
          </Pressable>
        ) : null}
      </ScrollView>

      <View style={[styles.sidebarFoot, { borderTopColor: colors.border }]}>
        <ConnectionPill />
        <View style={styles.prefRow}>
          {LOCALES.map((l) => (
            <Pressable
              key={l}
              onPress={() => setLocale(l)}
              accessibilityRole="radio"
              accessibilityState={{ selected: locale === l }}
              style={[styles.prefChip, locale === l && { backgroundColor: colors.primarySoft }]}
            >
              <Text style={[styles.prefText, { color: locale === l ? colors.primary : colors.subtext }]}>
                {t(LOCALE_LABEL_KEY[l]).slice(0, 7)}
              </Text>
            </Pressable>
          ))}
          <Pressable
            onPress={() => setMode(isDark ? "light" : "dark")}
            accessibilityRole="button"
            accessibilityLabel={isDark ? "Switch to light theme" : "Switch to dark theme"}
            style={[styles.prefChip, { marginLeft: "auto" }]}
          >
            <Ionicons name={isDark ? "sunny-outline" : "moon-outline"} size={15} color={colors.subtext} />
          </Pressable>
        </View>
        {Platform.OS === "web" && !installed ? (
          <Pressable
            onPress={async () => {
              if (canInstall && (await install()) === "accepted") return;
              downloadApk().catch(() => router.push("/about"));
            }}
            style={styles.installLink}
            accessibilityRole="button"
          >
            <Ionicons name="download-outline" size={15} color={colors.primary} />
            <Text style={[styles.installText, { color: colors.primary }]}>
              {canInstall ? "Install app" : "Get the Android app"}
            </Text>
          </Pressable>
        ) : null}

        {isAuthenticated && user ? (
          <Pressable
            onPress={() => router.push("/profile")}
            style={[styles.userCard, { backgroundColor: colors.surfaceAlt }]}
            accessibilityRole="button"
            accessibilityLabel="Account and settings"
          >
            <View style={[styles.avatar, { backgroundColor: colors.primarySoft }]}>
              <Text style={[styles.avatarText, { color: colors.primary }]}>{initials(user.full_name)}</Text>
            </View>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={[styles.userName, { color: colors.text }]} numberOfLines={1}>{user.full_name}</Text>
              <Text style={[styles.userMeta, { color: colors.subtext }]} numberOfLines={1}>
                {role === "pending" ? "Awaiting verification" : ROLE_LABEL[user.role] ?? user.role}
                {user.hospital ? ` · ${user.hospital}` : ""}
              </Text>
            </View>
            <Pressable onPress={logout} accessibilityRole="button" accessibilityLabel="Sign out" hitSlop={8}>
              <Ionicons name="log-out-outline" size={18} color={colors.subtext} />
            </Pressable>
          </Pressable>
        ) : (
          <View style={{ flexDirection: "row", gap: 8 }}>
            <Pressable
              onPress={() => router.push("/login")}
              style={[styles.authBtn, { backgroundColor: colors.primary }]}
              accessibilityRole="button"
            >
              <Text style={[styles.authBtnText, { color: colors.onPrimary }]}>Sign in</Text>
            </Pressable>
            <Pressable
              onPress={() => router.push("/register")}
              style={[styles.authBtn, { borderWidth: 1, borderColor: colors.border }]}
              accessibilityRole="button"
            >
              <Text style={[styles.authBtnText, { color: colors.text }]}>Register</Text>
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

function SideLink({ item, active, label }: { item: NavItem; active: boolean; label: string }) {
  const { colors } = useTheme();
  const router = useRouter();
  return (
    <Pressable
      onPress={() => router.push(item.route as any)}
      accessibilityRole="link"
      accessibilityState={{ selected: active }}
      style={({ hovered }: any) => [
        styles.sideLink,
        active ? { backgroundColor: colors.sidebarActive } : hovered ? { backgroundColor: colors.surfaceAlt } : null,
      ]}
    >
      <Ionicons
        name={(active ? item.icon.replace("-outline", "") : item.icon) as any}
        size={18}
        color={active ? colors.primary : colors.sidebarText}
      />
      <Text style={[styles.sideLinkText, { color: active ? colors.primary : colors.sidebarText }, active && { fontWeight: "700" }]}>
        {label}
      </Text>
    </Pressable>
  );
}

/* ------------------------------------------------------------------ */
/* Phone chrome                                                        */
/* ------------------------------------------------------------------ */

function MobileTopBar() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, isAuthenticated } = useAuth();
  const { openAssistant } = useAssistant();
  const router = useRouter();
  const role = navRole(user);
  return (
    <View style={[styles.topBar, { paddingTop: insets.top + 8, backgroundColor: colors.surface, borderBottomColor: colors.border }]}>
      <Brand compact />
      <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
        <ConnectionPill />
        {role !== "public" && role !== "pending" ? (
          <Pressable
            onPress={() => openAssistant()}
            style={[styles.iconBtn, { backgroundColor: colors.primarySoft }]}
            accessibilityRole="button"
            accessibilityLabel="Open clinical assistant"
          >
            <Ionicons name="sparkles" size={17} color={colors.primary} />
          </Pressable>
        ) : null}
        {!isAuthenticated ? (
          <Pressable
            onPress={() => router.push("/login")}
            style={[styles.signInBtn, { backgroundColor: colors.primary }]}
            accessibilityRole="button"
          >
            <Text style={[styles.authBtnText, { color: colors.onPrimary }]}>Sign in</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function BottomNav({ pathname }: { pathname: string }) {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const { user } = useAuth();
  const { t } = useI18n();
  const router = useRouter();
  const role = navRole(user);
  const items = primaryFor(role);
  const anyActive = items.some((i) => isActive(i, pathname));
  const moreActive = !anyActive;

  return (
    <View
      style={[styles.bottom, { paddingBottom: Math.max(insets.bottom, 6), backgroundColor: colors.surface, borderTopColor: colors.border }]}
      accessibilityRole="tablist"
    >
      {items.map((item) => {
        const active = isActive(item, pathname);
        return (
          <BottomTab
            key={item.key}
            icon={item.icon}
            label={t(item.i18n ?? "", item.label)}
            active={active}
            onPress={() => router.push(item.route as any)}
          />
        );
      })}
      <BottomTab icon="grid-outline" label="More" active={moreActive} onPress={() => router.push("/profile")} />
    </View>
  );
}

function BottomTab({ icon, label, active, onPress }: { icon: any; label: string; active: boolean; onPress: () => void }) {
  const { colors } = useTheme();
  return (
    <Pressable
      onPress={onPress}
      style={styles.tab}
      accessibilityRole="tab"
      accessibilityState={{ selected: active }}
      accessibilityLabel={label}
    >
      <Ionicons name={active ? icon.replace("-outline", "") : icon} size={22} color={active ? colors.primary : colors.subtext} />
      <Text style={[styles.tabText, { color: active ? colors.primary : colors.subtext }]} numberOfLines={1}>
        {label}
      </Text>
    </Pressable>
  );
}

export function initials(name?: string) {
  return (name || "?")
    .replace(/^(dr|dr\.)\s+/i, "")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((p) => p[0]?.toUpperCase())
    .join("");
}

const styles = StyleSheet.create({
  desktop: { flex: 1, flexDirection: "row" },
  phone: { flex: 1 },
  main: { flex: 1, minWidth: 0 },

  sidebar: { width: 252, borderRightWidth: 1 },
  sidebarTop: { paddingHorizontal: 16, paddingTop: 18, paddingBottom: 6 },
  brand: { flexDirection: "row", alignItems: "center", gap: 10 },
  logo: { width: 32, height: 32, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  brandName: { fontSize: 16, fontWeight: "800", letterSpacing: -0.2 },
  brandSub: { fontSize: 11, marginTop: 1 },
  navSection: { fontSize: 11, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", paddingHorizontal: 10, marginBottom: 4 },
  sideLink: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 10, paddingVertical: 8, borderRadius: 8, marginVertical: 1 },
  sideLinkText: { fontSize: 14, fontWeight: "500" },
  sidebarFoot: { borderTopWidth: 1, padding: 12, gap: 10 },
  prefRow: { flexDirection: "row", alignItems: "center", gap: 4 },
  prefChip: { paddingHorizontal: 8, paddingVertical: 5, borderRadius: 6 },
  prefText: { fontSize: 12, fontWeight: "600" },
  installLink: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 4 },
  installText: { fontSize: 13, fontWeight: "600" },
  userCard: { flexDirection: "row", alignItems: "center", gap: 10, padding: 10, borderRadius: 10 },
  avatar: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
  avatarText: { fontSize: 13, fontWeight: "800" },
  userName: { fontSize: 13, fontWeight: "700" },
  userMeta: { fontSize: 11, marginTop: 1 },
  authBtn: { flex: 1, height: 36, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  authBtnText: { fontSize: 13, fontWeight: "700" },

  pill: { flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 9, paddingVertical: 5, borderRadius: 999, alignSelf: "flex-start" },
  pillText: { fontSize: 12, fontWeight: "700" },

  topBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 16, paddingBottom: 10, borderBottomWidth: 1 },
  iconBtn: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  signInBtn: { paddingHorizontal: 14, height: 34, borderRadius: 8, alignItems: "center", justifyContent: "center" },

  bottom: { flexDirection: "row", borderTopWidth: 1, paddingTop: 6 },
  tab: { flex: 1, alignItems: "center", gap: 2, paddingVertical: 2 },
  tabText: { fontSize: 11, fontWeight: "600" },
});
