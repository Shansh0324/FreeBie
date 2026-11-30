import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  ScrollView,
  Pressable,
  ActivityIndicator,
  Dimensions,
  Share,
  Animated,
} from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Image, ImageLoadEventData } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import * as Haptics from 'expo-haptics';
import * as MediaLibrary from 'expo-media-library/legacy';
import * as Sharing from 'expo-sharing';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import ImageViewing from 'react-native-image-viewing';
import * as FileSystem from 'expo-file-system/legacy';

import { useTheme } from '../../../src/hooks/useTheme';
import { useProductDetails } from '../../../src/hooks/useProductDetails';
import aiService from '../../../src/api/services/ai.service';
import { queryClient } from '../../../src/api/queryClient';
import AITransitionOverlay from '../../../src/modules/try-on/components/AITransitionOverlay';
import { Header } from '../../../src/components/shared/Header';
import useAuth from '../../../src/hooks/useAuth';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const PHOTO_FRAME_WIDTH = Math.min(SCREEN_WIDTH * 0.75, 340);

const POLL_INTERVAL_MS = 3000;
const MAX_WAIT_MS = 12 * 60 * 1000;
const MAX_CONSECUTIVE_POLL_ERRORS = 5;

// Try-on jobs keep running on the server when the user leaves this screen. Remembering them
// per product lets the screen pick the wait back up instead of starting a new generation.
const activeTryOnJobs = new Map<string, string>();

class TryOnFailedError extends Error {}

const TRY_ON_LOADING_STEPS = [
  'Measuring the details...',
  'Finding your perfect fit...',
  'Matching the colors to you...',
  'Draping it just right...',
  'Adding the finishing touches...',
  "You're going to look great...",
  'Almost ready, hang tight...',
];

export default function TryOnScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors, isDark } = useTheme();
  const { user } = useAuth();

  const { id, garmentUrl: initialGarmentUrl } = useLocalSearchParams<{
    id: string;
    garmentUrl?: string;
  }>();

  // 1. Fetch product details
  const { data: product, isLoading: isProductLoading } = useProductDetails(id || '');

  // 2. Local State
  const [userImage, setUserImage] = useState<string | null>(null);
  const [isGenerating, setIsGenerating] = useState(false);
  const [resultImage, setResultImage] = useState<string | null>(null);
  const [resultAspectRatio, setResultAspectRatio] = useState<number>(3 / 4);
  const [isImageViewerVisible, setIsImageViewerVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [showIntro, setShowIntro] = useState(true);
  const [isOverlayMinimized, setIsOverlayMinimized] = useState(false);
  const isMountedRef = useRef(true);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const garmentUrl = initialGarmentUrl || product?.thumbnail || '';

  // Animations
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTranslateY = useRef(new Animated.Value(50)).current;
  const inputsOpacity = useRef(new Animated.Value(1)).current;
  const resultOpacity = useRef(new Animated.Value(0)).current;
  const resultScale = useRef(new Animated.Value(0.95)).current;

  // Handle toast animations manually
  useEffect(() => {
    if (toastMessage) {
      Animated.parallel([
        Animated.spring(toastOpacity, { toValue: 1, useNativeDriver: true }),
        Animated.spring(toastTranslateY, { toValue: 0, useNativeDriver: true })
      ]).start();
      
      const timer = setTimeout(() => {
        Animated.parallel([
          Animated.spring(toastOpacity, { toValue: 0, useNativeDriver: true }),
          Animated.spring(toastTranslateY, { toValue: 50, useNativeDriver: true })
        ]).start(() => setToastMessage(null));
      }, 3000);

      return () => clearTimeout(timer);
    }
  }, [toastMessage]);

  const moveAnim = useRef(new Animated.Value(0)).current;
  const spinAnim = useRef(new Animated.Value(0)).current;

  // Handle generation button animation
  useEffect(() => {
    if (isGenerating) {
      Animated.spring(moveAnim, {
        toValue: 1,
        useNativeDriver: true,
        friction: 6,
      }).start();

      Animated.loop(
        Animated.timing(spinAnim, {
          toValue: 1,
          duration: 1200,
          useNativeDriver: true,
        })
      ).start();
    } else {
      spinAnim.stopAnimation();
      spinAnim.setValue(0);
      Animated.spring(moveAnim, {
        toValue: 0,
        useNativeDriver: true,
      }).start();
    }
  }, [isGenerating, moveAnim, spinAnim]);

  // Handle views animations
  useEffect(() => {
    if (resultImage) {
      Animated.timing(inputsOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => {
        Animated.parallel([
          Animated.spring(resultOpacity, { toValue: 1, useNativeDriver: true }),
          Animated.spring(resultScale, { toValue: 1, friction: 8, tension: 40, useNativeDriver: true }),
        ]).start();
      });
    } else {
      Animated.timing(resultOpacity, { toValue: 0, duration: 200, useNativeDriver: true }).start(() => {
        resultScale.setValue(0.95);
        Animated.spring(inputsOpacity, { toValue: 1, useNativeDriver: true }).start();
      });
    }
  }, [resultImage]);

  const showToast = (message: string) => {
    setToastMessage(message);
  };

  const pickImage = async (useCamera: boolean = false) => {
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      
      let permissionResult;
      if (useCamera) {
        permissionResult = await ImagePicker.requestCameraPermissionsAsync();
      } else {
        permissionResult = await ImagePicker.requestMediaLibraryPermissionsAsync();
      }

      if (!permissionResult.granted) {
        showToast(`Permission to access ${useCamera ? 'camera' : 'gallery'} is required.`);
        return;
      }

      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ImagePicker.MediaTypeOptions.Images,
        allowsEditing: true,
        aspect: [3, 4],
        quality: 0.8,
      };

      const result = useCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      if (!result.canceled && result.assets && result.assets.length > 0) {
        setUserImage(result.assets[0].uri);
        setResultImage(null);
      }
    } catch (error) {
      console.error('Image picking error:', error);
      showToast('An error occurred while picking your image.');
    }
  };

  const activeUserImage = userImage || user?.profileImageUrl;

  /**
   * Polls a try-on job until it finishes. Returns null if the screen is closed first;
   * the job keeps running and is resumed when the user comes back to this product.
   */
  const waitForTryOn = async (jobId: string): Promise<string | null> => {
    const startedAt = Date.now();
    let consecutiveErrors = 0;

    while (isMountedRef.current) {
      if (Date.now() - startedAt > MAX_WAIT_MS) {
        throw new TryOnFailedError('This is taking too long. Please try again in a few minutes.');
      }

      try {
        const { data: job } = await aiService.getTryOnStatus(jobId);
        consecutiveErrors = 0;

        if (job.status === 'completed' && job.resultUrl) return job.resultUrl;
        if (job.status === 'failed') {
          throw new TryOnFailedError(job.error || 'Failed to generate try-on.');
        }
      } catch (error) {
        if (error instanceof TryOnFailedError) throw error;
        // A dropped status check is fine; the job is still running on the server
        consecutiveErrors += 1;
        if (consecutiveErrors >= MAX_CONSECUTIVE_POLL_ERRORS) throw error;
      }

      await new Promise((resolve) => setTimeout(resolve, POLL_INTERVAL_MS));
    }

    return null;
  };

  const followTryOnJob = async (jobId: string) => {
    setIsGenerating(true);
    setIsOverlayMinimized(false);

    try {
      const resultUrl = await waitForTryOn(jobId);
      if (!resultUrl) return;

      activeTryOnJobs.delete(id!);
      setResultImage(resultUrl);
      // Invalidate history to make sure new try-on appears in History screen instantly
      queryClient.invalidateQueries({ queryKey: ['tryOnHistory'] });
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
    } catch (error: any) {
      console.error('[TryOnScreen] Generation failed:', error);
      activeTryOnJobs.delete(id!);
      if (isMountedRef.current) {
        showToast(error?.message || 'Failed to generate try-on.');
      }
    } finally {
      if (isMountedRef.current) {
        setIsGenerating(false);
      }
    }
  };

  // Resume a try-on that was still running when the user last left this screen
  useEffect(() => {
    const pendingJobId = id ? activeTryOnJobs.get(id) : undefined;
    if (pendingJobId) followTryOnJob(pendingJobId);
  }, [id]);

  const handleGenerate = async () => {
    if (!activeUserImage || !id || !garmentUrl) return;

    let jobId: string;
    try {
      setIsGenerating(true);
      await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);

      const response = await aiService.startVirtualTryOn(
        userImage, // Pass null if they are relying on profileImageUrl, backend will handle it
        product?.productId || id,
        garmentUrl
      );
      jobId = response.data.jobId;
      activeTryOnJobs.set(id, jobId);
    } catch (error: any) {
      console.error('[TryOnScreen] Could not start try-on:', error);
      showToast(error?.message || 'Failed to start try-on.');
      setIsGenerating(false);
      return;
    }

    await followTryOnJob(jobId);
  };

  const handleSaveResult = async () => {
    if (!resultImage) return;
    try {
      // Write-only: saving a photo doesn't need read access to the whole library
      const { status } = await MediaLibrary.requestPermissionsAsync(true);
      if (status !== 'granted') {
        showToast('Photo library permission is required to save images.');
        return;
      }

      showToast('Downloading...');
      const fileUri = FileSystem.cacheDirectory + 'tryon-result-' + Date.now() + '.jpg';
      const downloadedFile = await FileSystem.downloadAsync(resultImage, fileUri);
      
      if (downloadedFile.status === 200) {
        await MediaLibrary.saveToLibraryAsync(downloadedFile.uri);
        await Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
        showToast('Image saved successfully to your gallery!');
      } else {
        showToast('Failed to download image.');
      }
    } catch (e) {
      console.error('Save error:', e);
      showToast('Failed to save image.');
    }
  };

  const handleShareResult = async () => {
    if (!resultImage) return;
    try {
      await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      const fileUri = FileSystem.cacheDirectory + 'tryon-result-share.jpg';
      const downloadedFile = await FileSystem.downloadAsync(resultImage, fileUri);
      
      if (downloadedFile.status === 200) {
        await Sharing.shareAsync(downloadedFile.uri, {
          dialogTitle: 'Share your Virtual Try-On! 👗⚡',
        });
      } else {
        showToast('Failed to download image for sharing.');
      }
    } catch (e) {
      console.error('Share error:', e);
      showToast('Failed to share.');
    }
  };

  const handleReset = async () => {
    await Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setUserImage(null);
    setResultImage(null);
  };

  if (isProductLoading) {
    return (
      <View style={[styles.loadingContainer, { backgroundColor: colors.background }]}>
        <ActivityIndicator size="large" color="#FF007F" />
        <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
          Loading outfit details...
        </Text>
      </View>
    );
  }

  const aiGradient = ['#8A2BE2', '#FF007F', '#00F0FF'] as const;
  // Black on the light empty card (white only if the app is in dark mode)
  const emptyIconColor = isDark ? '#FFFFFF' : '#000000';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      
      <Header title="Virtual Try On" showBell={false} />

      <ScrollView
        contentContainerStyle={[styles.scrollContent, { paddingBottom: insets.bottom + 40 }]}
        showsVerticalScrollIndicator={false}
      >
        {showIntro && (
          <View style={[styles.introCard, { backgroundColor: isDark ? '#1C1C28' : '#F9F9FB', borderColor: colors.border }]}>
            <View style={[styles.introHeaderRow, { justifyContent: 'space-between' }]}>
              <View style={{ flexDirection: 'row', alignItems: 'center' }}>
                <View style={[styles.introIconGlow, { backgroundColor: isDark ? '#FFFFFF' : '#000000' }]}>
                  <Ionicons name="sparkles" size={14} color={isDark ? '#000000' : '#FFFFFF'} />
                </View>
                <Text style={[styles.introTitle, { color: colors.text }]}>Virtual Try-On</Text>
              </View>
              <Pressable onPress={() => setShowIntro(false)} hitSlop={10}>
                <Ionicons name="close" size={20} color={colors.textSecondary} />
              </Pressable>
            </View>
            <Text style={[styles.introDesc, { color: colors.textSecondary }]}>
              Add a clear, front-facing photo in good light and we'll show you wearing this piece.
            </Text>
          </View>
        )}

        {!resultImage ? (
          <Animated.View style={[styles.photoSection, { opacity: inputsOpacity }]}>
            {activeUserImage ? (
              <View style={[styles.photoFrame, styles.photoFrameShadow, { borderColor: '#FF007F', backgroundColor: isDark ? '#1C1C28' : '#F1F1F5' }]}>
                <Image source={{ uri: activeUserImage }} style={styles.frameImage} contentFit="cover" transition={300} />
                <LinearGradient
                  colors={['rgba(0,0,0,0)', 'rgba(0,0,0,0.55)']}
                  style={styles.photoBottomFade}
                  pointerEvents="none"
                />
                <View style={styles.readyBadge}>
                  <Ionicons name="checkmark-circle" size={14} color="#FFFFFF" />
                  <Text style={styles.readyBadgeText}>Looking good</Text>
                </View>
                <Pressable onPress={handleReset} hitSlop={8} style={styles.clearImageButton}>
                  <Ionicons name="close" size={16} color="#FFFFFF" />
                </Pressable>
                <View style={styles.photoActionsOverlay}>
                  <Pressable onPress={() => pickImage(true)} style={styles.overlayIconButton}>
                    <Ionicons name="camera" size={20} color="#FFFFFF" />
                  </Pressable>
                  <Pressable onPress={() => pickImage(false)} style={styles.overlayIconButton}>
                    <Ionicons name="images" size={19} color="#FFFFFF" />
                  </Pressable>
                </View>
              </View>
            ) : (
              <View style={[styles.photoFrame, styles.photoFrameEmpty, { borderColor: isDark ? '#3A3A46' : '#D4D4D8', backgroundColor: isDark ? '#16161F' : '#FAFAFA' }]}>
                <View style={[styles.avatarRingOuter, { backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)' }]}>
                  <View style={[styles.avatarRingInner, { backgroundColor: isDark ? 'rgba(255,255,255,0.07)' : 'rgba(0,0,0,0.05)' }]}>
                    <Ionicons name="person" size={40} color={isDark ? 'rgba(255,255,255,0.35)' : 'rgba(0,0,0,0.25)'} />
                  </View>
                </View>
                <Text style={[styles.emptyTitle, { color: colors.text }]}>Add your photo</Text>
                <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>Upper body, facing the camera</Text>

                <View style={styles.photoActionsRow}>
                  <View style={styles.iconButtonColumn}>
                    <Pressable onPress={() => pickImage(true)} style={[styles.iconButton, styles.iconButtonOutline, { borderColor: emptyIconColor }]}>
                      <Ionicons name="camera-outline" size={24} color={emptyIconColor} />
                    </Pressable>
                    <Text style={[styles.iconButtonLabel, { color: emptyIconColor }]}>Camera</Text>
                  </View>
                  <View style={styles.iconButtonColumn}>
                    <Pressable onPress={() => pickImage(false)} style={[styles.iconButton, styles.iconButtonOutline, { borderColor: emptyIconColor }]}>
                      <Ionicons name="images-outline" size={24} color={emptyIconColor} />
                    </Pressable>
                    <Text style={[styles.iconButtonLabel, { color: emptyIconColor }]}>Gallery</Text>
                  </View>
                </View>
              </View>
            )}
          </Animated.View>
        ) : (
          <Animated.View style={[styles.resultContainer, { opacity: resultOpacity, transform: [{ scale: resultScale }] }]}>
            <Text style={[styles.cardLabel, { color: colors.textSecondary }]}>Virtual Try-On Result</Text>
            <View style={[styles.resultViewWrapper, { aspectRatio: resultAspectRatio }]}>
                <View style={[styles.resultInnerFrame, { backgroundColor: isDark ? '#12121E' : '#F1F1F5', elevation: 8, shadowColor: '#000', shadowOffset: { width: 0, height: 8 }, shadowOpacity: 0.15, shadowRadius: 20 }]}>
                  <Pressable style={StyleSheet.absoluteFill} onPress={() => setIsImageViewerVisible(true)}>
                    <Image 
                      source={{ uri: resultImage }} 
                      style={styles.resultImage} 
                      contentFit="cover" 
                      transition={400} 
                      onLoad={(e: ImageLoadEventData) => {
                        if (e.source.width && e.source.height) {
                          setResultAspectRatio(e.source.width / e.source.height);
                        }
                      }}
                    />
                  </Pressable>
                  
                  {/* Premium AI Synthesized Badge */}
                  <View style={styles.aiResultBadge}>
                    <Image source={require('../../../assets/vec.png')} style={{ width: 14, height: 14, tintColor: '#FFFFFF', marginRight: 6 }} contentFit="contain" />
                    <Text style={styles.aiResultBadgeText}>AI Synthesized</Text>
                  </View>

                  {/* Glassmorphism Floating Actions */}
                  <View style={styles.floatingActionsContainer}>
                    <Pressable onPress={handleSaveResult} style={styles.glassButtonWrapper}>
                      <BlurView intensity={isDark ? 30 : 60} tint={isDark ? "dark" : "light"} style={styles.glassButton}>
                        <Ionicons name="download-outline" size={20} color={isDark ? "#FFFFFF" : "#000000"} />
                      </BlurView>
                    </Pressable>
                    
                    <Pressable onPress={handleShareResult} style={styles.glassButtonWrapper}>
                      <BlurView intensity={isDark ? 30 : 60} tint={isDark ? "dark" : "light"} style={styles.glassButton}>
                        <Ionicons name="share-social-outline" size={20} color={isDark ? "#FFFFFF" : "#000000"} />
                      </BlurView>
                    </Pressable>
                  </View>

                </View>
            </View>
            
            <View style={styles.actionWrapper}>
              <Pressable onPress={handleReset} style={[styles.resetButton, { backgroundColor: isDark ? '#FFFFFF' : '#181a1aff' }]}>
                <Text style={[styles.resetButtonText, { color: isDark ? '#111111' : '#FFFFFF' }]}>Try Another Photo</Text>
              </Pressable>
            </View>
          </Animated.View>
        )}

        {!resultImage && (
          <View style={styles.actionWrapper}>
            <Pressable
              disabled={!activeUserImage || (isGenerating && !isOverlayMinimized)}
              onPress={isGenerating ? () => setIsOverlayMinimized(false) : handleGenerate}
              style={({ pressed }) => [styles.generateButtonContainer, (!activeUserImage) && styles.disabledBtn]}>
              <View style={[styles.getStartedButton, { backgroundColor: isDark ? '#FFFFFF' : '#181a1aff' }]}>
                
                <Animated.Text style={[styles.buttonText, { 
                  color: isDark ? '#111111' : '#FFFFFF',
                  opacity: moveAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 0] })
                }]}>
                  Generate Try On
                </Animated.Text>

                <Animated.View style={[
                  styles.arrowContainer,
                  {
                    backgroundColor: isDark ? '#111111' : '#FFFFFF',
                    transform: [
                      {
                        translateX: moveAnim.interpolate({
                          inputRange: [0, 1],
                          outputRange: [0, -((SCREEN_WIDTH - 48) / 2 - 30)]
                        })
                      },
                      {
                        scale: moveAnim.interpolate({ inputRange: [0, 1], outputRange: [1, 1.5] })
                      },
                      {
                        rotate: spinAnim.interpolate({ inputRange: [0, 1], outputRange: ['0deg', '360deg'] })
                      }
                    ]
                  }
                ]}>
                  <Image source={require('../../../assets/vec.png')} style={{ width: 18, height: 18, tintColor: isDark ? '#FFFFFF' : '#111111' }} contentFit="contain" />
                </Animated.View>

              </View>
            </Pressable>
          </View>
        )}
      </ScrollView>

      {/* Floating Alert/Toast notification */}
      <Animated.View style={[styles.toastContainer, { backgroundColor: isDark ? 'rgba(28, 28, 44, 0.95)' : 'rgba(18, 18, 18, 0.95)', opacity: toastOpacity, transform: [{ translateY: toastTranslateY }] }]}>
        <Text style={styles.toastText}>{toastMessage}</Text>
      </Animated.View>

      {resultImage && (
        <ImageViewing
          images={[{ uri: resultImage }]}
          imageIndex={0}
          visible={isImageViewerVisible}
          onRequestClose={() => setIsImageViewerVisible(false)}
          swipeToCloseEnabled={true}
          doubleTapToZoomEnabled={true}
        />
      )}

      <AITransitionOverlay
        visible={isGenerating && !isOverlayMinimized}
        steps={TRY_ON_LOADING_STEPS}
        loop
        onMinimize={() => setIsOverlayMinimized(true)}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loadingContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', padding: 20 },
  loadingText: { fontSize: 14, fontWeight: '600', fontFamily: 'Mona-Sans', marginTop: 12 },
  backButton: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center', marginLeft: -4 },
  scrollContent: { padding: 24 },
  introCard: { borderRadius: 18, padding: 16, borderWidth: 1, marginBottom: 24 },
  introHeaderRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  introIconGlow: { width: 26, height: 26, borderRadius: 13, alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  introTitle: { fontSize: 16, fontWeight: '700', fontFamily: 'Mona-Sans' },
  introDesc: { fontSize: 13, lineHeight: 18, fontFamily: 'Mona-Sans' },
  cardLabel: { fontSize: 12, fontWeight: '700', fontFamily: 'Mona-Sans', textTransform: 'uppercase', letterSpacing: 0.5, marginBottom: 10 },
  frameImage: { width: '100%', height: '100%' },
  photoSection: { alignItems: 'center', marginBottom: 8 },
  photoFrame: { width: PHOTO_FRAME_WIDTH, height: PHOTO_FRAME_WIDTH * 1.33, borderRadius: 28, borderWidth: 2, overflow: 'hidden', position: 'relative' },
  photoFrameShadow: { shadowColor: '#FF007F', shadowOpacity: 0.18, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 8 },
  photoFrameEmpty: { borderStyle: 'dashed', borderWidth: 1.5, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 20 },
  photoBottomFade: { position: 'absolute', left: 0, right: 0, bottom: 0, height: 110 },
  readyBadge: { position: 'absolute', top: 12, left: 12, flexDirection: 'row', alignItems: 'center', gap: 5, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.55)' },
  readyBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', fontFamily: 'Mona-Sans' },
  avatarRingOuter: { width: 120, height: 120, borderRadius: 60, alignItems: 'center', justifyContent: 'center', marginBottom: 18 },
  avatarRingInner: { width: 84, height: 84, borderRadius: 42, alignItems: 'center', justifyContent: 'center' },
  emptyTitle: { fontSize: 18, fontWeight: '700', fontFamily: 'Mona-Sans', marginBottom: 4 },
  emptySubtitle: { fontSize: 13, fontFamily: 'Mona-Sans', textAlign: 'center' },
  photoActionsRow: { flexDirection: 'row', gap: 28, marginTop: 28 },
  iconButtonColumn: { alignItems: 'center' },
  iconButton: { width: 58, height: 58, borderRadius: 29, alignItems: 'center', justifyContent: 'center' },
  iconButtonOutline: { borderWidth: 1.5, backgroundColor: 'transparent' },
  iconButtonLabel: { marginTop: 8, fontSize: 12, fontWeight: '600', fontFamily: 'Mona-Sans' },
  photoActionsOverlay: { position: 'absolute', bottom: 16, alignSelf: 'center', flexDirection: 'row', gap: 16 },
  overlayIconButton: { width: 46, height: 46, borderRadius: 23, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(0,0,0,0.6)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.25)' },
  clearImageButton: { position: 'absolute', top: 12, right: 12, width: 28, height: 28, borderRadius: 14, backgroundColor: 'rgba(0,0,0,0.7)', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  resultContainer: { alignItems: 'center', marginBottom: 32, width: '100%' },
  resultViewWrapper: { width: '90%', maxWidth: 500, alignItems: 'center' },
  resultInnerFrame: { width: '100%', height: '100%', borderRadius: 24, overflow: 'hidden', position: 'relative' },
  resultImage: { width: '100%', height: '100%' },
  aiResultBadge: { position: 'absolute', top: 16, left: 16, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 6, borderRadius: 20, backgroundColor: 'rgba(51, 51, 51, 0.85)', borderWidth: 1, borderColor: 'rgba(255,255,255,0.15)' },
  aiResultBadgeText: { color: '#FFFFFF', fontSize: 11, fontWeight: '700', fontFamily: 'Mona-Sans' },
  floatingActionsContainer: { position: 'absolute', bottom: 16, right: 16, flexDirection: 'row', gap: 12 },
  glassButtonWrapper: { width: 44, height: 44, borderRadius: 22, overflow: 'hidden', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.25, shadowRadius: 8, elevation: 5 },
  glassButton: { width: '100%', height: '100%', alignItems: 'center', justifyContent: 'center', borderWidth: 1, borderColor: 'rgba(255,255,255,0.2)' },
  actionWrapper: { width: '100%', marginTop: 28 },
  resetButton: { width: '100%', height: 56, borderRadius: 16, alignItems: 'center', justifyContent: 'center' },
  resetButtonText: { fontSize: 16, fontWeight: '600', fontFamily: 'Inter_600Medium' },
  generateButtonContainer: { width: '100%', height: 56, overflow: 'hidden' },
  disabledBtn: { opacity: 0.65 },
  getStartedButton: {
    width: "100%",
    height: 56,
    borderRadius: 28,
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "center",
    position: "relative",
  },
  buttonText: {
    fontSize: 16,
    fontFamily: "Inter_600Medium",
  },
  arrowContainer: {
    position: "absolute",
    right: 6,
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: "center",
    alignItems: "center",
  },
  toastContainer: { position: 'absolute', bottom: 50, left: 24, right: 24, paddingHorizontal: 20, paddingVertical: 14, borderRadius: 25, alignItems: 'center', justifyContent: 'center', shadowColor: '#000', shadowOffset: { width: 0, height: 4 }, shadowOpacity: 0.3, shadowRadius: 10, elevation: 6, zIndex: 9999 },
  toastText: { color: '#FFFFFF', fontSize: 13, fontWeight: '600', fontFamily: 'Mona-Sans', textAlign: 'center' },
});
