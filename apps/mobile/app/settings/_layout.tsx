import { Stack } from "expo-router";
import { usePalette } from "../../src/theme/colors";

export default function SettingsStackLayout() {
  const palette = usePalette();
  return (
    <Stack
      screenOptions={{
        headerShown: false,
        contentStyle: { backgroundColor: palette.bgGrouped },
        animation: "slide_from_right",
      }}
    >
      <Stack.Screen name="index" />
      <Stack.Screen name="profile" />
      <Stack.Screen name="week-start" />
      <Stack.Screen name="language" />
      <Stack.Screen name="badge" />
      <Stack.Screen name="auto-purge" />
      <Stack.Screen name="backups" />
      <Stack.Screen name="agent-bridge" />
    </Stack>
  );
}
