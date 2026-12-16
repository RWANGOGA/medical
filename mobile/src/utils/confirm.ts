import { Alert, Platform } from "react-native";

/**
 * Yes/no confirmation that works everywhere. React Native Web ignores the
 * buttons passed to Alert.alert, so a destructive action guarded by it could
 * never be confirmed on the web app.
 */
export function confirmAction(title: string, message: string, confirmLabel = "OK"): Promise<boolean> {
  if (Platform.OS === "web") {
    return Promise.resolve(typeof window !== "undefined" && window.confirm(`${title}\n\n${message}`));
  }
  return new Promise((resolve) => {
    Alert.alert(title, message, [
      { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
      { text: confirmLabel, style: "destructive", onPress: () => resolve(true) },
    ], { cancelable: true, onDismiss: () => resolve(false) });
  });
}

/** Open only plain web links; anything else (javascript:, data:) is refused. */
export function isSafeUrl(url?: string | null): boolean {
  return !!url && /^https?:\/\/[^\s<>"]+$/i.test(url.trim());
}
