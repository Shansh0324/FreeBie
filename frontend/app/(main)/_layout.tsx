import React, { useState, useEffect } from 'react';
import { Tabs, useRouter } from 'expo-router';
import { Image, View, DeviceEventEmitter } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import TailoTransitionOverlay from '../../src/components/animations/TailoTransitionOverlay';
import { useCartStore } from '../../src/store/useCartStore';
import { useFavoritesStore } from '../../src/store/useFavoritesStore';
import { useNotificationStore } from '../../src/store/useNotificationStore';
import { useAuthStore } from '../../src/store/useAuthStore';

const homeIcon = require('../../assets/home.png');
const chatIcon = require('../../assets/vec.png');
const cartIcon = require('../../assets/Bag.png');
const accountIcon = require('../../assets/account.png');
const searchIcon = require('../../assets/serach.png');

export default function MainLayout() {
  const router = useRouter();
  const [isTransitioning, setIsTransitioning] = useState(false);
  const [transitionParams, setTransitionParams] = useState<any>(null);
  const isAuthenticated = useAuthStore((state) => state.isAuthenticated);
  const cartCount = useCartStore((state) => state.itemCount);

  // Load the user's cart, saved items and unread notifications once per session
  useEffect(() => {
    if (!isAuthenticated) return;
    useCartStore.getState().fetchCart();
    useFavoritesStore.getState().fetchWishlist();
    useNotificationStore.getState().refreshUnreadCount();
  }, [isAuthenticated]);

  useEffect(() => {
    const sub = DeviceEventEmitter.addListener('START_CHAT_TRANSITION', (params) => {
      setTransitionParams(params);
      setIsTransitioning(true);
    });
    return () => sub.remove();
  }, []);

  return (
    <View style={{ flex: 1 }}>
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarStyle: {
            backgroundColor: '#FFFFFF',
            borderTopWidth: 1,
            borderTopColor: '#E5E5E5',
            elevation: 0,
            shadowOpacity: 0,
            height: 84, // Increased height
            paddingBottom: 28, // Moved contents vertically up
            paddingTop: 12,
          },
          tabBarActiveTintColor: '#111111',
          tabBarInactiveTintColor: '#888888',
          tabBarLabelStyle: {
            fontSize: 10,
            fontFamily: 'Inter_500Medium',
            marginTop: 4,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: 'Home',
            tabBarIcon: ({ color }) => (
              <Image source={homeIcon} style={{ width: 24, height: 24, tintColor: color }} resizeMode="contain" />
            ),
          }}
        />
        <Tabs.Screen
          name="search"
          options={{
            title: 'Search',
            tabBarIcon: ({ color }) => (
              <Image source={searchIcon} style={{ width: 24, height: 24, tintColor: color }} resizeMode="contain" />
            ),
          }}
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
              router.push('/search');
            }
          }}
        />
        <Tabs.Screen
          name="chat"
          options={{
            title: 'Chat',
            tabBarStyle: { display: 'none' },
            tabBarIcon: ({ color }) => (
              // Hide the actual tab icon when transitioning so the overlay takes over
              <Image source={chatIcon} style={{ width: 24, height: 24, tintColor: color, opacity: isTransitioning ? 0 : 1 }} resizeMode="contain" />
            ),
          }}
          listeners={{
            tabPress: (e) => {
              e.preventDefault();
              // Start our custom transition sequence instead of standard navigation
              if (!isTransitioning) {
                setIsTransitioning(true);
              }
            }
          }}
        />
        <Tabs.Screen
          name="cart"
          options={{
            title: 'Cart',
            tabBarBadge: cartCount > 0 ? (cartCount > 99 ? '99+' : cartCount) : undefined,
            tabBarBadgeStyle: {
              backgroundColor: '#111111',
              color: '#FFFFFF',
              fontSize: 10,
              fontFamily: 'Inter_600SemiBold',
            },
            tabBarIcon: ({ color }) => (
              <Image source={cartIcon} style={{ width: 24, height: 24, tintColor: color }} resizeMode="contain" />
            ),
          }}
        />
        <Tabs.Screen
          name="profile"
          options={{
            title: 'Account',
            tabBarIcon: ({ color }) => (
              <Image source={accountIcon} style={{ width: 24, height: 24, tintColor: color }} resizeMode="contain" />
            ),
          }}
        />
        <Tabs.Screen
          name="saved"
          options={{
            href: null,
          }}
        />
      </Tabs>

      {/* 
        This is our high-priority bespoke animation overlay.
        It sits on top of the tabs and handles the "portal" zoom.
      */}
      <TailoTransitionOverlay
        isTransitioning={isTransitioning}
        onTransitionPeak={() => {
          // At peak zoom, teleport to the Chat screen behind the mask
          if (transitionParams) {
            router.push({ pathname: '/chat', params: transitionParams });
            setTransitionParams(null);
          } else {
            router.push('/chat');
          }
        }}
        onTransitionComplete={() => {
          // Reset state after transition resolves
          setIsTransitioning(false);
        }}
      />
    </View>
  );
}
