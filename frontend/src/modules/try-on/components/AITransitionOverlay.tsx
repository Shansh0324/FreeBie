import React, { useEffect, useState, useRef } from 'react';
import { Modal, StyleSheet, Text, View, Dimensions, Animated, Pressable } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useTheme } from '../../../hooks/useTheme';
import { Image } from 'expo-image';
import { StatusBar } from 'expo-status-bar';
import MetallicShimmerText from '../../../components/ui/MetallicShimmerText';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

interface AITransitionOverlayProps {
  visible: boolean;
  steps?: string[];
  /** Cycle through the steps forever instead of stopping on the last one */
  loop?: boolean;
  /** Shows a minimize icon in the top-right corner */
  onMinimize?: () => void;
}

const DEFAULT_LOADING_STEPS = [
  'Preparing image...',
  'Analyzing garment...',
  'Generating try-on...',
  'Refining output...',
  'Finalizing result...',
];

export const AITransitionOverlay: React.FC<AITransitionOverlayProps> = ({ visible, steps = DEFAULT_LOADING_STEPS, loop = false, onMinimize }) => {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const [currentStep, setCurrentStep] = useState(0);

  // Animation Values
  const centerScaleAnim = useRef(new Animated.Value(0.95)).current;
  const centerOpacityAnim = useRef(new Animated.Value(0.6)).current;

  // Cycle through loading steps & breathing animation
  useEffect(() => {
    if (!visible) {
      setCurrentStep(0);
      return;
    }

    // Breathing Animation Loop
    Animated.loop(
      Animated.parallel([
        Animated.sequence([
          Animated.timing(centerScaleAnim, { toValue: 1.05, duration: 1500, useNativeDriver: true }),
          Animated.timing(centerScaleAnim, { toValue: 0.95, duration: 1500, useNativeDriver: true }),
        ]),
        Animated.sequence([
          Animated.timing(centerOpacityAnim, { toValue: 1, duration: 1500, useNativeDriver: true }),
          Animated.timing(centerOpacityAnim, { toValue: 0.6, duration: 1500, useNativeDriver: true }),
        ])
      ])
    ).start();

    // Step transition interval
    const interval = setInterval(() => {
      setCurrentStep((prev) => {
        if (prev < steps.length - 1) {
          return prev + 1;
        }
        return loop ? 0 : steps.length - 1; // Restart or stay on last step
      });
    }, 2500);

    return () => {
      clearInterval(interval);
    };
  }, [visible, steps, loop]);

  if (!visible) return null;

  return (
    <Modal transparent visible={visible} animationType="fade" onRequestClose={onMinimize}>
      <StatusBar style="light" backgroundColor="transparent" translucent />
      <View style={styles.container}>
        {/* Solid Dark Background */}
        <View style={[StyleSheet.absoluteFill, { backgroundColor: '#191919' }]} />

        {/* Vector Strips */}
        <View style={StyleSheet.absoluteFill} pointerEvents="none">
          <Image source={require('../../../../assets/Vector.png')} style={[styles.vectorStrip, styles.strip1]} contentFit="contain" />
          <Image source={require('../../../../assets/Vector.png')} style={[styles.vectorStrip, styles.strip2]} contentFit="contain" />
          <Image source={require('../../../../assets/Vector.png')} style={[styles.vectorStrip, styles.strip3]} contentFit="contain" />
        </View>

        <View style={styles.content}>
          <View style={styles.logoContainer}>
            <Animated.View
              style={{
                transform: [{ scale: centerScaleAnim }],
                opacity: centerOpacityAnim,
              }}
            >
              <Image
                source={require('../../../../assets/vec.png')}
                style={styles.vectorLogo}
                contentFit="contain"
              />
            </Animated.View>
          </View>

          <View style={styles.stepsContainer}>
            {steps[currentStep] && (
              <View style={styles.stepRow}>
                <MetallicShimmerText 
                  text={steps[currentStep]} 
                  style={styles.activeStepText}
                  isActive={true} 
                />
              </View>
            )}
          </View>
        </View>

        {onMinimize && (
          <Pressable onPress={onMinimize} hitSlop={12} style={[styles.minimizeButton, { top: insets.top + 12 }]}>
            <Ionicons name="contract-outline" size={20} color="rgba(255,255,255,0.9)" />
          </Pressable>
        )}
      </View>
    </Modal>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  content: { alignItems: 'center', justifyContent: 'center', paddingHorizontal: 30, zIndex: 10, width: '100%' },
  logoContainer: { width: 140, height: 140, alignItems: 'center', justifyContent: 'center', marginBottom: 16 },
  vectorLogo: { width: 104, height: 104, tintColor: '#FFFFFF' },
  stepsContainer: { alignItems: 'center', width: '100%', marginTop: 20 },
  stepRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  activeStepText: { fontSize: 18, fontWeight: '600', fontFamily: 'Mona-Sans', letterSpacing: 0.5 },
  minimizeButton: { position: 'absolute', right: 20, zIndex: 20, width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.08)' },
  vectorStrip: {
    position: "absolute",
    opacity: 0.08,
    zIndex: 0,
    width: SCREEN_WIDTH * 2,
    height: SCREEN_HEIGHT * 1.2,
    left: -SCREEN_WIDTH * 0.5,
  },
  strip1: { top: "15%", transform: [{ rotate: "15deg" }] },
  strip2: { top: "20%", transform: [{ rotate: "17deg" }] },
  strip3: { top: "25%", transform: [{ rotate: "18deg" }] },
});

export default AITransitionOverlay;
