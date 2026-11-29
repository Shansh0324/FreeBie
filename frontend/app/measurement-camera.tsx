import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  Dimensions,
  TextInput,
  KeyboardAvoidingView,
  Platform,
  Linking,
  Keyboard,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useRouter, useLocalSearchParams } from 'expo-router';
import * as Speech from 'expo-speech';
import { setAudioModeAsync } from 'expo-audio';
import { useIsFocused } from 'expo-router';
import { ChevronLeft } from 'lucide-react-native';
import axios from 'axios';
import { WebView } from 'react-native-webview';
import Svg, { Path, Circle, Line } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { useCameraPermissions } from 'expo-camera';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { MEASUREMENT_API_URL } from '../src/config/api';
import { profileService } from '../src/api/services/profile.service';
import { getErrorMessage } from '../src/utils/errorHandler';

type Phase = 'height' | 'intro' | 'countdown' | 'front_capture' | 'left_capture' | 'right_capture' | 'analyzing';
type StatusColor = '#10B981' | '#F59E0B' | '#EF4444';

const MIN_HEIGHT_CM = 120;
const MAX_HEIGHT_CM = 230;

/** Response of the measurement service's POST /measurements */
type MeasurementResult = {
  measurements: Record<string, number>;
  body_type?: string;
  recommended_sizes?: Record<string, string>;
  confidence?: number;
};

const describeMeasurementError = (error: unknown): string => {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') {
      return 'The analysis took too long. Please try again.';
    }
    if (!error.response) {
      const hint = __DEV__ ? `\n\nDev: check that the measurement service is running at ${MEASUREMENT_API_URL}.` : '';
      return `The measurement service is unavailable right now. Please try again later.${hint}`;
    }
    if (error.response.status === 400 || error.response.status === 422) {
      const detail = (error.response.data as any)?.detail;
      const reason = typeof detail === 'string' && detail ? ` (${detail})` : '';
      return `We couldn't measure you from this scan${reason}. Make sure your whole body is visible and well lit, then try again.`;
    }
    return 'The measurement service ran into a problem. Please try again later.';
  }
  return 'Something went wrong while analyzing your scan. Please try again.';
};

const MEDIA_PIPE_HTML = `
<!DOCTYPE html>
<html>
<head>
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <style>
    html, body { margin: 0; padding: 0; width: 100%; height: 100%; background: #000; overflow: hidden; }
    video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: contain; transform: scaleX(-1); }
    canvas { display: none; }
    #status { display: none; }
  </style>
</head>
<body>
  <div id="status">Loading AI Engine...</div>
  <video id="video" autoplay playsinline></video>
  <canvas id="canvas"></canvas>

  <script type="module">
    import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3";

    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const status = document.getElementById('status');
    let poseLandmarker;

    async function init() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ 
          video: { facingMode: "user" } 
        });
        video.srcObject = stream;

        // Force 1X zoom — override any default zoom the phone applies
        const track = stream.getVideoTracks()[0];
        const caps = track.getCapabilities ? track.getCapabilities() : {};
        if (caps.zoom) {
          await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] });
        }
        
        const vision = await FilesetResolver.forVisionTasks("https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/wasm");
        poseLandmarker = await PoseLandmarker.createFromOptions(vision, {
          baseOptions: {
            modelAssetPath: "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
            delegate: "GPU"
          },
          runningMode: "VIDEO",
          numPoses: 1
        });

        status.style.display = 'none';
        video.addEventListener('loadeddata', predictWebcam);
      } catch (err) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'error', data: err.toString() }));
      }
    }

    let lastVideoTime = -1;
    let lastMessageTime = 0;
    
    function predictWebcam() {
      if (video.currentTime !== lastVideoTime && poseLandmarker) {
        lastVideoTime = video.currentTime;
        const results = poseLandmarker.detectForVideo(video, performance.now());
        
        // THROTTLE MESSAGE PASSING TO REDUCE LAG (~15fps is plenty for skeleton overlay)
        const now = Date.now();
        if (now - lastMessageTime > 66) {
          lastMessageTime = now;
          if (results.landmarks && results.landmarks.length > 0) {
            // Send only the landmarks we actually use (0, 11-16, 23-28) to reduce payload
            const needed = [0,11,12,13,14,15,16,23,24,25,26,27,28];
            const slim = {};
            needed.forEach(i => { if(results.landmarks[0][i]) slim[i] = { x: Math.round(results.landmarks[0][i].x*1000)/1000, y: Math.round(results.landmarks[0][i].y*1000)/1000 }; });
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pose', data: slim }));
          } else {
            window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'pose', data: null }));
          }
        }
      }
      requestAnimationFrame(predictWebcam);
    }

    window.addEventListener('message', (event) => {
      const data = event.data;
      if (data === 'capture') {
        const MAX_DIM = 480;
        const scale = Math.min(MAX_DIM / video.videoWidth, MAX_DIM / video.videoHeight, 1);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.2);
        window.ReactNativeWebView.postMessage(JSON.stringify({ type: 'capture', data: dataUrl }));
      }
    });

    init();
  </script>
</body>
</html>
`;

export default function MeasurementCameraScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ conversationId?: string }>();
  const conversationId = typeof params.conversationId === 'string' ? params.conversationId : '';

  const [permission, requestPermission] = useCameraPermissions();

  const insets = useSafeAreaInsets();
  const webviewRef = useRef<WebView>(null);
  const [phase, setPhase] = useState<Phase>('height');
  const [heightInput, setHeightInput] = useState('');
  const [heightError, setHeightError] = useState<string | null>(null);
  const [heightCm, setHeightCm] = useState<number | null>(null);
  const [scanError, setScanError] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [livePose, setLivePose] = useState<any>(null);

  // Advanced Analysis State
  const [score, setScore] = useState<number>(0);
  const [statusColor, setStatusColor] = useState<StatusColor>('#EF4444');
  const [feedbackText, setFeedbackText] = useState('Initializing AI Tracking...');
  const [countdown, setCountdown] = useState<number | null>(null);

  const lastSpokenRef = useRef<number>(0);
  const lastPromptRef = useRef<string>('');
  const smoothedScoreRef = useRef<number>(0);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoTriggerRef = useRef<boolean>(false);
  const phaseRef = useRef<Phase>('height');
  const smoothedPoseRef = useRef<any>(null); // EMA-smoothed landmarks
  const mountedRef = useRef(true);
  const heightCmRef = useRef<number | null>(null);
  heightCmRef.current = heightCm;

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
      Speech.stop();
    };
  }, []);

  // Keep phaseRef in sync
  useEffect(() => { phaseRef.current = phase; }, [phase]);

  const base64s = useRef<{ front: string | null; left: string | null; right: string | null }>({
    front: null, left: null, right: null
  });

  // Initialize Audio mode to ensure Speech plays even if the hardware silent switch is on
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: false,
      interruptionMode: 'duckOthers',
    }).catch(() => {
      // Speech still works; it just follows the silent switch
    });
  }, []);

  const speak = useCallback((text: string, force = false): Promise<void> => {
    return new Promise((resolve) => {
      const now = Date.now();
      if (!force && text === lastPromptRef.current && now - lastSpokenRef.current < 6000) {
        resolve();
        return;
      }
      if (!force && now - lastSpokenRef.current < 4000) {
        resolve();
        return;
      }

      lastPromptRef.current = text;
      lastSpokenRef.current = now;

      Speech.stop();
      Speech.speak(text, { 
        rate: 0.85,
        onDone: () => resolve(),
        onStopped: () => resolve(),
        onError: () => resolve()
      });
    });
  }, []);

  // Speak the intro prompt once camera is ready and permission is granted
  const isFocused = useIsFocused();
  useEffect(() => {
    if (permission?.granted && isFocused && phase === 'intro' && !scanError) {
      const timer = setTimeout(() => {
        speak('Please stand in front of the camera with your full body visible. Keep your arms by your side.', true);
      }, 2000);
      return () => clearTimeout(timer);
    }
  }, [speak, permission?.granted, isFocused, phase, scanError]);

  const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

  // ─── Pose Validation Heuristics Engine ───
  const analyzePose = useCallback((landmarks: any[]) => {
    if (!landmarks) {
      return { score: 0, color: '#EF4444' as StatusColor, text: 'No body detected', voice: 'Please step into frame so I can see you.' };
    }

    const nose = landmarks[0] || landmarks['0'];
    const lS = landmarks[11] || landmarks['11'];
    const rS = landmarks[12] || landmarks['12'];
    const lE = landmarks[13] || landmarks['13'];
    const rE = landmarks[14] || landmarks['14'];
    const lW = landmarks[15] || landmarks['15'];
    const rW = landmarks[16] || landmarks['16'];
    const lH = landmarks[23] || landmarks['23'];
    const rH = landmarks[24] || landmarks['24'];
    const lA = landmarks[27] || landmarks['27'];
    const rA = landmarks[28] || landmarks['28'];

    // 1. Visibility
    if (!nose || !lS || !rS || !lH || !rH || !lA || !rA) {
      return { score: 10, color: '#EF4444' as StatusColor, text: 'Full Body Required', voice: 'Please ensure your entire body is visible.' };
    }

    // 2. Distance
    const bodyHeight = ((lA.y + rA.y) / 2) - nose.y;
    if (bodyHeight > 0.88) {
      return { score: 35, color: '#F59E0B' as StatusColor, text: 'Move Back', voice: 'Please move slightly backward.' };
    }
    if (bodyHeight < 0.40) {
      return { score: 35, color: '#F59E0B' as StatusColor, text: 'Move Closer', voice: 'Please move slightly closer.' };
    }

    // 3. Arms Blocking
    const leftHipX = Math.min(lH.x, rH.x);
    const rightHipX = Math.max(lH.x, rH.x);
    const isBlocking = (pt: any) => pt.x > leftHipX && pt.x < rightHipX && pt.y > Math.min(lS.y, rS.y) && pt.y < Math.max(lH.y, rH.y);
    if (isBlocking(lW) || isBlocking(rW) || isBlocking(lE) || isBlocking(rE)) {
      return { score: 55, color: '#F59E0B' as StatusColor, text: 'Relax Arms', voice: 'Please keep your arms by your side.' };
    }

    // 4. Leaning
    const midSX = (lS.x + rS.x) / 2;
    const midHX = (lH.x + rH.x) / 2;
    if (Math.abs(midSX - midHX) > 0.05) {
      return { score: 65, color: '#F59E0B' as StatusColor, text: 'Center Your Position', voice: 'Please stand upright.' };
    }

    // 5. Slouching
    const shoulderWidth = Math.abs(lS.x - rS.x);
    if (shoulderWidth < 0.12 && bodyHeight > 0.5) {
      return { score: 75, color: '#F59E0B' as StatusColor, text: 'Stand Straight', voice: 'Please straighten your shoulders.' };
    }

    // All checks passed
    return { score: 96, color: '#10B981' as StatusColor, text: 'Perfectly Aligned', voice: '' };
  }, []);

  // ─── Live Pose Analysis Effect ───
  useEffect(() => {
    if ((phase !== 'intro' && phase !== 'countdown') || scanError) return;
    const result = analyzePose(livePose);

    // EMA Smoothing (alpha = 0.3) for responsive yet smooth score transitions
    smoothedScoreRef.current = (smoothedScoreRef.current * 0.7) + (result.score * 0.3);
    const finalScore = Math.round(smoothedScoreRef.current);

    setScore(finalScore);
    setStatusColor(result.color);
    setFeedbackText(result.text);
    
    // Only speak pose corrections if we are in the intro phase, not during countdown
    if (result.voice && phase === 'intro') {
      speak(result.voice);
    }

    // AUTO-TRIGGER: Start 5-second countdown when score hits 90+
    if (finalScore >= 90 && phase === 'intro' && !autoTriggerRef.current) {
      autoTriggerRef.current = true;
      startCountdown();
    }

    // CANCEL: If user moves out of alignment during countdown, cancel it
    if (finalScore < 80 && phase === 'countdown') {
      cancelCountdown();
    }
  }, [livePose, phase, scanError]);

  // ─── Countdown Logic ───
  const startCountdown = () => {
    setPhase('countdown');
    setCountdown(5);
    speak('Hold still. Capture starting in 5 seconds.', true);

    let sec = 5;
    countdownTimerRef.current = setInterval(() => {
      if (!mountedRef.current) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        return;
      }
      sec--;
      if (sec <= 0) {
        if (countdownTimerRef.current) clearInterval(countdownTimerRef.current);
        countdownTimerRef.current = null;
        setCountdown(null);
        beginCaptureSequence();
      } else {
        setCountdown(sec);
        if (sec <= 3) {
          Speech.stop();
          Speech.speak(String(sec), { rate: 1.0 });
        }
      }
    }, 1000);
  };

  const cancelCountdown = () => {
    if (countdownTimerRef.current) {
      clearInterval(countdownTimerRef.current);
      countdownTimerRef.current = null;
    }
    setCountdown(null);
    setPhase('intro');
    autoTriggerRef.current = false;
    speak('Alignment lost. Please re-position yourself.', true);
  };

  // ─── Capture Sequence ───
  const beginCaptureSequence = async () => {
    base64s.current = { front: null, left: null, right: null };

    setPhase('front_capture');
    setStatusColor('#10B981');
    setFeedbackText('Capturing front view...');
    await speak('Capturing front view. Hold still.', true);
    await delay(1500);
    if (!mountedRef.current) return;
    await captureFrame('front');
    if (!mountedRef.current) return;

    setPhase('left_capture');
    setStatusColor('#F59E0B');
    setFeedbackText('Turn to your left side.');
    await speak('Now, turn to your left side and hold still.', true);
    await delay(4000);
    if (!mountedRef.current) return;
    await captureFrame('left');
    if (!mountedRef.current) return;

    setPhase('right_capture');
    setStatusColor('#F59E0B');
    setFeedbackText('Turn to your right side.');
    await speak('Finally, turn to your right side and hold still.', true);
    await delay(4000);
    if (!mountedRef.current) return;
    await captureFrame('right');
    if (!mountedRef.current) return;

    setPhase('analyzing');
    await speak('Capture complete. Analyzing your measurements.', true);
    if (!mountedRef.current) return;
    await submitMeasurements();
  };

  const failScan = (message: string) => {
    if (!mountedRef.current) return;
    Speech.stop();
    setIsLoading(false);
    setScanError(message);
  };

  const restartScan = () => {
    base64s.current = { front: null, left: null, right: null };
    autoTriggerRef.current = false;
    smoothedScoreRef.current = 0;
    setScore(0);
    setCountdown(null);
    setScanError(null);
    setFeedbackText('Initializing AI Tracking...');
    setPhase('intro');
  };

  const confirmHeight = () => {
    const value = Number(heightInput.replace(',', '.').trim());
    if (!heightInput.trim() || !Number.isFinite(value)) {
      setHeightError('Enter your height in centimetres.');
      return;
    }
    if (value < MIN_HEIGHT_CM || value > MAX_HEIGHT_CM) {
      setHeightError(`Height must be between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm.`);
      return;
    }
    Keyboard.dismiss();
    setHeightError(null);
    setHeightCm(Math.round(value * 10) / 10);
    setPhase('intro');
  };

  const captureFrame = async (target: 'front' | 'left' | 'right') => {
    return new Promise<void>((resolve) => {
      webviewRef.current?.injectJavaScript(`window.postMessage('capture', '*'); true;`);
      const check = setInterval(() => {
        if (base64s.current[target] !== null) {
          clearInterval(check);
          resolve();
        }
      }, 200);
      // Safety timeout: resolve after 3 seconds even if capture didn't land
      setTimeout(() => { clearInterval(check); resolve(); }, 3000);
    });
  };

  const submitMeasurements = async () => {
    const { front, left, right } = base64s.current;
    const height = heightCmRef.current;
    if (!front || !left || !right) {
      failScan("We couldn't capture all three views. Please try again.");
      return;
    }
    if (!height) {
      failScan('Enter your height before scanning.');
      return;
    }

    setIsLoading(true);
    try {
      // The measurement service is separate from the FreeBie API: plain axios, never the app's token
      const response = await axios.post<MeasurementResult>(
        `${MEASUREMENT_API_URL}/measurements`,
        {
          height_cm: height,
          scan_id: `scan_${Date.now()}`,
          front_frame: front,
          left_frame: left,
          right_frame: right,
        },
        { timeout: 60000 }
      );

      const result = response.data;
      if (!result || typeof result.measurements !== 'object' || !result.measurements) {
        failScan('The measurement service returned an unexpected response. Please try again.');
        return;
      }

      const scan = {
        measurements: result.measurements,
        recommended_sizes: result.recommended_sizes ?? {},
        body_type: result.body_type,
        confidence: result.confidence,
      };

      try {
        await profileService.saveMeasurements({ ...scan, height_cm: height });
      } catch (saveError) {
        Alert.alert(
          'Measurements not saved',
          `Your results are ready, but they couldn't be saved to your profile. ${getErrorMessage(saveError)}`
        );
      }

      if (!mountedRef.current) return;
      router.replace({
        pathname: '/measurement-details',
        params: {
          data: JSON.stringify({ raw_measurements: scan.measurements, ...scan, height_cm: height }),
          conversationId,
        },
      });
    } catch (e) {
      failScan(describeMeasurementError(e));
    } finally {
      if (mountedRef.current) setIsLoading(false);
    }
  };

  const handleWebviewMessage = useCallback((event: any) => {
    try {
      const parsed = JSON.parse(event.nativeEvent.data);
      if (parsed.type === 'pose') {
        const raw = parsed.data;
        if (!raw) { setLivePose(null); return; }
        // EMA smooth each landmark position (alpha=0.35) to eliminate jitter
        const prev = smoothedPoseRef.current;
        if (prev) {
          const smoothed: any = {};
          for (const k of Object.keys(raw)) {
            if (prev[k]) {
              smoothed[k] = { x: prev[k].x * 0.65 + raw[k].x * 0.35, y: prev[k].y * 0.65 + raw[k].y * 0.35 };
            } else {
              smoothed[k] = raw[k];
            }
          }
          smoothedPoseRef.current = smoothed;
          setLivePose(smoothed);
        } else {
          smoothedPoseRef.current = raw;
          setLivePose(raw);
        }
      } else if (parsed.type === 'error') {
        failScan("The camera couldn't start. Check your internet connection and try again.");
      } else if (parsed.type === 'capture') {
        const b64 = parsed.data.split(',')[1];
        const currentPhase = phaseRef.current;
        if (currentPhase === 'front_capture') base64s.current.front = b64;
        else if (currentPhase === 'left_capture') base64s.current.left = b64;
        else if (currentPhase === 'right_capture') base64s.current.right = b64;
      }
    } catch (e) { }
  }, []);

  // ─── Permission Gates ───
  if (!permission) {
    return <View style={styles.fullScreen}><ActivityIndicator color="#FFF" style={{ marginTop: 50 }} /></View>;
  }

  if (!permission.granted) {
    const canAsk = permission.canAskAgain !== false;
    return (
      <View style={[styles.fullScreen, styles.gateContainer, { paddingTop: insets.top + 10 }]}>
        <StatusBar style="light" backgroundColor="transparent" translucent />
        <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, styles.gateBack, { top: insets.top + 16 }]}>
          <ChevronLeft color="#FFF" size={26} />
        </TouchableOpacity>
        <Text style={styles.gateTitle}>Camera access needed</Text>
        <Text style={styles.gateText}>
          {canAsk
            ? 'The body scan uses your front camera to take three photos for your measurements.'
            : 'Camera access is turned off for this app. Enable it in Settings to take a body scan.'}
        </Text>
        <TouchableOpacity
          style={styles.primaryBtn}
          onPress={() => (canAsk ? requestPermission() : Linking.openSettings())}
        >
          <Text style={styles.primaryBtnText}>{canAsk ? 'Allow Camera' : 'Open Settings'}</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (phase === 'height') {
    return (
      <View style={[styles.fullScreen, { paddingTop: insets.top + 10 }]}>
        <StatusBar style="light" backgroundColor="transparent" translucent />
        <KeyboardAvoidingView
          style={styles.gateContainer}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <TouchableOpacity onPress={() => router.back()} style={[styles.backBtn, styles.gateBack, { top: 16 }]}>
            <ChevronLeft color="#FFF" size={26} />
          </TouchableOpacity>
          <Text style={styles.gateTitle}>Your height</Text>
          <Text style={styles.gateText}>
            Your height is used to convert the scan into accurate measurements.
          </Text>
          <View style={[styles.heightInputRow, heightError ? { borderColor: '#EF4444' } : null]}>
            <TextInput
              style={styles.heightInput}
              value={heightInput}
              onChangeText={(text) => {
                setHeightInput(text.replace(/[^0-9.,]/g, ''));
                if (heightError) setHeightError(null);
              }}
              placeholder="175"
              placeholderTextColor="rgba(255,255,255,0.35)"
              keyboardType="decimal-pad"
              maxLength={5}
              autoFocus
              returnKeyType="done"
              onSubmitEditing={confirmHeight}
              selectionColor="#FFF"
            />
            <Text style={styles.heightUnit}>cm</Text>
          </View>
          {heightError ? (
            <Text style={styles.heightError}>{heightError}</Text>
          ) : (
            <Text style={styles.heightHint}>{`Between ${MIN_HEIGHT_CM} and ${MAX_HEIGHT_CM} cm`}</Text>
          )}
          <TouchableOpacity style={styles.primaryBtn} onPress={confirmHeight}>
            <Text style={styles.primaryBtnText}>Continue</Text>
          </TouchableOpacity>
        </KeyboardAvoidingView>
      </View>
    );
  }

  // ─── Main Render ───
  return (
    <View style={styles.fullScreen}>
      <StatusBar style="light" backgroundColor="transparent" translucent />
      <WebView
        ref={webviewRef}
        source={{ html: MEDIA_PIPE_HTML, baseUrl: 'https://localhost' }}
        style={styles.webview}
        onMessage={handleWebviewMessage}
        mediaPlaybackRequiresUserAction={false}
        allowsInlineMediaPlayback={true}
        javaScriptEnabled={true}
        domStorageEnabled={true}
        originWhitelist={['*']}
        mediaCapturePermissionGrantType="grant"
      />

      <View style={[styles.overlay, { paddingTop: insets.top + 10, paddingBottom: insets.bottom + 10 }]} pointerEvents="box-none">
        {/* Modern Glass Header */}
        <BlurView intensity={50} tint="dark" style={styles.header}>
          <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
            <ChevronLeft color="#FFF" size={26} />
          </TouchableOpacity>
          <View style={styles.scoreContainer}>
            <Text style={styles.scoreLabel}>Pose Quality</Text>
            <Text style={[styles.scoreValue, { color: statusColor, textShadowColor: statusColor, textShadowRadius: 8 }]}>
              {score}%
            </Text>
          </View>
        </BlurView>

        {/* Center: Silhouette + Skeleton + Countdown */}
        <View style={styles.centerContainer} pointerEvents="none">
          {/* Silhouette Guide */}
          <View style={styles.svgContainer}>
            <Svg height="100%" width="100%" viewBox="0 0 100 100" preserveAspectRatio="xMidYMid meet">
              <Path
                d="M50 5 C40 5, 40 18, 50 18 C60 18, 60 5, 50 5 Z M35 25 L65 25 L75 55 L65 55 L60 35 L60 65 L70 98 L50 98 L50 70 L50 98 L30 98 L40 65 L40 35 L35 55 L25 55 Z"
                stroke={statusColor}
                strokeWidth="1"
                fill="none"
                strokeDasharray="4 4"
                opacity={0.25}
              />
            </Svg>
          </View>

          {/* Lightweight Skeleton (no blur filters) */}
          {livePose && (
            <View style={styles.skeletonContainer}>
              <Svg height="100%" width="100%" style={{ transform: [{ scaleX: -1 }] }}>
                {[
                  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
                  [11, 23], [12, 24], [23, 24],
                  [23, 25], [25, 27], [24, 26], [26, 28]
                ].map(([start, end], idx) => {
                  const p1 = livePose[start] || livePose[String(start)];
                  const p2 = livePose[end] || livePose[String(end)];
                  if (p1 && p2) {
                    return <Line key={`l-${idx}`} x1={`${p1.x * 100}%`} y1={`${p1.y * 100}%`} x2={`${p2.x * 100}%`} y2={`${p2.y * 100}%`} stroke={statusColor} strokeWidth="3" strokeLinecap="round" opacity={0.8} />;
                  }
                  return null;
                })}
                {[0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28].map((i) => {
                  const lm = livePose[i] || livePose[String(i)];
                  if (lm) {
                    return <Circle key={`c-${i}`} cx={`${lm.x * 100}%`} cy={`${lm.y * 100}%`} r="4" fill="#FFF" opacity={0.9} />;
                  }
                  return null;
                })}
              </Svg>
            </View>
          )}

          {/* Premium Countdown Overlay */}
          {countdown !== null && (
            <BlurView intensity={60} tint="dark" style={styles.countdownContainer}>
              <LinearGradient colors={['rgba(16, 185, 129, 0.4)', 'transparent']} style={styles.countdownGradient} />
              <Text style={styles.countdownNumber}>{countdown}</Text>
              <Text style={styles.countdownLabel}>HOLD STILL</Text>
            </BlurView>
          )}
        </View>

        {/* Floating Glass Footer */}
        <BlurView intensity={70} tint="dark" style={styles.footer}>
          <View style={[styles.badge, { backgroundColor: statusColor + '30', borderColor: statusColor + '80' }]}>
            <Text style={[styles.badgeText, { color: statusColor, textShadowColor: statusColor, textShadowRadius: 5 }]}>{feedbackText}</Text>
          </View>
          <Text style={styles.hintText}>
            {phase === 'intro' ? 'Align your full body inside the silhouette guide' : 'Stay perfectly still while we capture...'}
          </Text>
        </BlurView>

        {/* Elegant Loading Screen */}
        {isLoading && (
          <BlurView intensity={100} tint="dark" style={styles.loadingOverlay}>
            <LinearGradient colors={['rgba(16, 185, 129, 0.2)', 'transparent']} style={StyleSheet.absoluteFill} />
            <ActivityIndicator size="large" color="#10B981" />
            <Text style={styles.loadingTitle}>Processing Scan</Text>
            <Text style={styles.loadingSub}>Tailoring your digital measurements...</Text>
          </BlurView>
        )}

        {scanError && (
          <BlurView intensity={100} tint="dark" style={[styles.loadingOverlay, { paddingHorizontal: 30 }]}>
            <Text style={styles.loadingTitle}>Scan failed</Text>
            <Text style={[styles.loadingSub, styles.errorMessage]}>{scanError}</Text>
            <TouchableOpacity style={[styles.primaryBtn, { marginTop: 28 }]} onPress={restartScan}>
              <Text style={styles.primaryBtnText}>Scan Again</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => { restartScan(); setPhase('height'); }}>
              <Text style={styles.secondaryBtnText}>Change Height</Text>
            </TouchableOpacity>
            <TouchableOpacity style={styles.secondaryBtn} onPress={() => router.back()}>
              <Text style={styles.secondaryBtnText}>Go Back</Text>
            </TouchableOpacity>
          </BlurView>
        )}
      </View>
    </View>
  );
}

const { width: SCREEN_W, height: SCREEN_H } = Dimensions.get('screen');

const styles = StyleSheet.create({
  fullScreen: {
    position: 'absolute',
    top: 0, left: 0,
    width: SCREEN_W,
    height: SCREEN_H,
    backgroundColor: '#000',
    zIndex: 999,
  },
  webview: {
    position: 'absolute',
    top: 0, left: 0,
    width: SCREEN_W,
    height: SCREEN_H,
    backgroundColor: 'transparent',
  },
  overlay: {
    position: 'absolute',
    top: 0, left: 0,
    width: SCREEN_W,
    height: SCREEN_H,
    zIndex: 10,
    justifyContent: 'space-between',
    backgroundColor: 'transparent',
    paddingHorizontal: 16,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 14,
    marginTop: 10,
    borderRadius: 24,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)'
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center' },
  scoreContainer: { alignItems: 'flex-end' },
  scoreLabel: { color: 'rgba(255,255,255,0.6)', fontSize: 11, fontWeight: '600', textTransform: 'uppercase', letterSpacing: 0.5 },
  scoreValue: { fontSize: 26, fontWeight: '900', marginTop: -2 },
  centerContainer: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  svgContainer: { width: '100%', height: '85%', position: 'absolute' },
  skeletonContainer: { ...StyleSheet.absoluteFill },
  countdownContainer: {
    width: 140, height: 140, borderRadius: 70,
    borderWidth: 1, borderColor: 'rgba(16, 185, 129, 0.5)',
    justifyContent: 'center', alignItems: 'center',
    overflow: 'hidden'
  },
  countdownGradient: { ...StyleSheet.absoluteFill },
  countdownNumber: { color: '#FFF', fontSize: 56, fontWeight: '900', textShadowColor: '#000', textShadowRadius: 10 },
  countdownLabel: { color: '#10B981', fontSize: 13, fontWeight: '800', marginTop: -2, letterSpacing: 1 },
  footer: {
    padding: 24,
    alignItems: 'center',
    marginBottom: 30,
    borderRadius: 28,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.1)'
  },
  badge: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 30,
    borderWidth: 1,
  },
  badgeText: { fontSize: 17, fontWeight: '800', textAlign: 'center' },
  hintText: { color: 'rgba(255,255,255,0.6)', fontSize: 14, fontWeight: '500', marginTop: 14, textAlign: 'center', letterSpacing: 0.3 },
  loadingOverlay: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center', zIndex: 100 },
  loadingTitle: { color: '#FFF', fontSize: 24, fontWeight: '800', marginTop: 24, letterSpacing: 0.5 },
  loadingSub: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '500', marginTop: 8 },
  errorMessage: { textAlign: 'center', lineHeight: 22, marginTop: 12 },
  gateContainer: { flex: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 30 },
  gateBack: { position: 'absolute', left: 20 },
  gateTitle: { color: '#FFF', fontSize: 26, fontWeight: '800', textAlign: 'center' },
  gateText: { color: 'rgba(255,255,255,0.7)', fontSize: 15, lineHeight: 22, textAlign: 'center', marginTop: 12, marginBottom: 28 },
  heightInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: 'rgba(255,255,255,0.25)',
    borderRadius: 20,
    paddingHorizontal: 24,
    paddingVertical: 10,
    minWidth: 200,
    justifyContent: 'center',
  },
  heightInput: { color: '#FFF', fontSize: 40, fontWeight: '700', minWidth: 90, textAlign: 'center', paddingVertical: 4 },
  heightUnit: { color: 'rgba(255,255,255,0.6)', fontSize: 20, fontWeight: '600', marginLeft: 8 },
  heightHint: { color: 'rgba(255,255,255,0.5)', fontSize: 13, marginTop: 10 },
  heightError: { color: '#EF4444', fontSize: 13, marginTop: 10, textAlign: 'center' },
  primaryBtn: { backgroundColor: '#FFF', paddingVertical: 16, paddingHorizontal: 40, borderRadius: 30, marginTop: 28, minWidth: 220, alignItems: 'center' },
  primaryBtnText: { color: '#000', fontSize: 17, fontWeight: '700' },
  secondaryBtn: { paddingVertical: 14, paddingHorizontal: 40, marginTop: 6, minWidth: 220, alignItems: 'center' },
  secondaryBtnText: { color: 'rgba(255,255,255,0.8)', fontSize: 16, fontWeight: '600' },
});
