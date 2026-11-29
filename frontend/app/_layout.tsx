import React, { useEffect } from 'react';
import { Stack, useRouter, useSegments } from 'expo-router';
import { useAuthStore } from '../src/store/useAuthStore';
import { AppProviders } from '../src/providers/AppProviders';
import { View } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import {
  useFonts,
  Inter_400Regular,
  Inter_500Medium,
  Inter_600SemiBold,
  Inter_700Bold,
  Inter_800ExtraBold,
  Inter_900Black,
} from '@expo-google-fonts/inter';
import Loader from '../src/components/ui/Loader';
import '../src/localization'; // Bootstrap translations

function RootLayoutNav() {
  const { isAuthenticated, isInitialized } = useAuthStore();
  const segments = useSegments();
  const router = useRouter();

  const [fontsLoaded] = useFonts({
    Inter_400Regular,
    Inter_500Medium,
    Inter_600SemiBold,
    Inter_700Bold,
    Inter_800ExtraBold,
    Inter_900Black,
    // Used by many screens as fontFamily: 'Mona-Sans'
    'Mona-Sans': require('../assets/fonts/MonaSans-Regular.ttf'),
  });

  useEffect(() => {
    if (!isInitialized || !fontsLoaded) return;

    const segmentList = segments as string[];
    const inAuthGroup = segmentList[0] === '(auth)';

    if (!isAuthenticated) {
      if (!inAuthGroup) {
        router.replace('/(auth)/get-started');
      }
    } else {
      if (inAuthGroup || segmentList.length === 0) {
        router.replace('/(main)');
      }
    }
  }, [isAuthenticated, isInitialized, fontsLoaded, segments]);

  if (!isInitialized || !fontsLoaded) {
    return (
      <View style={{ flex: 1, backgroundColor: '#050505', justifyContent: 'center', alignItems: 'center' }}>
        <Loader message="Loading premium resources..." />
      </View>
    );
  }

  return (
    <Stack screenOptions={{ 
      headerShown: false,
      animation: 'slide_from_right',
      gestureEnabled: true,
      gestureDirection: 'horizontal'
    }}>
      <Stack.Screen name="(auth)" options={{ headerShown: false }} />
      <Stack.Screen name="(main)" options={{ headerShown: false }} />
      <Stack.Screen 
        name="search-chats" 
        options={{ 
          presentation: 'modal', 
          headerShown: false,
          animation: 'slide_from_bottom'
        }} 
      />
      <Stack.Screen name="search" options={{ headerShown: false, animation: 'slide_from_right' }} />
      <Stack.Screen name="wardrobe" options={{ headerShown: false, presentation: 'modal', animation: 'slide_from_bottom' }} />
    </Stack>
  );
}

import { StatusBar } from 'expo-status-bar';

export default function RootLayout() {
  return (
    <GestureHandlerRootView style={{ flex: 1 }}>
      <StatusBar style="dark" />
      <AppProviders>
        <RootLayoutNav />
      </AppProviders>
    </GestureHandlerRootView>
  );
}
