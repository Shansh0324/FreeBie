import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ScrollView, ActivityIndicator, Image, Animated, Dimensions, RefreshControl } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { MessageSquare, Plus, RefreshCw, Box, Ruler, AlertCircle } from 'lucide-react-native';
import { BlurView } from 'expo-blur';
import Header from '../src/components/shared/Header';
import EmptyState from '../src/components/ui/EmptyState';
import useTheme from '../src/hooks/useTheme';
import { profileService } from '../src/api/services/profile.service';
import { getErrorMessage } from '../src/utils/errorHandler';

type MeasurementDetails = {
  raw: Record<string, number | undefined>;
  sizes: Record<string, string>;
  bodyType?: string;
  confidence?: number;
  heightCm?: number;
};

const NOT_DETECTED = 'Not detected';

const SIZE_LABELS: Record<string, string> = {
  shirt: 'Shirt',
  t_shirt: 'T-Shirt',
  tshirt: 'T-Shirt',
  jeans: 'Jeans',
  trouser: 'Trousers',
  trousers: 'Trousers',
  pants: 'Pants',
  blazer: 'Blazer',
  jacket: 'Jacket',
  shoes: 'Shoes',
};

const titleCase = (value: string) =>
  value
    .split(/[_\s-]+/)
    .filter(Boolean)
    .map(word => word[0].toUpperCase() + word.slice(1).toLowerCase())
    .join(' ');

/** Size chart keys arrive as e.g. "t_shirt"; anything unknown is turned into readable words */
const sizeLabel = (key: string) => SIZE_LABELS[key.toLowerCase()] ?? titleCase(key.replace(/_size$/i, ''));

const formatCm = (value?: number) =>
  typeof value === 'number' && Number.isFinite(value) && value > 0 ? `${value.toFixed(1)} cm` : NOT_DETECTED;

const formatConfidence = (value?: number) => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return null;
  return `${Math.round(value <= 1 ? value * 100 : value)}%`;
};

const normalize = (input: any): MeasurementDetails | null => {
  if (!input || typeof input !== 'object') return null;
  const raw = input.raw_measurements || input.measurements;
  if (!raw || typeof raw !== 'object') return null;
  return {
    raw,
    sizes: input.recommended_sizes && typeof input.recommended_sizes === 'object' ? input.recommended_sizes : {},
    bodyType: typeof input.body_type === 'string' && input.body_type.trim() ? input.body_type : undefined,
    confidence: typeof input.confidence === 'number' ? input.confidence : undefined,
    heightCm: typeof input.height_cm === 'number' ? input.height_cm : undefined,
  };
};

const parseParam = (data: unknown): MeasurementDetails | null => {
  if (typeof data !== 'string' || !data) return null;
  try {
    return normalize(JSON.parse(data));
  } catch {
    return null;
  }
};

const BADGES: { key: string; label: string; position: Record<string, string> }[] = [
  { key: 'shoulder', label: 'Shoulder', position: { top: '16%', left: '15%' } },
  { key: 'chest', label: 'Chest', position: { top: '22%', right: '12%' } },
  { key: 'waist', label: 'Waist', position: { top: '35%', right: '15%' } },
  { key: 'arm_length', label: 'Arm', position: { top: '42%', left: '0%' } },
  { key: 'hip', label: 'Hips', position: { top: '50%', left: '25%' } },
  { key: 'leg_length', label: 'Leg', position: { top: '64%', left: '4%' } },
  { key: 'inseam', label: 'Inseam', position: { top: '75%', right: '22%' } },
];

export default function MeasurementDetailsScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ data?: string; conversationId?: string }>();
  const conversationId = typeof params.conversationId === 'string' ? params.conversationId : '';
  const { colors, isDark } = useTheme();

  const paramDetails = useMemo(() => parseParam(params.data), [params.data]);
  const [details, setDetails] = useState<MeasurementDetails | null>(paramDetails);
  const [isLoading, setIsLoading] = useState(!paramDetails);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadSaved = useCallback(async (isRefresh = false) => {
    if (isRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    setLoadError(null);
    try {
      const profile = await profileService.get();
      setDetails(normalize(profile.measurements));
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (paramDetails) {
      setDetails(paramDetails);
      setIsLoading(false);
    } else {
      loadSaved();
    }
  }, [paramDetails, loadSaved]);

  // FAB Animation state
  const [isOpen, setIsOpen] = useState(false);
  const animation = useRef(new Animated.Value(0)).current;

  const toggleMenu = () => {
    const toValue = isOpen ? 0 : 1;
    Animated.spring(animation, {
      toValue,
      friction: 6,
      useNativeDriver: false,
    }).start();
    setIsOpen(!isOpen);
  };

  const { width: screenWidth } = Dimensions.get('window');
  const fabWidth = animation.interpolate({
    inputRange: [0, 1],
    outputRange: [60, screenWidth * 0.9],
  });

  const rotation = animation.interpolate({
    inputRange: [0, 1],
    outputRange: ['0deg', '45deg'],
  });

  const startScan = () => {
    router.replace({ pathname: '/measurement-camera', params: { conversationId } });
  };

  const handleGenerateAvatar = () => {
    if (!details) return;
    router.push({
      pathname: '/avatar-viewer',
      params: {
        action: 'generate',
        data: JSON.stringify({
          raw_measurements: details.raw,
          body_type: details.bodyType,
          height_cm: details.heightCm,
        }),
      },
    });
  };

  const handleContinueToChat = () => {
    if (!details) return;
    // The chat screen streams Tailo's advice for these measurements (and saves them to the profile)
    router.dismissTo({
      pathname: '/chat',
      params: {
        conversationId,
        measurementScan: JSON.stringify({
          measurements: details.raw,
          recommended_sizes: details.sizes,
          body_type: details.bodyType,
          confidence: details.confidence,
        }),
        requestId: String(Date.now()),
      },
    });
  };

  const sizeEntries = details ? Object.entries(details.sizes).filter(([, value]) => !!value) : [];
  const confidence = formatConfidence(details?.confidence);

  const renderBody = () => {
    if (isLoading) {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      );
    }

    if (loadError) {
      return (
        <View style={styles.center}>
          <AlertCircle size={44} color={colors.error} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>Couldn't load your measurements</Text>
          <Text style={[styles.stateMessage, { color: colors.textSecondary }]}>{loadError}</Text>
          <TouchableOpacity style={[styles.stateButton, { backgroundColor: colors.text }]} onPress={() => loadSaved()}>
            <Text style={[styles.stateButtonText, { color: colors.background }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (!details) {
      return (
        <View style={styles.center}>
          <EmptyState
            icon={<Ruler size={56} color={colors.textTertiary} />}
            title="No measurements yet"
            description="Take a quick body scan to get your measurements and recommended sizes."
          />
          <TouchableOpacity style={[styles.stateButton, { backgroundColor: colors.text, marginBottom: 60 }]} onPress={startScan}>
            <Text style={[styles.stateButtonText, { color: colors.background }]}>Start body scan</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          !paramDetails ? (
            <RefreshControl refreshing={isRefreshing} onRefresh={() => loadSaved(true)} tintColor={colors.text} colors={[colors.text]} />
          ) : undefined
        }
      >
        <View style={styles.imageContainer}>
          <Image
            source={require('../assets/body.jpg')}
            style={styles.bodyImage}
            resizeMode="contain"
          />
          {BADGES.map(badge => (
            <View key={badge.key} style={[styles.labelBadge, badge.position as any]}>
              <Text style={styles.labelText}>{badge.label}</Text>
              <Text style={styles.labelValue}>{formatCm(details.raw[badge.key])}</Text>
            </View>
          ))}
        </View>

        <View style={[styles.tableCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
          <Text style={[styles.tableTitle, { color: colors.text }]}>Size Guide & Profile</Text>
          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {sizeEntries.length > 0 ? (
            sizeEntries.map(([key, value]) => (
              <View key={key}>
                <View style={styles.tableRow}>
                  <Text style={[styles.tableLabel, { color: colors.textSecondary }]}>{sizeLabel(key)}</Text>
                  <Text style={[styles.tableValue, { color: colors.text }]}>{value}</Text>
                </View>
                <View style={[styles.divider, { backgroundColor: colors.border }]} />
              </View>
            ))
          ) : (
            <View>
              <View style={styles.tableRow}>
                <Text style={[styles.tableLabel, { color: colors.textSecondary }]}>Recommended sizes</Text>
                <Text style={[styles.tableValue, { color: colors.textTertiary }]}>{NOT_DETECTED}</Text>
              </View>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
            </View>
          )}

          <View style={styles.tableRow}>
            <Text style={[styles.tableLabel, { color: colors.textSecondary }]}>Body Type</Text>
            <Text style={[styles.tableValue, { color: details.bodyType ? colors.text : colors.textTertiary }]}>
              {details.bodyType ? titleCase(details.bodyType) : NOT_DETECTED}
            </Text>
          </View>

          {details.heightCm ? (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.tableRow}>
                <Text style={[styles.tableLabel, { color: colors.textSecondary }]}>Height</Text>
                <Text style={[styles.tableValue, { color: colors.text }]}>{`${details.heightCm} cm`}</Text>
              </View>
            </>
          ) : null}

          {confidence ? (
            <>
              <View style={[styles.divider, { backgroundColor: colors.border }]} />
              <View style={styles.tableRow}>
                <Text style={[styles.tableLabel, { color: colors.textSecondary }]}>Scan Confidence</Text>
                <Text style={[styles.tableValue, { color: colors.text }]}>{confidence}</Text>
              </View>
            </>
          ) : null}
        </View>
      </ScrollView>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Measurement Details" />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />

      {renderBody()}

      {details && !isLoading && !loadError && (
        <Animated.View style={[styles.fabContainer, { width: fabWidth, right: screenWidth * 0.05 }]}>
          <BlurView
            intensity={80}
            tint={isDark ? 'dark' : 'light'}
            style={[styles.fabBlur, { backgroundColor: isDark ? 'rgba(38, 38, 38, 0.91)' : 'rgba(241, 241, 241, 0.91)' }]}
          >
            <View style={styles.fabInner}>
              {isOpen && (
                <View style={styles.fabActions}>
                  <TouchableOpacity onPress={handleGenerateAvatar} style={styles.fabActionBtnTouch} accessibilityLabel="Generate 3D avatar">
                    <View style={styles.fabActionBtn}>
                      <Box size={22} color="#FFF" />
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={handleContinueToChat} style={styles.fabActionBtnTouch} accessibilityLabel="Get styling advice in chat">
                    <View style={styles.fabActionBtn}>
                      <MessageSquare size={22} color="#FFF" />
                    </View>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={startScan} style={styles.fabActionBtnTouch} accessibilityLabel="Scan again">
                    <View style={styles.fabActionBtn}>
                      <RefreshCw size={22} color="#FFF" />
                    </View>
                  </TouchableOpacity>
                </View>
              )}

              <TouchableOpacity style={styles.fabToggle} onPress={toggleMenu} activeOpacity={0.8} accessibilityLabel="Measurement actions">
                <Animated.View style={{ transform: [{ rotate: rotation }] }}>
                  <Plus size={28} color="#FFF" />
                </Animated.View>
              </TouchableOpacity>
            </View>
          </BlurView>
        </Animated.View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  headerSeparator: {
    height: 1,
    width: '90%',
    alignSelf: 'center',
    marginBottom: 8,
  },
  center: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  stateTitle: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  stateMessage: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginBottom: 24,
  },
  stateButton: {
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 24,
  },
  stateButtonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 120,
  },
  imageContainer: {
    height: 450,
    width: '100%',
    alignItems: 'center',
    justifyContent: 'center',
    position: 'relative',
    marginBottom: 30,
  },
  bodyImage: {
    width: '100%',
    height: '100%',
    opacity: 0.9,
  },
  labelBadge: {
    position: 'absolute',
    backgroundColor: 'rgba(255, 255, 255, 0.9)',
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
    borderWidth: 1,
    borderColor: '#E5E7EB',
    alignItems: 'center',
  },
  labelText: {
    fontSize: 10,
    color: '#6B7280',
    fontWeight: '500',
    textTransform: 'uppercase',
  },
  labelValue: {
    fontSize: 14,
    color: '#111827',
    fontWeight: '700',
  },
  tableCard: {
    borderRadius: 16,
    padding: 20,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.05,
    shadowRadius: 10,
    elevation: 2,
    borderWidth: 1,
  },
  tableTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 16,
  },
  tableRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 14,
  },
  tableLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
  tableValue: {
    fontSize: 16,
    fontWeight: '700',
  },
  divider: {
    height: 1,
  },
  fabContainer: {
    position: 'absolute',
    bottom: 30,
    height: 62,
    borderRadius: 30,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.25,
    shadowRadius: 8,
    elevation: 10,
    backgroundColor: 'transparent',
  },
  fabBlur: {
    flex: 1,
    borderRadius: 30,
  },
  fabInner: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  fabActions: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-evenly',
    alignItems: 'center',
    paddingLeft: 10,
  },
  fabActionBtnTouch: {
    width: 44,
    height: 44,
    borderRadius: 22,
    overflow: 'hidden',
  },
  fabActionBtn: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
  },
  fabToggle: {
    width: 60,
    height: 60,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: '#000',
    borderRadius: 30,
  },
});
