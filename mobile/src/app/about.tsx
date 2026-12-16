import { Text, View } from "react-native";
import { useTheme } from "../context/ThemeContext";
import { useOffline } from "../hooks/use-offline";
import { AppVersion } from "../constants/app-info";
import { Screen } from "../components/screen";
import { Badge, Callout, Card, KeyValue, PageHeader, Section } from "../components/ui";

const STANDARDS = [
  ["WHO GLASS", "First-isolate rule, resistance indicators and data-quality measures"],
  ["WHO AWaRe", "Access / Watch / Reserve antibiotic grouping and the ≥60% Access target"],
  ["WHO ATC/DDD", "Defined daily doses for antibiotic consumption (GLASS-AMC)"],
  ["CLSI M39", "Antibiogram method; groups with fewer than 30 isolates are flagged"],
  ["EARS-Net / WHONET", "Stratification by age, sex, ward and infection origin"],
  ["Uganda Clinical Guidelines 2023", "First-line therapy shown in guidelines and decision support"],
];

export default function AboutScreen() {
  const { colors } = useTheme();
  const { online, pending } = useOffline();
  const p = (t: string) => <Text style={{ color: colors.text, fontSize: 14, lineHeight: 21, marginBottom: 8 }}>{t}</Text>;
  return (
    <Screen wide={false}>
      <PageHeader back title="About Steward AMR" subtitle={`Version ${AppVersion}`} />

      <Section title="What it is">
        <Card>
          {p("Steward AMR helps Ugandan hospitals track antimicrobial resistance and use antibiotics well. Clinicians record patients, cultures and antibiotic courses. The app turns those records into a facility antibiogram, resistance alerts and stewardship reports.")}
          {p("It works offline. Data you open is saved on the device, and changes you make offline are sent when the connection returns.")}
        </Card>
      </Section>

      <Section title="Where the numbers come from">
        <Card>
          {p("Resistance percentages, trends and alerts are calculated only from laboratory results recorded in Steward AMR. Repeat cultures from the same episode are excluded (WHO GLASS first-isolate rule). Every figure is shown with the number of isolates behind it.")}
          {p("Where an organism page shows a 'global estimate', that is published reference data, clearly labelled, not your hospital's data.")}
        </Card>
      </Section>

      <Section title="Standards">
        <Card padded={false}>
          {STANDARDS.map(([name, what]) => (
            <View key={name} style={{ padding: 14, borderBottomWidth: 1, borderBottomColor: colors.border, gap: 4 }}>
              <Badge label={name} tone="primary" />
              <Text style={{ color: colors.subtext, fontSize: 13 }}>{what}</Text>
            </View>
          ))}
        </Card>
      </Section>

      <Section title="Clinical safety">
        <Callout tone="warning" title="Decision support, not a prescription">
          Recommendations support clinical judgement. Always check the patient, the current Uganda Clinical Guidelines, local formulary and your facility antibiogram before prescribing.
        </Callout>
      </Section>

      <Section title="This device">
        <Card>
          <KeyValue label="Connection" value={online ? "Online" : "Offline"} tone={online ? "success" : "warning"} />
          <KeyValue label="Changes waiting to sync" value={String(pending)} />
          <KeyValue label="App version" value={AppVersion} />
        </Card>
      </Section>
    </Screen>
  );
}
