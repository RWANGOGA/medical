/**
 * Clinical assistant: a side panel on desktop, a bottom sheet on phones.
 *
 * The conversation belongs to the signed-in user and is cleared when the user
 * changes or signs out, so the next person on a shared ward computer never
 * sees it. Only the latest turns are sent, and the server removes patient
 * identifiers before anything reaches the AI provider.
 */
import React, { createContext, useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  ActivityIndicator, KeyboardAvoidingView, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View,
} from "react-native";
import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import { api } from "../services/api";
import { Palette } from "../constants/branding";
import { useTheme } from "./ThemeContext";
import { useAuth } from "./AuthContext";
import { useResponsive } from "../utils/responsive";

type Msg = { role: "user" | "assistant"; text: string; sources?: string[]; redacted?: boolean; error?: boolean };
type Ctx = { openAssistant: (prompt?: string) => void };
const AssistantContext = createContext<Ctx | undefined>(undefined);

const SUGGESTIONS = [
  "Which antibiotics are reliable for E. coli here?",
  "Empirical treatment for adult pneumonia in Uganda",
  "Penicillin allergy: is ceftriaxone safe?",
  "How do I adjust gentamicin for kidney impairment?",
];
const SEND_LAST = 12;

export function useAssistant() {
  const ctx = useContext(AssistantContext);
  if (!ctx) throw new Error("useAssistant must be used within AssistantProvider");
  return ctx;
}

export function AssistantProvider({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const value = useMemo<Ctx>(() => ({ openAssistant: (prompt?: string) => { if (typeof prompt === "string") setDraft(prompt); setOpen(true); } }), []);
  return (
    <AssistantContext.Provider value={value}>
      {children}
      <AssistantPanel open={open} onClose={() => setOpen(false)} draft={draft} clearDraft={() => setDraft("")} />
    </AssistantContext.Provider>
  );
}

const sanitize = (t: string) =>
  t.replace(/\*\*(.+?)\*\*/g, "$1").replace(/(^|\n)#{1,6}\s+/g, "$1").replace(/\*\*/g, "")
    .replace(/`([^`]*)`/g, "$1").replace(/[ \t]{2,}\n/g, "\n").trim();

function AssistantPanel({ open, onClose, draft, clearDraft }: { open: boolean; onClose: () => void; draft: string; clearDraft: () => void }) {
  const { colors } = useTheme();
  const { user } = useAuth();
  const { isDesktopOrLarger } = useResponsive();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const [byUser, setByUser] = useState<{ owner: number | null; messages: Msg[] }>({ owner: null, messages: [] });
  const [input, setInput] = useState("");
  const [loading, setLoading] = useState(false);
  const scrollRef = useRef<ScrollView>(null);

  // A different (or no) user means a fresh conversation.
  const owner = user?.id ?? null;
  const messages = byUser.owner === owner ? byUser.messages : [];
  const setMessages = (fn: (m: Msg[]) => Msg[]) => setByUser((s) => ({ owner, messages: fn(s.owner === owner ? s.messages : []) }));
  const shown = open && !!user;

  useEffect(() => {
    if (shown) scrollRef.current?.scrollToEnd({ animated: true });
  }, [messages.length, loading, shown]);

  const text = input || draft;

  const send = async (override?: string) => {
    const q = (override ?? text).trim();
    if (!q || loading) return;
    const next: Msg[] = [...messages, { role: "user", text: q }];
    setMessages(() => next);
    setInput(""); clearDraft();
    setLoading(true);
    try {
      const history = next.filter((m) => !m.error).slice(-SEND_LAST).map((m) => ({ role: m.role, content: m.text }));
      const res = await api.sendAssistantMessage(history);
      setMessages((cur) => [...cur, { role: "assistant", text: sanitize(res.reply), sources: res.sources, redacted: res.redacted }]);
    } catch (e: any) {
      setMessages((cur) => [...cur, { role: "assistant", text: e?.message ?? "The assistant is unavailable. Please try again.", error: true }]);
    } finally {
      setLoading(false);
    }
  };

  const panel = (
    <View style={[styles.panel, isDesktopOrLarger ? styles.panelSide : styles.panelSheet]}>
      <View style={styles.header}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 8, flex: 1 }}>
          <View style={styles.headIcon}><Ionicons name="sparkles" size={15} color={colors.primary} /></View>
          <View>
            <Text style={styles.title}>Clinical assistant</Text>
            <Text style={styles.subtitle}>Uses your hospital&apos;s antibiogram and UCG 2023</Text>
          </View>
        </View>
        {messages.length ? (
          <Pressable onPress={() => setMessages(() => [])} accessibilityLabel="Start a new conversation" style={styles.iconBtn}>
            <Ionicons name="create-outline" size={18} color={colors.subtext} />
          </Pressable>
        ) : null}
        <Pressable onPress={onClose} accessibilityLabel="Close assistant" style={styles.iconBtn}>
          <Ionicons name="close" size={20} color={colors.subtext} />
        </Pressable>
      </View>

      <ScrollView ref={scrollRef} style={{ flex: 1, backgroundColor: colors.background }} contentContainerStyle={{ gap: 10, padding: 14 }}>
        {!messages.length ? (
          <View style={{ gap: 10 }}>
            <Text style={styles.intro}>Ask about resistance, antibiotic choice, dosing or drug safety. Answers draw on your hospital&apos;s culture results and the Uganda Clinical Guidelines held in the app.</Text>
            {SUGGESTIONS.map((s) => (
              <Pressable key={s} onPress={() => send(s)} style={styles.suggestion} accessibilityRole="button">
                <Ionicons name="chatbubble-ellipses-outline" size={15} color={colors.primary} />
                <Text style={{ color: colors.text, fontSize: 13, flex: 1 }}>{s}</Text>
              </Pressable>
            ))}
          </View>
        ) : null}
        {messages.map((m, i) => (
          <View key={i} style={{ alignItems: m.role === "user" ? "flex-end" : "flex-start" }}>
            <View style={[styles.bubble, m.role === "user" ? styles.bubbleUser : m.error ? styles.bubbleError : styles.bubbleBot]}>
              <Text selectable style={m.role === "user" ? styles.userText : styles.botText}>{m.text}</Text>
            </View>
            {m.role === "assistant" && !m.error ? (
              <View style={styles.meta}>
                {m.redacted ? <Text style={styles.metaText}>Patient identifiers were removed before sending.</Text> : null}
                {m.sources?.length ? <Text style={styles.metaText}>Based on: {m.sources.join(" · ")}</Text> : null}
                <Pressable onPress={() => Clipboard.setStringAsync(m.text)} accessibilityLabel="Copy answer" hitSlop={6}>
                  <Text style={[styles.metaText, { color: colors.primary, fontWeight: "600" }]}>Copy</Text>
                </Pressable>
              </View>
            ) : null}
          </View>
        ))}
        {loading ? (
          <View style={[styles.bubble, styles.bubbleBot, { flexDirection: "row", gap: 8, alignItems: "center" }]}>
            <ActivityIndicator size="small" color={colors.primary} /><Text style={styles.botText}>Checking your data…</Text>
          </View>
        ) : null}
      </ScrollView>

      <View style={styles.inputWrap}>
        <View style={styles.inputRow}>
          <TextInput
            style={styles.input}
            value={text}
            onChangeText={(t) => { setInput(t); if (draft) clearDraft(); }}
            placeholder="Ask about resistance, dosing, safety…"
            placeholderTextColor={colors.subtext}
            onSubmitEditing={() => send()}
            multiline
            maxLength={4000}
            accessibilityLabel="Question for the assistant"
          />
          <Pressable style={[styles.sendBtn, (!text.trim() || loading) && { opacity: 0.5 }]} onPress={() => send()} disabled={!text.trim() || loading} accessibilityLabel="Send">
            {loading ? <ActivityIndicator size="small" color={colors.onPrimary} /> : <Ionicons name="arrow-up" size={18} color={colors.onPrimary} />}
          </Pressable>
        </View>
        <Text style={styles.footnote}>Do not type patient names or numbers. AI answers can be wrong: check them against the patient and the guideline.</Text>
      </View>
    </View>
  );

  return (
    <Modal visible={shown} transparent animationType={isDesktopOrLarger ? "fade" : "slide"} onRequestClose={onClose}>
      <KeyboardAvoidingView style={{ flex: 1 }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
        <Pressable style={styles.backdrop} onPress={onClose} accessibilityLabel="Close assistant" />
        {panel}
      </KeyboardAvoidingView>
    </Modal>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    backdrop: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.35)" },
    panel: { position: "absolute", backgroundColor: c.surface, overflow: "hidden" },
    panelSheet: { left: 0, right: 0, bottom: 0, height: "86%", borderTopLeftRadius: 22, borderTopRightRadius: 22 },
    panelSide: { top: 0, right: 0, bottom: 0, width: 460, borderLeftWidth: 1, borderLeftColor: c.border },
    header: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 14, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: c.border },
    headIcon: { width: 30, height: 30, borderRadius: 15, backgroundColor: c.primarySoft, alignItems: "center", justifyContent: "center" },
    title: { fontSize: 15, fontWeight: "700", color: c.text },
    subtitle: { fontSize: 11, color: c.subtext },
    iconBtn: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center" },
    intro: { color: c.subtext, fontSize: 13, lineHeight: 19 },
    suggestion: { flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: c.border, backgroundColor: c.surface, borderRadius: 12, padding: 12 },
    bubble: { maxWidth: "88%", borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10 },
    bubbleUser: { backgroundColor: c.primary, borderBottomRightRadius: 4 },
    bubbleBot: { backgroundColor: c.surface, borderBottomLeftRadius: 4, borderWidth: 1, borderColor: c.border },
    bubbleError: { backgroundColor: c.dangerSoft, borderBottomLeftRadius: 4 },
    userText: { color: c.onPrimary, fontSize: 14, lineHeight: 20 },
    botText: { color: c.text, fontSize: 14, lineHeight: 21 },
    meta: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginTop: 4, maxWidth: "88%" },
    metaText: { fontSize: 11, color: c.subtext },
    inputWrap: { borderTopWidth: 1, borderTopColor: c.border, backgroundColor: c.surface, padding: 12, gap: 6 },
    inputRow: { flexDirection: "row", alignItems: "flex-end", gap: 8 },
    input: { flex: 1, minHeight: 42, maxHeight: 120, backgroundColor: c.background, borderRadius: 21, paddingHorizontal: 16, paddingVertical: 10, fontSize: 14, color: c.text, borderWidth: 1, borderColor: c.border },
    sendBtn: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.primary, justifyContent: "center", alignItems: "center" },
    footnote: { fontSize: 11, color: c.subtext },
  });
}
