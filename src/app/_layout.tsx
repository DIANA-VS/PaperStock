import {
  Poppins_400Regular,
  Poppins_500Medium,
  Poppins_600SemiBold,
  Poppins_700Bold,
  useFonts,
} from "@expo-google-fonts/poppins";
import { Stack } from "expo-router";
import * as SplashScreen from "expo-splash-screen";
import { useEffect } from "react";
import { Alert, Platform } from "react-native";
import { AuthProvider } from "../context/AuthContext";
import { InventoryProvider } from "../context/InventoryContext";

// En el navegador (web) Alert.alert no muestra nada, y por eso botones como
// "Guardar" parecían no hacer nada. Aquí lo reemplazamos por alert/confirm
// del navegador; en el celular (Expo Go) se sigue usando el Alert normal.
if (Platform.OS === "web") {
  (Alert as any).alert = (title: string, message?: string, buttons?: any[]) => {
    const g: any = globalThis;
    const text = message ? `${title}\n\n${message}` : title;
    if (!buttons || buttons.length <= 1) {
      g.alert(text);
      buttons?.[0]?.onPress?.();
      return;
    }
    const accepted = g.confirm(text);
    const cancel = buttons.find((b) => b.style === "cancel");
    const action = buttons.find((b) => b.style !== "cancel");
    if (accepted) action?.onPress?.();
    else cancel?.onPress?.();
  };
}

SplashScreen.preventAutoHideAsync().catch(() => {});

export default function RootLayout() {
  const [fontsLoaded] = useFonts({
    Poppins_400Regular,
    Poppins_500Medium,
    Poppins_600SemiBold,
    Poppins_700Bold,
  });

  useEffect(() => {
    if (fontsLoaded) {
      SplashScreen.hideAsync().catch(() => {});
    }
  }, [fontsLoaded]);

  if (!fontsLoaded) return null;

  return (
    <AuthProvider>
      <InventoryProvider>
        <Stack screenOptions={{ headerShown: false }}>
          <Stack.Screen name="index" />
          <Stack.Screen name="login" />
          <Stack.Screen name="(tabs)" />
        </Stack>
      </InventoryProvider>
    </AuthProvider>
  );
}
