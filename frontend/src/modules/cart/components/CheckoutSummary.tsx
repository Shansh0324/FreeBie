import React from 'react';
import { View, Text, StyleSheet, Dimensions, Platform } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { Gesture, GestureDetector } from 'react-native-gesture-handler';
import Animated, {
  useSharedValue,
  useAnimatedStyle,
  withSpring,
  interpolate,
  Extrapolation,
  runOnJS,
} from 'react-native-reanimated';
import { formatCurrency } from '../../../utils/formatters';
import useTheme from '../../../hooks/useTheme';

const { width } = Dimensions.get('window');

const SPRING_CONFIG = {
  damping: 20,
  stiffness: 150,
  mass: 1,
  overshootClamping: false,
};

const MAX_WIDTH = width;
const MIN_WIDTH = 64;
const BASE_HEIGHT = 244;
const NOTICE_HEIGHT = 36;
const MIN_HEIGHT = 62;
const PADDING_BOTTOM = Platform.OS === 'ios' ? 24 : 16;
const MIN_BOTTOM_OFFSET = 20;
const MIN_RIGHT_OFFSET = 16;

interface CheckoutSummaryProps {
  subtotal: number;
  itemCount: number;
  onCheckout: () => void;
  /** Blocks checkout (e.g. out-of-stock lines or a request in flight) */
  disabled?: boolean;
  /** Why checkout is blocked, shown above the button */
  notice?: string | null;
}

export const CheckoutSummary: React.FC<CheckoutSummaryProps> = ({
  subtotal,
  itemCount,
  onCheckout,
  disabled = false,
  notice,
}) => {
  const { colors } = useTheme();
  const maxHeight = BASE_HEIGHT + (notice ? NOTICE_HEIGHT : 0);

  // 0 = fully expanded, 1 = fully minimized
  const progress = useSharedValue(0);

  const handleCheckout = () => {
    if (progress.value === 0 && !disabled) {
      onCheckout();
    }
  };

  const expandPanel = () => {
    progress.value = withSpring(0, SPRING_CONFIG);
  };

  const panGesture = Gesture.Pan()
    .onChange((event) => {
      if (progress.value === 0 && event.translationY > 0) {
        progress.value = Math.min(event.translationY / 150, 1);
      }
    })
    .onEnd((event) => {
      if (event.translationY > 50 || event.velocityY > 500) {
        progress.value = withSpring(1, SPRING_CONFIG);
      } else {
        progress.value = withSpring(0, SPRING_CONFIG);
      }
    });

  const tapGesture = Gesture.Tap().onStart(() => {
    if (progress.value === 1) {
      runOnJS(expandPanel)();
    }
  });

  const composedGesture = Gesture.Race(panGesture, tapGesture);

  const containerStyle = useAnimatedStyle(() => ({
    width: interpolate(progress.value, [0, 1], [MAX_WIDTH, MIN_WIDTH], Extrapolation.CLAMP),
    height: interpolate(progress.value, [0, 1], [maxHeight, MIN_HEIGHT], Extrapolation.CLAMP),
    borderRadius: interpolate(progress.value, [0, 1], [24, MIN_WIDTH / 2], Extrapolation.CLAMP),
    bottom: interpolate(progress.value, [0, 1], [0, MIN_BOTTOM_OFFSET], Extrapolation.CLAMP),
    right: interpolate(progress.value, [0, 1], [0, MIN_RIGHT_OFFSET], Extrapolation.CLAMP),
    shadowOpacity: interpolate(progress.value, [0, 1], [0.05, 0.15], Extrapolation.CLAMP),
    shadowRadius: interpolate(progress.value, [0, 1], [12, 16], Extrapolation.CLAMP),
    elevation: interpolate(progress.value, [0, 1], [10, 8], Extrapolation.CLAMP),
    borderWidth: interpolate(progress.value, [0, 1], [1.2, 0], Extrapolation.CLAMP),
    borderBottomWidth: 0,
    borderColor: colors.border,
  }));

  const contentOpacityStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0, 0.5], [1, 0], Extrapolation.CLAMP),
    pointerEvents: progress.value > 0.5 ? 'none' : 'auto',
  }));

  const bubbleIconOpacityStyle = useAnimatedStyle(() => ({
    opacity: interpolate(progress.value, [0.5, 1], [0, 1], Extrapolation.CLAMP),
  }));

  return (
    <GestureDetector gesture={composedGesture}>
      <Animated.View style={[styles.container, { backgroundColor: colors.surfaceElevated }, containerStyle]}>
        <Animated.View style={[styles.contentContainer, { height: maxHeight }, contentOpacityStyle]}>
          <View style={styles.pullIndicatorContainer}>
            <View style={[styles.pullIndicator, { backgroundColor: colors.border }]} />
          </View>

          <View style={styles.summaryRow}>
            <Text style={[styles.summaryText, { color: colors.textSecondary }]}>
              Sub-total ({itemCount} {itemCount === 1 ? 'item' : 'items'})
            </Text>
            <Text style={[styles.summaryValue, { color: colors.text }]}>{formatCurrency(subtotal)}</Text>
          </View>
          <View style={styles.summaryRow}>
            <Text style={[styles.summaryText, { color: colors.textSecondary }]}>Delivery</Text>
            <Text style={[styles.summaryValue, { color: colors.success }]}>Free</Text>
          </View>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          <View style={styles.summaryRow}>
            <Text style={[styles.summaryText, { color: colors.text }]}>Total</Text>
            <Text style={[styles.totalValue, { color: colors.text }]}>{formatCurrency(subtotal)}</Text>
          </View>

          {!!notice && (
            <View style={styles.noticeRow}>
              <Feather name="alert-circle" size={14} color={colors.error} />
              <Text style={[styles.noticeText, { color: colors.error }]} numberOfLines={2}>
                {notice}
              </Text>
            </View>
          )}

          <GestureDetector gesture={Gesture.Tap().onEnd(() => runOnJS(handleCheckout)())}>
            <Animated.View
              style={[
                styles.checkoutButton,
                { backgroundColor: disabled ? colors.border : colors.text },
              ]}
              accessibilityRole="button"
              accessibilityState={{ disabled }}
            >
              <Text style={[styles.checkoutButtonText, { color: disabled ? colors.textSecondary : colors.background }]}>
                Checkout
              </Text>
            </Animated.View>
          </GestureDetector>
        </Animated.View>

        <Animated.View style={[styles.bubbleContainer, bubbleIconOpacityStyle]}>
          <Feather name="shopping-bag" size={24} color={colors.text} />
        </Animated.View>
      </Animated.View>
    </GestureDetector>
  );
};

const styles = StyleSheet.create({
  container: {
    position: 'absolute',
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
  },
  contentContainer: {
    paddingHorizontal: 24,
    paddingTop: 8,
    paddingBottom: PADDING_BOTTOM,
    width: MAX_WIDTH,
    position: 'absolute',
    top: 0,
    left: 0,
  },
  pullIndicatorContainer: {
    width: '100%',
    alignItems: 'center',
    marginBottom: 16,
  },
  pullIndicator: {
    width: 40,
    height: 4,
    borderRadius: 2,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  summaryText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  summaryValue: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  divider: {
    height: 1,
    marginVertical: 12,
  },
  totalValue: {
    fontSize: 16,
    fontFamily: 'Inter_700Bold',
  },
  noticeRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    height: NOTICE_HEIGHT - 8,
  },
  noticeText: {
    flex: 1,
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
  },
  checkoutButton: {
    width: '100%',
    borderRadius: 10,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    paddingVertical: 18,
  },
  checkoutButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
  bubbleContainer: {
    position: 'absolute',
    width: MIN_WIDTH,
    height: MIN_HEIGHT,
    justifyContent: 'center',
    alignItems: 'center',
    top: 0,
    left: 0,
  },
});

export default CheckoutSummary;
