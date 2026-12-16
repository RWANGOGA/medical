import React, { useState } from "react";
import { Linking, Text, View } from "react-native";
import { useInfiniteQuery, useQueryClient } from "@tanstack/react-query";
import { useRouter } from "expo-router";
import { Ionicons } from "@expo/vector-icons";
import { api, ApiError } from "../../services/api";
import { useAuth } from "../../context/AuthContext";
import { useTheme } from "../../context/ThemeContext";
import { Screen } from "../../components/screen";
import { Select } from "../../components/select";
import { TabBar } from "../../components/tabs";
import {
  Badge, Button, Callout, Card, Chips, EmptyState, ErrorState, Field, Grid, Input, LoadingState, PageHeader,
} from "../../components/ui";
import { formatUgandaDate } from "../../constants/uganda";
import { confirmAction, isSafeUrl } from "../../utils/confirm";
import { useDebounced } from "../../utils/useDebounced";

const CATEGORIES = ["all", "amr", "stewardship", "guidelines", "research", "case_study"] as const;
type Category = (typeof CATEGORIES)[number];
const CATEGORY_LABEL: Record<string, string> = {
  all: "All", amr: "AMR", stewardship: "Stewardship", guidelines: "Guidelines", research: "Research", case_study: "Case studies",
};
const TYPES = ["url", "article", "paper", "video", "podcast"] as const;
const TYPE_LABEL: Record<string, string> = { url: "Link", article: "Article", paper: "Paper", video: "Video", podcast: "Podcast" };
const TYPE_ICON: Record<string, any> = {
  article: "newspaper-outline", paper: "document-text-outline", url: "link-outline", video: "videocam-outline", podcast: "headset-outline",
};
const SORTS = [
  { value: "newest", label: "Newest first" },
  { value: "popular", label: "Most read" },
  { value: "title", label: "Title A–Z" },
  { value: "oldest", label: "Oldest first" },
];
const PAGE = 12;

export function PublicationsScreen() {
  const { colors } = useTheme();
  const { isAuthenticated, isAdmin } = useAuth();
  const router = useRouter();
  const qc = useQueryClient();
  const [category, setCategory] = useState<Category>("all");
  const [type, setType] = useState("any");
  const [sort, setSort] = useState("newest");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<any | null>(null); // {} = new
  const [notice, setNotice] = useState<string | null>(null);
  const term = useDebounced(search, 350);

  const q = useInfiniteQuery({
    queryKey: ["publications", category, type, sort, term, isAdmin],
    queryFn: ({ pageParam }) => api.getPublications({
      page: pageParam, limit: PAGE, category: category === "all" ? undefined : category,
      type: type === "any" ? undefined : type, sort, search: term, drafts: isAdmin,
    }),
    initialPageParam: 1,
    getNextPageParam: (last: any) => (last.has_more ? last.page + 1 : undefined),
    enabled: isAuthenticated,
  });
  const locked = !isAuthenticated || (q.error instanceof ApiError && q.error.status === 401);
  const list: any[] = q.data?.pages.flatMap((p: any) => p.publications) ?? [];
  const total: number | undefined = q.data?.pages[0]?.total;
  const refresh = () => qc.invalidateQueries({ queryKey: ["publications"] });

  const open = async (p: any) => {
    if (!isSafeUrl(p.content_url)) return;
    api.openPublication(p.id).catch(() => undefined);
    await Linking.openURL(p.content_url.trim());
  };
  const remove = async (p: any) => {
    if (!(await confirmAction("Delete publication", `Delete “${p.title}”? This cannot be undone.`, "Delete"))) return;
    try { await api.deletePublication(p.id); setNotice(`Deleted “${p.title}”.`); refresh(); }
    catch (e: any) { setNotice(e?.message ?? "Could not delete."); }
  };
  const togglePublished = async (p: any) => {
    try { await api.updatePublication(p.id, { is_published: !p.is_published }); refresh(); }
    catch (e: any) { setNotice(e?.message ?? "Could not update."); }
  };

  return (
    <Screen>
      <PageHeader
        title="Publications"
        subtitle="AMR research, national guidance and stewardship resources chosen by your administrators."
        actions={isAdmin && !editing ? <Button label="Add publication" icon="add" onPress={() => setEditing({})} /> : undefined}
      />

      {locked ? (
        <Card>
          <EmptyState icon="lock-closed-outline" title="Sign in to open the library"
            message="The library is for registered health workers and students."
            action={<Button label="Sign in" onPress={() => router.push("/login")} />} />
        </Card>
      ) : (
        <>
          {editing ? (
            <PublicationForm initial={editing} onDone={(msg) => { setEditing(null); setNotice(msg); refresh(); }} onCancel={() => setEditing(null)} />
          ) : null}
          {notice ? <View style={{ marginBottom: 12 }}><Callout tone="info">{notice}</Callout></View> : null}

          <TabBar<Category>
            value={category}
            onChange={setCategory}
            tabs={CATEGORIES.map((c) => ({ key: c, label: CATEGORY_LABEL[c], count: c === category ? total : undefined }))}
          />
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 12, marginBottom: 16 }}>
            <View style={{ flexGrow: 2, flexBasis: 260 }}>
              <Input value={search} onChangeText={setSearch} placeholder="Search titles, summaries, authors and tags" accessibilityLabel="Search publications" />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 150 }}>
              <Select value={type} onChange={setType} title="Type" accessibilityLabel="Type"
                options={[{ value: "any", label: "All types" }, ...TYPES.map((t) => ({ value: t, label: TYPE_LABEL[t] }))]} />
            </View>
            <View style={{ flexGrow: 1, flexBasis: 150 }}>
              <Select value={sort} onChange={setSort} options={SORTS} title="Sort" accessibilityLabel="Sort" />
            </View>
          </View>

          {q.isLoading ? <LoadingState /> : q.isError ? <ErrorState onRetry={() => q.refetch()} /> : list.length === 0 ? (
            <Card>
              <EmptyState icon="library-outline"
                title={term || type !== "any" || category !== "all" ? "Nothing matches these filters" : "No publications yet"}
                message={isAdmin ? "Add guidance documents, papers and links for your clinicians." : "Your administrator has not added anything here yet."}
                action={isAdmin && !editing ? <Button size="sm" label="Add publication" icon="add" onPress={() => setEditing({})} /> : undefined} />
            </Card>
          ) : (
            <>
              <Grid columns={2} phoneColumns={1}>
                {list.map((p) => (
                  <Card key={p.id} style={{ minHeight: 140 }}>
                    <View style={{ flexDirection: "row", gap: 10 }}>
                      <View style={{ width: 36, height: 36, borderRadius: 9, backgroundColor: colors.primarySoft, alignItems: "center", justifyContent: "center" }}>
                        <Ionicons name={TYPE_ICON[p.content_type] ?? "newspaper-outline"} size={18} color={colors.primary} />
                      </View>
                      <View style={{ flex: 1 }}>
                        <Text style={{ color: colors.text, fontSize: 15, fontWeight: "700" }} numberOfLines={2}>{p.title}</Text>
                        <Text style={{ color: colors.subtext, fontSize: 12, marginTop: 2 }}>
                          {[CATEGORY_LABEL[p.category] ?? "General", TYPE_LABEL[p.content_type], formatUgandaDate(p.created_at), p.author_name].filter(Boolean).join(" · ")}
                        </Text>
                      </View>
                      {!p.is_published ? <Badge label="Draft" tone="warning" /> : null}
                    </View>
                    {p.description ? <Text style={{ color: colors.text, fontSize: 13, lineHeight: 19, marginTop: 10 }} numberOfLines={4}>{p.description}</Text> : null}
                    {(p.tags ?? []).length ? (
                      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
                        {p.tags.slice(0, 5).map((t: string) => <Badge key={t} label={t} />)}
                      </View>
                    ) : null}
                    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 12, alignItems: "center" }}>
                      {isSafeUrl(p.content_url) ? <Button size="sm" icon="open-outline" label="Open" onPress={() => open(p)} />
                        : <Text style={{ color: colors.subtext, fontSize: 12 }}>No link</Text>}
                      <Text style={{ color: colors.subtext, fontSize: 12 }}>{p.view_count} reader{p.view_count === 1 ? "" : "s"}</Text>
                      {isAdmin ? (
                        <View style={{ flexDirection: "row", gap: 4, marginLeft: "auto" }}>
                          <Button size="sm" variant="ghost" label="Edit" onPress={() => setEditing(p)} />
                          <Button size="sm" variant="ghost" label={p.is_published ? "Unpublish" : "Publish"} onPress={() => togglePublished(p)} />
                          <Button size="sm" variant="ghost" label="Delete" onPress={() => remove(p)} />
                        </View>
                      ) : null}
                    </View>
                  </Card>
                ))}
              </Grid>
              <View style={{ alignItems: "center", marginTop: 16, gap: 6 }}>
                <Text style={{ color: colors.subtext, fontSize: 12 }}>Showing {list.length} of {total}</Text>
                {q.hasNextPage ? <Button variant="secondary" label="Load more" loading={q.isFetchingNextPage} onPress={() => q.fetchNextPage()} /> : null}
              </View>
            </>
          )}
        </>
      )}
    </Screen>
  );
}

function PublicationForm({ initial, onDone, onCancel }: { initial: any; onDone: (msg: string) => void; onCancel: () => void }) {
  const { colors } = useTheme();
  const editing = !!initial?.id;
  const [title, setTitle] = useState<string>(initial.title ?? "");
  const [url, setUrl] = useState<string>(initial.content_url ?? "");
  const [description, setDescription] = useState<string>(initial.description ?? "");
  const [tags, setTags] = useState<string>((initial.tags ?? []).join(", "));
  const [category, setCategory] = useState<string>(initial.category || "guidelines");
  const [type, setType] = useState<string>(initial.content_type || "url");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  const save = async () => {
    const e: Record<string, string> = {};
    if (title.trim().length < 3) e.title = "Enter a title (at least 3 characters)";
    if (url.trim() && !isSafeUrl(url)) e.url = "Use a full web address starting with https://";
    if (type === "url" && !url.trim()) e.url = "A link item needs a web address";
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    const payload = {
      title: title.trim(), description: description.trim(), content_url: url.trim(), content_type: type, category,
      tags: tags.split(",").map((t) => t.trim()).filter(Boolean),
    };
    try {
      if (editing) await api.updatePublication(initial.id, payload);
      else await api.createPublication(payload);
      onDone(editing ? "Publication updated." : "Publication added.");
    } catch (err: any) {
      setErrors({ form: err?.message ?? "Could not save" });
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ marginBottom: 16 }}>
      <Text style={{ fontSize: 16, fontWeight: "700", marginBottom: 12, color: colors.text }}>{editing ? "Edit publication" : "New publication"}</Text>
      {errors.form ? <View style={{ marginBottom: 12 }}><Callout tone="danger">{errors.form}</Callout></View> : null}
      <Field label="Title" required error={errors.title}><Input value={title} onChangeText={setTitle} maxLength={200} /></Field>
      <Grid columns={2} phoneColumns={1}>
        <Field label="Category">
          <Select value={category} onChange={setCategory} title="Category"
            options={CATEGORIES.filter((c) => c !== "all").map((c) => ({ value: c, label: CATEGORY_LABEL[c] }))} />
        </Field>
        <Field label="Type">
          <Chips options={TYPES} value={type as any} onChange={setType} getLabel={(t) => TYPE_LABEL[t]} />
        </Field>
      </Grid>
      <Field label="Link" error={errors.url} hint="Official source, e.g. a WHO or Ministry of Health page">
        <Input value={url} onChangeText={setUrl} autoCapitalize="none" keyboardType="url" placeholder="https://" maxLength={500} />
      </Field>
      <Field label="Summary" hint="Two or three sentences on why it matters"><Input value={description} onChangeText={setDescription} multiline maxLength={2000} /></Field>
      <Field label="Tags" hint="Comma separated, up to 10"><Input value={tags} onChangeText={setTags} placeholder="ESBL, UTI" /></Field>
      <View style={{ flexDirection: "row", gap: 8 }}>
        <Button label={editing ? "Save changes" : "Publish"} icon="checkmark" loading={busy} onPress={save} />
        <Button label="Cancel" variant="secondary" onPress={onCancel} />
      </View>
    </Card>
  );
}
