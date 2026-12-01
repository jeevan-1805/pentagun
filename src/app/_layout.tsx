import { Stack } from 'expo-router';
import { MultiplayerProvider } from '@/context/MultiplayerContext';

export default function RootLayout() {
  return (
    <MultiplayerProvider>
      <Stack>
        <Stack.Screen name="index" options={{ headerShown: false }} />
        <Stack.Screen name="create-room" options={{ headerShown: false }} />
        <Stack.Screen name="join-room" options={{ headerShown: false }} />
        <Stack.Screen name="waiting" options={{ headerShown: false }} />
        <Stack.Screen name="game" options={{ headerShown: false }} />
      </Stack>
    </MultiplayerProvider>
  );
}