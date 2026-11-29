import React, { useEffect, useRef } from 'react';
import { View, Text, StyleSheet, Animated, Dimensions, TextStyle } from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import MaskedView from '@react-native-masked-view/masked-view';

interface MetallicShimmerTextProps {
  text: string;
  style?: TextStyle | TextStyle[];
  isActive?: boolean;
  shimmerColor?: 'white' | 'dark';
  baseTextColor?: string;
}

export const MetallicShimmerText: React.FC<MetallicShimmerTextProps> = ({
  text,
  style,
  isActive = true,
  shimmerColor = 'white',
  baseTextColor = '#666'
}) => {
  const animatedValue = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    if (isActive) {
      Animated.loop(
        Animated.timing(animatedValue, {
          toValue: 1,
          duration: 2500,
          useNativeDriver: true,
        })
      ).start();
    } else {
      animatedValue.stopAnimation();
      animatedValue.setValue(0);
    }

    return () => animatedValue.stopAnimation();
  }, [isActive, animatedValue]);

  // Translate from -100% to +100% width
  const translateX = animatedValue.interpolate({
    inputRange: [0, 1],
    outputRange: [-300, 300], // Assuming max width of text is 300
  });

  return (
    <View style={styles.container}>
      <MaskedView
        style={styles.maskedView}
        maskElement={
          <View style={styles.maskWrapper}>
            <Text style={[styles.text, style]}>{text}</Text>
          </View>
        }
      >
        <View style={styles.maskWrapper}>
          <Text style={[styles.text, style, { color: baseTextColor }]}>{text}</Text>

          {isActive && (
            <Animated.View
              style={[
                StyleSheet.absoluteFill,
                { transform: [{ translateX }] },
              ]}
            >
              <LinearGradient
                colors={
                  shimmerColor === 'dark'
                    ? [
                      'rgba(0, 0, 0, 0)',
                      'rgba(0, 0, 0, 0.4)',
                      'rgba(0, 0, 0, 1)',
                      'rgba(0, 0, 0, 0.4)',
                      'rgba(0, 0, 0, 0)',
                    ]
                    : [
                      'rgba(255, 255, 255, 0)',
                      'rgba(255, 255, 255, 0.4)',
                      'rgba(255, 255, 255, 1)',
                      'rgba(255, 255, 255, 0.4)',
                      'rgba(255, 255, 255, 0)',
                    ]
                }
                start={{ x: 0, y: 0.5 }}
                end={{ x: 1, y: 0.5 }}
                style={StyleSheet.absoluteFill}
              />
            </Animated.View>
          )}
        </View>
      </MaskedView>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    alignItems: 'flex-start',
    justifyContent: 'center',
  },
  maskedView: {
    flexDirection: 'row',
  },
  maskWrapper: {
    backgroundColor: 'transparent',
    alignItems: 'flex-start',
    justifyContent: 'center',
    position: 'relative',
  },
  text: {
    backgroundColor: 'transparent',
  }
});

export default MetallicShimmerText;
