import { useEffect, useMemo, useState } from "react";
import {
  View, Text, StyleSheet, TextInput,
  TouchableOpacity, Alert, ActivityIndicator,
} from "react-native";
import { useLocalSearchParams, useRouter } from "expo-router";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "../services/api";
import { Palette } from "../constants/branding";
import { UGANDA_LAB_SPECIMENS } from "../constants/uganda";
import { useTheme } from "../context/ThemeContext";
import { useAuth } from "../context/AuthContext";
import { Screen } from "../components/screen";
import { Badge, PageHeader } from "../components/ui";

const SIR = ["S", "I", "R"];

// Shown only if the reference list cannot be loaded.
const FALLBACK_DRUGS = ["Ampicillin", "Ceftriaxone", "Piperacillin-tazobactam", "Meropenem", "Vancomycin"];

const ORIGINS = [
  { value: "community", label: "Community" },
  { value: "hospital-onset", label: "Hospital-onset" },
  { value: "healthcare-associated", label: "Healthcare-associated" },
  { value: "unknown", label: "Not recorded" },
];

export default function AddLabResultScreen() {
  const router = useRouter();
  const { user, isAuthenticated, isLoading: authLoading } = useAuth();
  const { colors } = useTheme();
  const styles = useMemo(() => makeStyles(colors), [colors]);
  const queryClient = useQueryClient();

  // Redirect to login if not authenticated
  useEffect(() => {
    if (!authLoading && !isAuthenticated) {
      router.replace("/login");
    }
  }, [authLoading, isAuthenticated]);

  const { data: organisms } = useQuery({
    queryKey: ["organisms"],
    queryFn: api.getOrganismsPublic,
    enabled: isAuthenticated,
  });
  const { data: antibiotics } = useQuery({
    queryKey: ["antibiotics-public"],
    queryFn: api.getAntibioticsPublic,
    enabled: isAuthenticated,
  });

  const drugs = useMemo(() => {
    const names = (antibiotics || [])
      .map((a: any) => a.generic_name)
      .filter((name: any) => typeof name === "string" && name.trim());
    return names.length ? names : FALLBACK_DRUGS;
  }, [antibiotics]);

  // No pre-selected organism or specimen: a default that is silently saved
  // would corrupt the antibiogram.
  const params = useLocalSearchParams<{ patientId?: string; patientName?: string }>();
  const [organismId, setOrganismId] = useState("");
  const [specimen, setSpecimen] = useState("");
  const [patientName, setPatientName] = useState(params.patientName ?? "");
  const [patientId, setPatientId] = useState<number | null>(params.patientId ? Number(params.patientId) : null);
  const [collectionDate, setCollectionDate] = useState(new Date().toISOString().slice(0, 10));
  const { data: patients } = useQuery({ queryKey: ["patients"], queryFn: api.getPatients, enabled: isAuthenticated });
  const patientMatches = useMemo(() => {
    const q = patientName.trim().toLowerCase();
    if (patientId || q.length < 2) return [];
    return (patients ?? []).filter((p: any) => p.name.toLowerCase().includes(q)).slice(0, 5);
  }, [patients, patientName, patientId]);
  const pickPatient = (p: any) => {
    setPatientId(p.id);
    setPatientName(p.name);
    if (p.age) setAge(String(p.age));
    if (p.sex) setSex(p.sex === "Male" ? "M" : p.sex === "Female" ? "F" : p.sex);
    if (p.ward) setUnit(p.ward);
  };
  const [hospital, setHospital] = useState("");
  const [infectionOrigin, setInfectionOrigin] = useState("unknown");
  const [astStandard, setAstStandard] = useState("");
  const [age, setAge] = useState("");
  const [sex, setSex] = useState("");
  const [unit, setUnit] = useState("");
  const [susceptibility, setSusceptibility] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);

  const setSir = (drug: string, val: string) => {
    setSusceptibility((prev) => ({
      ...prev,
      [drug]: prev[drug] === val ? "" : val, // tap again to clear
    }));
  };

  const sirColor = (val: string) =>
    val === "S" ? colors.access : val === "I" ? colors.watch : colors.reserve;

  const invalidateSurveillance = () => {
    queryClient.invalidateQueries({ queryKey: ["antibiogram"] });
    queryClient.invalidateQueries({ queryKey: ["abx-stats"] });
    queryClient.invalidateQueries({ queryKey: ["surveillance-quality"] });
    queryClient.invalidateQueries({ queryKey: ["labresults"] });
    queryClient.invalidateQueries({ queryKey: ["lab-results"] });
    queryClient.invalidateQueries({ queryKey: ["patients"] });
    queryClient.invalidateQueries({ queryKey: ["recent-lab-results"] });
  };

  const handleSubmit = async () => {
    const filled = Object.values(susceptibility).filter(Boolean);
    if (filled.length === 0) {
      Alert.alert("Missing Data", "Select at least one S/I/R result.");
      return;
    }
    if (!organismId) {
      Alert.alert("Missing Data", "Select the organism that was isolated.");
      return;
    }
    if (!specimen) {
      Alert.alert("Missing Data", "Select the specimen type.");
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(collectionDate)) {
      Alert.alert("Check the date", "Enter the collection date as YYYY-MM-DD.");
      return;
    }
    setLoading(true);
    try {
      const saved: any = await api.addLabResult({
        patient_name: patientName,
        patient_id: patientId ?? undefined,
        collection_date: collectionDate,
        organism_id: organismId,
        specimen,
        hospital: hospital || user?.hospital || "",
        susceptibility,
        infection_origin: infectionOrigin,
        ast_standard: astStandard,
        age: age.trim() ? Number(age) : undefined,
        sex,
        unit,
      });
      invalidateSurveillance();
      const title = saved?.is_first_isolate === false ? "Repeat Isolate Saved" : "Result Saved";
      const message =
        saved?.is_first_isolate === false
          ? "This repeat isolate is kept for the patient record but excluded from resistance percentages (WHO GLASS first-isolate rule)."
          : "The antibiogram has been updated.";
      queryClient.invalidateQueries({ queryKey: ["patient-record"] });
      queryClient.invalidateQueries({ queryKey: ["recent-labs"] });
      queryClient.invalidateQueries({ queryKey: ["indicators"] });
      queryClient.invalidateQueries({ queryKey: ["alerts"] });
      Alert.alert(title, message, [{
        text: "OK",
        onPress: () => (patientId ? router.replace(`/patient/${patientId}`) : router.back()),
      }]);
    } catch (e: any) {
      Alert.alert("Error", e.message || "Failed to save lab result.");
    } finally {
      setLoading(false);
    }
  };

  // Show loading state while checking auth
  if (authLoading) {
    return (
      <View style={{ flex: 1, justifyContent: "center", alignItems: "center", backgroundColor: colors.background }}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  return (
    <Screen wide={false} keyboardAvoid>
      <PageHeader back title="Enter lab result" subtitle="Culture and susceptibility. Saved results update the antibiogram and the patient record." />
      <View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Organism</Text>
          <View style={styles.chipRow}>
            {(organisms || []).map((o: any) => (
              <TouchableOpacity
                key={o.id}
                style={[styles.chip, organismId === o.id && styles.chipActive]}
                onPress={() => setOrganismId(o.id)}
              >
                <Text style={[styles.chipText, organismId === o.id && styles.chipTextActive]} numberOfLines={1}>
                  {o.name}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Specimen</Text>
          <View style={styles.chipRow}>
            {UGANDA_LAB_SPECIMENS.map((s) => (
              <TouchableOpacity
                key={s}
                style={[styles.chip, specimen === s && styles.chipActive]}
                onPress={() => setSpecimen(s)}
              >
                <Text style={[styles.chipText, specimen === s && styles.chipTextActive]}>{s}</Text>
              </TouchableOpacity>
            ))}
          </View>
          <Text style={styles.hint}>Blood and CSF are invasive specimens and drive the headline surveillance indicators.</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Patient</Text>
          {patientId ? (
            <View style={{ flexDirection: "row", alignItems: "center", gap: 8 }}>
              <Badge label={`Linked: ${patientName}`} tone="success" icon="link" />
              <Text style={{ color: colors.primary, fontWeight: "600", fontSize: 13 }} onPress={() => { setPatientId(null); setPatientName(""); }}>Change</Text>
            </View>
          ) : (
            <>
              <TextInput style={styles.input} value={patientName} onChangeText={setPatientName} placeholder="Search registered patients by name" placeholderTextColor={colors.subtext} />
              {patientMatches.length ? (
                <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 8 }}>
                  {patientMatches.map((p: any) => (
                    <TouchableOpacity key={p.id} onPress={() => pickPatient(p)}>
                      <Badge label={`${p.name} · ${p.age}y ${p.sex}`} tone="primary" />
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
            </>
          )}
          <Text style={[styles.sectionTitle, { marginTop: 14 }]}>Collection date</Text>
          <TextInput style={styles.input} value={collectionDate} onChangeText={setCollectionDate} placeholder="YYYY-MM-DD" placeholderTextColor={colors.subtext} />
          <TextInput style={[styles.input, { marginTop: 10 }]} value={hospital} onChangeText={setHospital} placeholder="Hospital (defaults to yours)" placeholderTextColor={colors.subtext} />
          <Text style={styles.hint}>Link the result to a registered patient so it appears on their record. Repeat cultures from the same episode are then not counted twice (WHO GLASS).</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Patient demographics (for stratified surveillance)</Text>
          <TextInput
            style={styles.input}
            value={age}
            onChangeText={setAge}
            keyboardType="numeric"
            placeholder="Age in years (optional)"
            placeholderTextColor={colors.subtext}
          />
          <View style={[styles.chipRow, { marginTop: 10 }]}>
            {["M", "F", "Other", ""].map((value) => (
              <TouchableOpacity
                key={value || "unknown"}
                style={[styles.chip, sex === value && styles.chipActive]}
                onPress={() => setSex(value)}
              >
                <Text style={[styles.chipText, sex === value && styles.chipTextActive]}>
                  {value || "Not recorded"}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
          <TextInput
            style={[styles.input, { marginTop: 10 }]}
            value={unit}
            onChangeText={setUnit}
            placeholder="Ward / unit (e.g. ICU, Medical ward)"
            placeholderTextColor={colors.subtext}
          />
          <Text style={styles.hint}>
            GLASS and EARS-Net report resistance by age, sex and care setting. These values are
            inherited from the patient record when available.
          </Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Infection origin</Text>
          <View style={styles.chipRow}>
            {ORIGINS.map((option) => (
              <TouchableOpacity
                key={option.value}
                style={[styles.chip, infectionOrigin === option.value && styles.chipActive]}
                onPress={() => setInfectionOrigin(option.value)}
              >
                <Text style={[styles.chipText, infectionOrigin === option.value && styles.chipTextActive]}>
                  {option.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>AST breakpoint standard</Text>
          <TextInput
            style={styles.input}
            value={astStandard}
            onChangeText={setAstStandard}
            placeholder="e.g. EUCAST 2025 or CLSI M100 Ed34"
            placeholderTextColor={colors.subtext}
          />
          <Text style={styles.hint}>S/I/R depends on the breakpoint standard in use; record it for comparable surveillance.</Text>
        </View>

        <View style={styles.section}>
          <Text style={styles.sectionTitle}>Susceptibility (S / I / R)</Text>
          {drugs.map((drug: string) => (
            <View key={drug} style={styles.sirRow}>
              <Text style={styles.sirDrug}>{drug}</Text>
              <View style={styles.sirButtons}>
                {SIR.map((v) => (
                  <TouchableOpacity
                    key={v}
                    style={[
                      styles.sirBtn,
                      susceptibility[drug] === v && { backgroundColor: sirColor(v), borderColor: sirColor(v) },
                    ]}
                    onPress={() => setSir(drug, v)}
                  >
                    <Text
                      style={[
                        styles.sirBtnText,
                        susceptibility[drug] === v && { color: colors.onPrimary },
                      ]}
                    >
                      {v}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
            </View>
          ))}
          <Text style={styles.hint}>Tap a letter to set it; tap again to clear. Leave untested drugs blank.</Text>
        </View>

        <TouchableOpacity
          style={[styles.submitBtn, loading && styles.submitBtnDisabled]}
          onPress={handleSubmit}
          disabled={loading}
        >
          {loading ? <ActivityIndicator color={colors.onPrimary} /> : <Text style={styles.submitBtnText}>Save Result</Text>}
        </TouchableOpacity>
      </View>

    </Screen>
  );
}

function makeStyles(c: Palette) {
  return StyleSheet.create({
    container: { flex: 1, backgroundColor: c.background },
    column: { maxWidth: 720, width: "100%", alignSelf: "center" },
    header: { marginBottom: 20 },
    title: { fontSize: 22, fontWeight: "800", color: c.text },
    subtitle: { fontSize: 13, color: c.subtext, marginTop: 4 },
    section: { marginBottom: 20 },
    sectionTitle: { fontSize: 13, fontWeight: "700", color: c.text, marginBottom: 10 },
    chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: {
      paddingHorizontal: 16,
      paddingVertical: 12,
      borderRadius: 18,
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      minHeight: 44,
      justifyContent: "center",
    },
    chipActive: { backgroundColor: c.primary, borderColor: c.primary },
    chipText: { fontSize: 14, color: c.text },
    chipTextActive: { color: c.onPrimary, fontWeight: "700" },
    input: {
      backgroundColor: c.surface,
      borderWidth: 1,
      borderColor: c.border,
      borderRadius: 10,
      paddingHorizontal: 16,
      paddingVertical: 14,
      fontSize: 16,
      color: c.text,
      minHeight: 48,
    },
    sirRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 16 },
    sirDrug: { fontSize: 14, fontWeight: "600", color: c.text, flex: 1 },
    sirButtons: { flexDirection: "row", gap: 8 },
    sirBtn: {
      width: 48,
      height: 48,
      borderRadius: 8,
      borderWidth: 1,
      borderColor: c.border,
      backgroundColor: c.surface,
      justifyContent: "center",
      alignItems: "center",
    },
    sirBtnText: { fontSize: 16, fontWeight: "700", color: c.subtext },
    hint: { fontSize: 12, color: c.subtext, marginTop: 6, lineHeight: 17 },
    submitBtn: {
      backgroundColor: c.primary,
      paddingVertical: 18,
      borderRadius: 12,
      alignItems: "center",
      marginTop: 10,
      minHeight: 56,
      justifyContent: "center",
    },
    submitBtnDisabled: { opacity: 0.6 },
    submitBtnText: { color: c.onPrimary, fontSize: 16, fontWeight: "700" },
  });
}
