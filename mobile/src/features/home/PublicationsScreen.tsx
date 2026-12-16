import React, { useMemo, useState } from "react";
import { Alert, Linking, Text, View } from "react-native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import {
  Badge, Button, Card, Chips, EmptyState, ErrorState, Field, Grid, Input, LoadingState, PageHeader,
} from "../../components/ui";
import { formatUgandaDate } from "../../constants/uganda";

const CATEGORIES = ["all", "amr", "stewardship", "guidelines", "research", "case_study"] as const;
const CATEGORY_LABEL: Record<string, string> = {
  all: "All", amr: "AMR", stewardship: "Stewardship", guidelines: "Guidelines", research: "Research", case_study: "Case studies",
};
const TYPES = ["article", "paper", "url", "video", "podcast"] as const;
const TYPE_ICON: Record<string, any> = {
  article: "newspaper-outline", paper: "document-text-outline", url: "link-outline", video: "videocam-outline", podcast: "headset-outline",
};

export function PublicationsScreen() {
  const { colors } = useTheme();
  const { isAuthenticated, isAdmin } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("all");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);
  const [open, setOpen] = useState<number | null>(null);

  const q = useQuery({
    queryKey: ["publications", category],
    queryFn: () => api.getPublications(1, 50, category === "all" ? undefined : category),
    enabled: isAuthenticated,
  });
  const locked = !isAuthenticated || (q.error instanceof ApiError && q.error.status === 401);

  const list = useMemo(() => {
    const s = search.trim().toLowerCase();
    return (q.data?.publications ?? []).filter((p: any) =>
      !s || [p.title, p.description, ...(p.tags ?? [])].some((v: string) => (v ?? "").toLowerCase().includes(s))
    );
  }, [q.data, search]);

  const remove = (p: any) =>
    Alert.alert("Delete publication", `Delete "${p.title}"?`, [
      { text: "Cancel", style: "cancel" },
      { text: "Delete", style: "destructive", onPress: async () => { await api.deletePublication(p.id); qc.invalidateQueries({ queryKey: ["publications"] }); } },
    ]);

  return (
    <Screen>
      <PageHeader
        title="Publications"
        subtitle="Curated AMR research, national guidance and stewardship resources for registered health workers."
        actions={isAdmin && !adding ? <Button label="Add publication" icon="add" onPress={() => setAdding(true)} /> : undefined}
      />

      {locked ? (
        <Card>
          <EmptyState icon="lock-closed-outline" title="Sign in to open the library"
            message="The library is for registered health workers and students."
            action={<Button label="Sign in" onPress={() => router.push("/login")} />} />
        </Card>
      ) : (
        <>
          {adding ? <AddPublication onDone={() => { setAdding(false); qc.invalidateQueries({ queryKey: ["publications"] }); }} onCancel={() => setAdding(false)} /> : null}
          <View style={{ gap: 12, marginBottom: 16 }}>
            <Input value={search} onChangeText={setSearch} placeholder="Search titles, descriptions and tags" accessibilityLabel="Search publications" />
            <Chips options={CATEGORIES} value={category} onChange={setCategory} getLabel={(c) => CATEGORY_LABEL[c]} />
          </View>
          {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState onRetry={() => q.refetch()} /> : list.length === 0 ? (
            <Card>
              <EmptyState icon="library-outline"
                title={search ? "Nothing matches your search" : "No publications yet"}
                message={isAdmin ? "Add guidance documents, papers and links for your clinicians." : "Your administrator has not added any publications yet."}
                action={isAdmin && !adding ? <Button size="sm" label="Add publication" icon="add" onPress={() => setAdding(true)} /> : undefined} />
            </Card>
          ) : (
            <Grid columns={2} phoneColumns={1}>
              {list.map((p: any) => (
                <Card key={p.id} onPress={() => (p.content_url ? Linking.openURL(p.content_url) : setOpen(open === p.id ? null : p.id))}
                  accessibilityLabel={p.title} style={{ minHeight: 130 }}>
                  <View style={{ flexDirection: "row", gap: 10 }}>
                    <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
                      <Ionicons name={TYPE_ICON[p.content_type] ?? "newspaper-outline"} size={18} color={colors.primary} />
                    </View>
                    <View style={{ flex: 1 }}>
                      <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }} numberOfLines={2}>{p.title}</Text>
                      <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>
                        {CATEGORY_LABEL[p.category] ?? (p.category || "General")} · {formatUgandaDate(p.created_at)}{p.author_name ? ` · ${p.author_name}` : ""}
                      </Text>
                    </View>
                    {p.content_url ? <Ionicons name="open-outline" size={16} color={colors.subtext} /> : null}
                  </View>
                  {p.description ? (
                    <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 10 }} numberOfLines={open === p.id ? undefined : 3}>
                      {p.description}
                    </Text>
                  ) : null}
                  <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10, alignItems: "center" }}>
                    {(p.tags ?? []).slice(0, 4).map((t: string) => <Badge key={t} label={t} />)}
                    {isAdmin ? <View style={{ marginLeft: "auto" }}><Button size="sm" variant="ghost" label="Delete" onPress={() => remove(p)} /></View> : null}
                  </View>
                </Card>
              ))}
            </Grid>
          )}
        </>
      )}
    </Screen>
  );
}

function AddPublication({ onDone, onCancel }: { onDone: () => void; onCancel: () => void }) {
  const [title, setTitle] = useState("");
  const [url, setUrl] = useState("");
  const [description, setDescription] = useState("");
  const [tags, setTags] = useState("");
  const [category, setCategory] = useState<string>("guidelines");
  const [type, setType] = useState<(typeof TYPES)[number]>("url");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const save = async () => {
    if (title.trim().length < 3) { setError("Enter a title"); return; }
    if (url && !/^https?:\/\//.test(url.trim())) { setError("Links must start with http:// or https://"); return; }
    setBusy(true);
    try {
      await api.createPublication({
        title: title.trim(), description: description.trim(), content_url: url.trim(), content_type: type, category,
        tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
      });
      onDone();
    } catch (e: any) {
      setError(e?.message ?? "Could not save");
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <Field label="Title" required error={error}><Input value={title} onChangeText={(t) => { setTitle(t); setError(null); }} /></Field>
      <Field label="Link" hint="Official source, e.g. the WHO or Ministry of Health page"><Input value={url} onChangeText={setUrl} autoCapitalize="none" placeholder="https://" /></Field>
      <Field label="Category">
        <Chips options={CATEGORIES.filter((c) => c !== "all")} value={category as any} onChange={setCategory} getLabel={(c) => CATEGORY_LABEL[c]} />
      </Field>
      <Field label="Type"><Chips options={TYPES} value={type} onChange={setType} getLabel={(t) => (t === "url" ? "Link" : t[0].toUpperCase() + t.slice(1))} /></Field>
      <Field label="Summary"><Input value={description} onChangeText={setDescription} multiline /></Field>
      <Field label="Tags" hint="Comma separated"><Input value={tags} onChangeText={setTags} placeholder="ESBL, UTI" /></Field>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label="Publish" icon="checkmark" loading={busy} onPress={save} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </Card>
  );
}
