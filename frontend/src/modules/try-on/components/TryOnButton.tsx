import React, { useState, useRef, useEffect } from 'react';
import { Pressable, StyleSheet, Text, View, StyleProp, ViewStyle, Animated, Image as RNImage } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import * as Haptics from 'expo-haptics';
import { useTheme } from '../../../hooks/useTheme';

export interface TryOnButtonProps {
  productId: string;
  garmentUrl: string;
  variant?: 'large' | 'compact' | 'icon_bw';
  style?: StyleProp<ViewStyle>;
}

export const TryOnButton: React.FC<TryOnButtonProps> = ({
  productId,
  garmentUrl,
  variant = 'large',
  style,
}) => {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const [pressed, setPressed] = useState(false);

  // Animations
  const scaleAnim = useRef(new Animated.Value(1)).current;
  const shadowOpacityAnim = useRef(new Animated.Value(0.4)).current;
  const badgeOpacityAnim = useRef(new Animated.Value(0.7)).current;
  const auroraOpacityAnim = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (variant === 'large') {
      Animated.loop(
        Animated.sequence([
          Animated.timing(badgeOpacityAnim, {
            toValue: 1,
            duration: 1250,
            useNativeDriver: true,
          }),
          Animated.timing(badgeOpacityAnim, {
            toValue: 0.7,
            duration: 1250,
            useNativeDriver: true,
          }),
        ])
      ).start();
    }
  }, [variant, badgeOpacityAnim]);

  const handlePress = async () => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    } catch (e) {}

    router.push({
      pathname: `/product/try-on/${productId}`,
      params: { garmentUrl },
    });
  };

  const handlePressIn = () => {
    setPressed(true);
    Animated.spring(scaleAnim, {
      toValue: variant === 'compact' || variant === 'icon_bw' ? 0.92 : 0.96,
      useNativeDriver: false,
    }).start();
    Animated.spring(shadowOpacityAnim, {
      toValue: 0.2,
      useNativeDriver: false,
    }).start();
    Animated.timing(auroraOpacityAnim, {
      toValue: 1,
      duration: 150,
      useNativeDriver: false,
    }).start();
  };

  const handlePressOut = () => {
    setPressed(false);
    Animated.spring(scaleAnim, {
      toValue: 1,
      useNativeDriver: false,
    }).start();
    Animated.spring(shadowOpacityAnim, {
      toValue: 0.4,
      useNativeDriver: false,
    }).start();
    Animated.timing(auroraOpacityAnim, {
      toValue: 0,
      duration: 250,
      useNativeDriver: false,
    }).start();
  };

  const aiGradient = ['#8A2BE2', '#FF007F', '#00F0FF'] as const;

  if (variant === 'compact') {
    return (
      <View style={[styles.compactContainer, style]}>
        <Pressable
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          style={styles.pressable}
        >
          <Animated.View
            style={[
              styles.compactButton,
              {
                backgroundColor: isDark ? 'rgba(30, 30, 45, 0.85)' : 'rgba(255, 255, 255, 0.9)',
                borderColor: isDark ? 'rgba(255, 255, 255, 0.15)' : 'rgba(0, 0, 0, 0.1)',
                shadowColor: '#8A2BE2',
                transform: [{ scale: scaleAnim }],
                shadowOpacity: shadowOpacityAnim,
              },
            ]}
          >
            <LinearGradient
              colors={aiGradient}
              start={{ x: 0, y: 0 }}
              end={{ x: 1, y: 1 }}
              style={StyleSheet.absoluteFill}
            />
            <View
              style={[
                styles.compactInner,
                {
                  backgroundColor: isDark ? '#12121E' : '#FFFFFF',
                },
              ]}
            >
              <Ionicons
                name="sparkles"
                size={15}
                color={isDark ? '#00F0FF' : '#8A2BE2'}
              />
            </View>
          </Animated.View>
        </Pressable>
      </View>
    );
  }

  if (variant === 'icon_bw') {
    return (
      <View style={[styles.pillContainer, style]}>
        <Pressable
          onPress={handlePress}
          onPressIn={handlePressIn}
          onPressOut={handlePressOut}
          style={styles.pressable}
        >
          <Animated.View
            style={[
              styles.pillButton,
              {
                backgroundColor: '#000000',
                shadowColor: '#000000',
                transform: [{ scale: scaleAnim }],
                shadowOpacity: shadowOpacityAnim,
              },
            ]}
          >
            <Animated.View style={[StyleSheet.absoluteFill, { opacity: auroraOpacityAnim, borderRadius: 20, overflow: 'hidden' }]}>
              <LinearGradient
                colors={aiGradient}
                start={{ x: 0, y: 0 }}
                end={{ x: 1, y: 1 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
            <View style={styles.pillContent}>
              <RNImage 
                source={require('../../../../assets/vec.png')} 
                style={{ width: 18, height: 18, tintColor: '#FFFFFF', marginRight: 6 }}
                resizeMode="contain" 
              />
              <Text style={{ color: '#FFFFFF', fontSize: 13, fontFamily: 'Inter_600SemiBold', fontWeight: 'bold' }}>Try On</Text>
            </View>
          </Animated.View>
        </Pressable>
      </View>
    );
  }

  return (
    <View style={[styles.largeContainer, style]}>
      <Pressable
        onPress={handlePress}
        onPressIn={handlePressIn}
        onPressOut={handlePressOut}
        style={styles.pressable}
      >
        <Animated.View
          style={[
            styles.largeButtonWrapper,
            {
              transform: [{ scale: scaleAnim }],
            }
          ]}
        >
          <LinearGradient
            colors={aiGradient}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 0 }}
            style={styles.largeGradientBackground}
          />
          <View
            style={[
              styles.largeInner,
              {
                backgroundColor: isDark ? 'rgba(18, 18, 30, 0.75)' : 'rgba(255, 255, 255, 0.75)',
              },
            ]}
          >
            <View style={styles.contentRow}>
              <Ionicons name="shirt-outline" size={18} color="#FF007F" style={styles.iconMargin} />
              <Animated.View
                style={[
                  styles.badgeWrapper,
                  { opacity: badgeOpacityAnim }
                ]}
              >
                <LinearGradient
                  colors={['#8A2BE2', '#FF007F'] as const}
                  start={{ x: 0, y: 0 }}
                  end={{ x: 1, y: 1 }}
                  style={styles.badgeGradient}
                />
                <Text style={styles.badgeText}>AI</Text>
              </Animated.View>
              <Text style={[styles.buttonText, { color: colors.text }]}>Virtual Try-On</Text>
              <Ionicons name="sparkles" size={16} color="#00F0FF" style={styles.sparkleIcon} />
            </View>
          </View>
        </Animated.View>
      </Pressable>
    </View>
  );
};

const styles = StyleSheet.create({
  pressable: { width: '100%', height: '100%' },
  compactContainer: { width: 38, height: 38, borderRadius: 19, overflow: 'hidden' },
  compactButton: {
    width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center',
    padding: 1.5, shadowOffset: { width: 0, height: 2 }, shadowRadius: 6, elevation: 4,
  },
  compactInner: { width: '100%', height: '100%', borderRadius: 18, alignItems: 'center', justifyContent: 'center' },
  pillContainer: { height: 40, borderRadius: 20, overflow: 'visible' },
  pillButton: {
    height: 40, borderRadius: 20, shadowOffset: { width: 0, height: 2 }, shadowRadius: 6, elevation: 4,
    justifyContent: 'center', alignItems: 'center', paddingHorizontal: 16, overflow: 'hidden'
  },
  pillContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', zIndex: 2 },
  largeContainer: { width: '100%', height: 52, borderRadius: 26, overflow: 'hidden' },
  largeButtonWrapper: {
    width: '100%', height: 52, borderRadius: 26, padding: 2, position: 'relative',
    shadowColor: '#8A2BE2', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.35, shadowRadius: 10, elevation: 6,
  },
  largeGradientBackground: { ...StyleSheet.absoluteFill, borderRadius: 26 },
  largeInner: { width: '100%', height: '100%', borderRadius: 24, justifyContent: 'center', alignItems: 'center' },
  contentRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  iconMargin: { marginRight: 8 },
  badgeWrapper: { borderRadius: 4, paddingHorizontal: 5, paddingVertical: 1, marginRight: 8, overflow: 'hidden' },
  badgeGradient: { ...StyleSheet.absoluteFill },
  badgeText: { color: '#FFFFFF', fontSize: 9, fontFamily: 'Mona-Sans', fontWeight: 'bold' },
  buttonText: { fontSize: 15, fontWeight: '700', letterSpacing: 0.3 },
  sparkleIcon: { marginLeft: 6 },
});

export default TryOnButton;
