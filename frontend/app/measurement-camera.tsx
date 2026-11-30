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
import { ChevronLeft, Check, Circle as CircleIcon, ArrowLeft, ArrowRight } from 'lucide-react-native';
import axios from 'axios';
import { WebView } from 'react-native-webview';
import Svg, { Circle, Line } from 'react-native-svg';
import { StatusBar } from 'expo-status-bar';
import { useCameraPermissions } from 'expo-camera';
import { BlurView } from 'expo-blur';
import { LinearGradient } from 'expo-linear-gradient';
import { MEASUREMENT_API_URL } from '../src/config/api';
import { profileService } from '../src/api/services/profile.service';
import { getErrorMessage } from '../src/utils/errorHandler';
import { logger } from '../src/utils/logger';

type Phase = 'height' | 'intro' | 'countdown' | 'front_capture' | 'left_capture' | 'right_capture' | 'analyzing';
type PoseCheck = { label: string; ok: boolean };

const STEPS = ['Front', 'Left side', 'Right side'];
const stepIndex = (phase: Phase): number =>
  phase === 'left_capture' ? 1 : phase === 'right_capture' ? 2 : phase === 'analyzing' ? 3 : 0;

/**
 * Where the camera image sits on screen. The WebView video fills the screen (object-fit: cover),
 * so the image is scaled up and centred, and its edges may run off screen.
 */
const videoRectFor = (aspect: number, screenW: number, screenH: number) => {
  const width = Math.max(screenW, screenH * aspect);
  const height = width / aspect;
  return { left: (screenW - width) / 2, top: (screenH - height) / 2, width, height };
};

// Body lines drawn over the camera, feet included so users can see their feet are tracked
const BONES = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 29], [29, 31], [27, 31], [28, 30], [30, 32], [28, 32],
];
const JOINTS = [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28, 31, 32];
type StatusColor = '#10B981' | '#F59E0B' | '#EF4444';

const MIN_ARM_ANGLE_DEG = 12;
// Turned sideways, the shoulders overlap: their horizontal gap is small next to the torso's length
const MAX_SIDE_SHOULDER_RATIO = 0.35;
const SIDE_VIEW_HOLD_MS = 700;
const SIDE_VIEW_TIMEOUT_MS = 15000;
const COUNTDOWN_SECONDS = 3;
// Manual mode (no body tracking): time to walk back before the front photo, and to turn for each side
const MANUAL_COUNTDOWN_SECONDS = 10;
const MANUAL_SIDE_DELAY_MS = 5000;
// Offer manual photos if no body has been tracked this long after the camera is ready
const NO_POSE_FALLBACK_MS = 10000;

/** Whole body in frame and turned sideways (used to time the side photos). */
const isSideView = (pose: any, aspect: number): boolean => {
  const g = poseGeometry(pose, aspect);
  return !!g && g.headInFrame && g.feetInFrame && g.bigEnough && g.shoulderRatio < MAX_SIDE_SHOULDER_RATIO;
};

// Nose-to-ankle share of the frame height; smaller than this and the photo loses too much detail
const MIN_BODY_HEIGHT = 0.3;
// Facing the camera, shoulder width is ~0.7x the torso length; sideways it drops below 0.35
const MIN_FRONT_SHOULDER_RATIO = 0.45;
const MAX_TORSO_TILT_DEG = 12;

/**
 * Framing measured from body proportions, so it works with the phone at any height or distance.
 * MediaPipe always returns every landmark, guessing past the edge for parts out of view, so
 * "in frame" means the head top and the toes land inside 0..1, not that the points exist.
 */
function poseGeometry(p: any, aspect: number) {
  const nose = p?.[0], lS = p?.[11], rS = p?.[12], lH = p?.[23], rH = p?.[24], lA = p?.[27], rA = p?.[28];
  if (!nose || !lS || !rS || !lH || !rH || !lA || !rA) return null;
  const shoulderY = (lS.y + rS.y) / 2;
  const hipY = (lH.y + rH.y) / 2;
  const torso = Math.abs(hipY - shoulderY);
  // x is a fraction of the width: multiply by aspect to compare it with y distances
  const shoulderWidth = Math.abs(lS.x - rS.x) * aspect;
  const torsoTilt = (Math.atan2(Math.abs((lS.x + rS.x) / 2 - (lH.x + rH.x) / 2) * aspect, torso) * 180) / Math.PI;
  const feet = [27, 28, 29, 30, 31, 32].map((i) => p[i]).filter(Boolean);
  const headTop = nose.y - 0.6 * (shoulderY - nose.y);
  return {
    headInFrame: headTop > 0,
    feetInFrame: Math.max(...feet.map((f: any) => f.y)) < 1 && Math.min(...feet.map((f: any) => f.x)) > 0 && Math.max(...feet.map((f: any) => f.x)) < 1,
    bigEnough: (lA.y + rA.y) / 2 - nose.y >= MIN_BODY_HEIGHT,
    shoulderRatio: torso > 0 ? shoulderWidth / torso : 0,
    upright: torsoTilt <= MAX_TORSO_TILT_DEG,
  };
}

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
      // The service explains what to fix (cropped, too dark, not turned sideways...) in a full sentence
      const detail = (error.response.data as any)?.detail;
      return typeof detail === 'string' && detail
        ? detail
        : "We couldn't measure you from this scan. Make sure your whole body is visible and well lit, then try again.";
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
    video { position: absolute; top: 0; left: 0; width: 100%; height: 100%; object-fit: cover; transform: scaleX(-1); }
    canvas { display: none; }
    #status { display: none; }
  </style>
</head>
<body>
  <div id="status">Loading AI Engine...</div>
  <video id="video" autoplay playsinline muted></video>
  <canvas id="canvas"></canvas>

  <script type="module">
    import { PoseLandmarker, FilesetResolver } from "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35/vision_bundle.mjs";

    const MEDIAPIPE = "https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.35";
    const MODELS = [
      "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task",
      "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task",
    ];
    // Landmarks the app uses: nose, arms, hips, legs, and 29-32 heels/toes (are the feet really in the picture?)
    const NEEDED = [0,11,12,13,14,15,16,23,24,25,26,27,28,29,30,31,32];
    const DETECT_EVERY_MS = 66; // ~15 detections a second is plenty for guidance

    const video = document.getElementById('video');
    const canvas = document.getElementById('canvas');
    const status = document.getElementById('status');
    const post = (msg) => window.ReactNativeWebView.postMessage(JSON.stringify(msg));

    let vision, landmarker, delegate = '', modelIndex = 0, switching = false;
    let stream, restarting = false;
    let lastTimestamp = 0, lastDetectAt = 0, consecutiveErrors = 0, lastError = '';
    // Counters for the once-a-second diagnostics message
    let frames = 0, detections = 0, posesFound = 0, lastFramesSeen = 0, lastFrameProgressAt = Date.now();

    async function startCamera() {
      if (stream) stream.getTracks().forEach((t) => t.stop());
      // The photos are saved at up to 1280px, so ask for a stream about that sharp (the default can be 640x480)
      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: "user", width: { ideal: 1280 }, height: { ideal: 1280 } }
      });
      video.srcObject = stream;
      await video.play().catch(() => {});
      const track = stream.getVideoTracks()[0];
      // Force 1x zoom: some phones start the front camera zoomed in
      const caps = track.getCapabilities ? track.getCapabilities() : {};
      if (caps.zoom) await track.applyConstraints({ advanced: [{ zoom: caps.zoom.min }] }).catch(() => {});
      track.addEventListener('ended', restartCamera);
      lastFrameProgressAt = Date.now();
    }

    function restartCamera() {
      if (restarting) return;
      restarting = true;
      startCamera().catch((e) => { lastError = 'camera restart: ' + e; })
        .finally(() => { restarting = false; lastFrameProgressAt = Date.now(); });
    }

    // Count frames the camera actually delivers. currentTime is not reliable for live streams on iOS,
    // so it is never used to decide whether to detect or whether the camera froze.
    const hasFrameCallback = 'requestVideoFrameCallback' in HTMLVideoElement.prototype;
    if (hasFrameCallback) {
      const onFrame = () => { frames++; video.requestVideoFrameCallback(onFrame); };
      video.requestVideoFrameCallback(onFrame);
    }

    // Downloads a .task model ourselves and checks it arrived whole. Letting MediaPipe fetch the
    // model by URL streams it into the engine, which fails in the iOS WebView with
    // "Unable to open zip archive"; handing it the finished bytes avoids that path.
    const modelBytes = {};
    // MediaPipe errors carry a long stack trace after the first line (no backslash escapes here:
    // this script lives inside a TypeScript template string)
    const firstLine = (e) => String(e).split(String.fromCharCode(10))[0];
    async function fetchModel(url) {
      if (modelBytes[url]) return modelBytes[url];
      const res = await fetch(url);
      if (!res.ok) throw new Error('model download failed: HTTP ' + res.status);
      const bytes = new Uint8Array(await res.arrayBuffer());
      // A .task file is a zip, so it must end with the zip end-of-directory record (bytes P K 05 06)
      const end = bytes.length - 22;
      if (end < 0 || bytes[end] !== 0x50 || bytes[end + 1] !== 0x4b || bytes[end + 2] !== 5 || bytes[end + 3] !== 6) {
        throw new Error('model download incomplete (' + bytes.length + ' bytes)');
      }
      modelBytes[url] = bytes;
      return bytes;
    }

    async function createLandmarker(useDelegate, modelUrl) {
      const bytes = await fetchModel(modelUrl);
      return PoseLandmarker.createFromOptions(vision, {
        // A copy, so a failed GPU attempt can't leave the bytes unusable for the CPU attempt
        baseOptions: { modelAssetBuffer: bytes.slice(), delegate: useDelegate },
        runningMode: "VIDEO",
        numPoses: 1,
        // Lock on quickly and keep tracking through turns; the app's pose checks do the quality gating
        minPoseDetectionConfidence: 0.3,
        minPosePresenceConfidence: 0.3,
        minTrackingConfidence: 0.3
      });
    }

    // GPU first (fast). If the WebView refuses it, CPU. If the full model won't load, the lite one.
    async function loadLandmarker() {
      const errors = [];
      for (modelIndex = 0; modelIndex < MODELS.length; modelIndex++) {
        for (const d of ["GPU", "CPU"]) {
          try {
            landmarker = await createLandmarker(d, MODELS[modelIndex]);
            delegate = d;
            return;
          } catch (e) {
            errors.push((modelIndex === 0 ? 'full' : 'lite') + '/' + d + ': ' + firstLine(e));
          }
        }
      }
      lastError = errors.join(' | ');
      throw new Error(lastError || 'pose model could not be loaded');
    }

    // Some phones accept the GPU but then fail on every frame: move to the CPU instead of going silent
    async function switchToCpu() {
      if (switching || delegate === 'CPU') return;
      switching = true;
      try {
        const cpu = await createLandmarker("CPU", MODELS[Math.min(modelIndex, MODELS.length - 1)]);
        if (landmarker) landmarker.close();
        landmarker = cpu;
        delegate = 'CPU';
        consecutiveErrors = 0;
      } catch (e) {
        lastError = 'CPU switch: ' + firstLine(e);
      } finally {
        switching = false;
      }
    }

    function detect() {
      if (!landmarker || switching || video.readyState < 2 || !video.videoWidth) return;
      // VIDEO mode needs strictly increasing timestamps
      const ts = Math.max(performance.now(), lastTimestamp + 1);
      lastTimestamp = ts;
      try {
        const result = landmarker.detectForVideo(video, ts);
        detections++;
        consecutiveErrors = 0;
        const lm = result.landmarks && result.landmarks[0];
        if (!lm) {
          post({ type: 'pose', data: null });
          return;
        }
        posesFound++;
        const slim = {};
        NEEDED.forEach((i) => { if (lm[i]) slim[i] = { x: Math.round(lm[i].x * 1000) / 1000, y: Math.round(lm[i].y * 1000) / 1000 }; });
        // ar lets the app turn normalized x/y into real angles and line the overlay up with the video
        post({ type: 'pose', data: slim, ar: video.videoWidth / video.videoHeight });
      } catch (e) {
        consecutiveErrors++;
        lastError = 'detect (' + delegate + '): ' + (e && e.message ? e.message : e);
        if (consecutiveErrors >= 5) switchToCpu();
      }
    }

    function loop(now) {
      requestAnimationFrame(loop);
      if (now - lastDetectAt >= DETECT_EVERY_MS) {
        lastDetectAt = now;
        detect();
      }
    }

    // Once a second: keep the camera alive and report what's happening (shown in dev builds and logs)
    setInterval(() => {
      if (stream && !restarting) {
        // iOS can pause the WebView camera when the app starts speaking (audio session change)
        if (video.paused) video.play().catch(() => {});
        if (hasFrameCallback) {
          if (frames !== lastFramesSeen) {
            lastFramesSeen = frames;
            lastFrameProgressAt = Date.now();
          } else if (Date.now() - lastFrameProgressAt > 3000) {
            restartCamera();
          }
        }
      }
      post({
        type: 'diag',
        camera: video.videoWidth + 'x' + video.videoHeight,
        delegate,
        model: modelIndex === 0 ? 'full' : 'lite',
        fps: frames,
        detections,
        poses: posesFound,
        error: lastError
      });
      frames = 0; lastFramesSeen = 0; detections = 0; posesFound = 0;
    }, 1000);

    async function init() {
      try {
        await startCamera();
      } catch (e) {
        post({ type: 'error', kind: 'camera', data: String(e) });
        return;
      }
      try {
        vision = await FilesetResolver.forVisionTasks(MEDIAPIPE + "/wasm");
        await loadLandmarker();
        status.style.display = 'none';
        post({ type: 'ready', delegate });
        requestAnimationFrame(loop);
      } catch (e) {
        post({ type: 'error', kind: 'model', data: String(e) });
      }
    }

    window.addEventListener('message', (event) => {
      const data = event.data;
      if (data === 'capture') {
        // Body edges are what gets measured: keep the photo large and lightly compressed
        const MAX_DIM = 1280;
        const scale = Math.min(MAX_DIM / video.videoWidth, MAX_DIM / video.videoHeight, 1);
        canvas.width = Math.round(video.videoWidth * scale);
        canvas.height = Math.round(video.videoHeight * scale);
        const ctx = canvas.getContext('2d');
        ctx.translate(canvas.width, 0);
        ctx.scale(-1, 1);
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
        post({ type: 'capture', data: dataUrl });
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
  const [feedbackText, setFeedbackText] = useState('Step into the frame');
  const [countdown, setCountdown] = useState<number | null>(null);
  const [checks, setChecks] = useState<PoseCheck[]>([]);
  const [cameraReady, setCameraReady] = useState(false);
  // Tracking health from the WebView goes to the dev log (Expo terminal), not the screen
  const diagLoggedAtRef = useRef(0);
  // Without body tracking the scan can still run on timers; the server validates the photos
  const [trackingFailed, setTrackingFailed] = useState(false);
  const [manualAvailable, setManualAvailable] = useState(false);
  const manualRef = useRef(false); // read by the async capture sequence
  const [manualMode, setManualMode] = useState(false);
  const poseSeenRef = useRef(false);
  const [aspect, setAspect] = useState(3 / 4); // camera width / height, for lining the overlay up with the video

  const lastSpokenRef = useRef<number>(0);
  const lastPromptRef = useRef<string>('');
  const smoothedScoreRef = useRef<number>(0);
  const countdownTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const autoTriggerRef = useRef<boolean>(false);
  const phaseRef = useRef<Phase>('height');
  const smoothedPoseRef = useRef<any>(null); // EMA-smoothed landmarks
  const aspectRef = useRef(3 / 4); // camera width / height, sent with each pose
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
        speak('Step back until your whole body is on screen, and hold your arms slightly away from your body.', true);
      }, 800);
      return () => clearTimeout(timer);
    }
  }, [speak, permission?.granted, isFocused, phase, scanError]);

  // If tracking never finds a body (some phones can't run the pose model), offer manual photos
  useEffect(() => {
    if (phase !== 'intro' || !cameraReady || manualAvailable || scanError) return;
    const timer = setTimeout(() => {
      if (!poseSeenRef.current) setManualAvailable(true);
    }, NO_POSE_FALLBACK_MS);
    return () => clearTimeout(timer);
  }, [phase, cameraReady, manualAvailable, scanError]);

  const delay = (ms: number) => new Promise(res => setTimeout(res, ms));

  // ─── Pose Validation Heuristics Engine ───
  const analyzePose = useCallback((lm: any) => {
    const lS = lm?.[11], rS = lm?.[12], lE = lm?.[13], rE = lm?.[14], lW = lm?.[15], rW = lm?.[16], lH = lm?.[23], rH = lm?.[24];
    const g = poseGeometry(lm, aspectRef.current);

    // Every check is evaluated so the checklist can show what's already right
    const inFrame = !!g && g.headInFrame && g.feetInFrame;
    const isBlocking = (pt: any) =>
      !!pt && pt.x > Math.min(lH.x, rH.x) && pt.x < Math.max(lH.x, rH.x) && pt.y > Math.min(lS.y, rS.y) && pt.y < Math.max(lH.y, rH.y);
    // Arms touching the sides merge into the torso outline and inflate chest and waist,
    // so each arm needs a small gap (a relaxed A-pose)
    const armAngle = (s: any, w: any) =>
      (Math.atan2(Math.abs(w.x - s.x) * aspectRef.current, Math.abs(w.y - s.y)) * 180) / Math.PI;
    const armsBlocking = !!g && [lW, rW, lE, rE].some(isBlocking);
    const armsOut = !!g && !!lW && !!rW && !armsBlocking && armAngle(lS, lW) >= MIN_ARM_ANGLE_DEG && armAngle(rS, rW) >= MIN_ARM_ANGLE_DEG;
    const facing = !!g && g.shoulderRatio >= MIN_FRONT_SHOULDER_RATIO;

    const poseChecks: PoseCheck[] = [
      { label: 'Head and feet on screen', ok: inFrame },
      { label: 'Close enough to the phone', ok: !!g && g.bigEnough },
      { label: 'Arms slightly out', ok: armsOut },
      { label: 'Facing the phone, standing straight', ok: facing && !!g && g.upright },
    ];
    const result = (score: number, color: StatusColor, text: string, voice: string) => ({ score, color, text, voice, checks: poseChecks });

    if (!g) return result(0, '#EF4444', 'Step into the frame', 'Step in front of the phone so I can see you.');
    if (!g.headInFrame && !g.feetInFrame) return result(10, '#EF4444', 'Step back', 'Step back until your head and feet are on screen.');
    if (!g.headInFrame) return result(20, '#EF4444', 'Your head is cut off', 'Step back, or tilt the phone up a little.');
    if (!g.feetInFrame) return result(20, '#EF4444', 'Your feet are cut off', 'Step back, or tilt the phone down a little.');
    if (!g.bigEnough) return result(35, '#F59E0B', 'Come a little closer', 'Come a little closer, keeping your feet on screen.');
    if (!facing) return result(50, '#F59E0B', 'Face the phone', 'Turn to face the phone.');
    if (armsBlocking) return result(55, '#F59E0B', 'Arms away from your body', 'Move your arms away from your stomach.');
    if (!armsOut) return result(60, '#F59E0B', 'Arms slightly out', 'Move your arms slightly away from your body.');
    if (!g.upright) return result(65, '#F59E0B', 'Stand up straight', 'Please stand up straight.');
    return result(96, '#10B981', 'Perfect, hold still', '');
  }, []);

  // ─── Live Pose Analysis Effect ───
  useEffect(() => {
    if ((phase !== 'intro' && phase !== 'countdown') || scanError || manualRef.current) return;
    if (trackingFailed) {
      setStatusColor('#F59E0B');
      setFeedbackText('Body tracking unavailable');
      return;
    }
    if (!cameraReady) {
      setFeedbackText('Starting camera...');
      return;
    }
    const result = analyzePose(livePose);

    // EMA Smoothing (alpha = 0.3) for responsive yet smooth score transitions
    smoothedScoreRef.current = (smoothedScoreRef.current * 0.7) + (result.score * 0.3);
    const finalScore = Math.round(smoothedScoreRef.current);

    setScore(finalScore);
    setStatusColor(result.color);
    setFeedbackText(result.text);
    setChecks(result.checks);
    
    // Only speak pose corrections if we are in the intro phase, not during countdown
    if (result.voice && phase === 'intro') {
      speak(result.voice);
    }

    // AUTO-TRIGGER: Start the countdown when score hits 90+
    if (finalScore >= 90 && phase === 'intro' && !autoTriggerRef.current) {
      autoTriggerRef.current = true;
      startCountdown();
    }

    // CANCEL only on a real loss of alignment, not a couple of jittery frames
    if (finalScore < 65 && phase === 'countdown') {
      cancelCountdown();
    }
  }, [livePose, phase, scanError, cameraReady, trackingFailed]);

  // ─── Countdown Logic ───
  const startCountdown = (seconds = COUNTDOWN_SECONDS, announcement = 'Hold still. Capture starting in 3 seconds.') => {
    setPhase('countdown');
    setCountdown(seconds);
    speak(announcement, true);

    let sec = seconds;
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
    await speak('Hold still.', true);
    await delay(400);
    if (!mountedRef.current) return;
    await captureFrame('front');
    if (!mountedRef.current) return;

    for (const side of ['left', 'right'] as const) {
      setPhase(side === 'left' ? 'left_capture' : 'right_capture');
      setStatusColor('#F59E0B');
      setFeedbackText(`Turn to your ${side} side.`);
      await speak(side === 'left' ? 'Now, turn to your left side and hold still.' : 'Now, turn to your right side and hold still.', true);
      await waitForSideView();
      if (!mountedRef.current) return;
      setStatusColor('#10B981');
      await captureFrame(side);
      if (!mountedRef.current) return;
    }

    setPhase('analyzing');
    await speak('Capture complete. Analyzing your measurements.', true);
    if (!mountedRef.current) return;
    await submitMeasurements();
  };

  /**
   * Waits until the user has turned sideways with their whole body in frame and held it for a
   * second, instead of firing after a fixed delay. Falls back to capturing after a timeout; the
   * server then rejects a view that still isn't sideways.
   */
  const waitForSideView = async () => {
    if (manualRef.current) {
      // No tracking to watch: give the user time to turn, then take the photo
      await delay(MANUAL_SIDE_DELAY_MS);
      return;
    }
    const started = Date.now();
    let heldSince: number | null = null;
    let lastHint = 0;
    while (mountedRef.current && Date.now() - started < SIDE_VIEW_TIMEOUT_MS) {
      if (isSideView(smoothedPoseRef.current, aspectRef.current)) {
        heldSince = heldSince ?? Date.now();
        setStatusColor('#10B981');
        setFeedbackText('Hold still...');
        if (Date.now() - heldSince >= SIDE_VIEW_HOLD_MS) return;
      } else {
        heldSince = null;
        setStatusColor('#F59E0B');
        setFeedbackText('Turn sideways');
        if (Date.now() - lastHint > 5000 && Date.now() - started > 3000) {
          lastHint = Date.now();
          speak('Turn fully sideways and keep your whole body in the frame.', true);
        }
      }
      await delay(150);
    }
  };

  const failScan = (message: string) => {
    if (!mountedRef.current) return;
    Speech.stop();
    setIsLoading(false);
    setScanError(message);
  };

  const startManualScan = () => {
    manualRef.current = true;
    setManualMode(true);
    autoTriggerRef.current = true;
    setManualAvailable(false);
    setStatusColor('#10B981');
    startCountdown(MANUAL_COUNTDOWN_SECONDS, 'Walk back until your whole body is on screen. Photo in 10 seconds.');
  };

  const restartScan = () => {
    base64s.current = { front: null, left: null, right: null };
    manualRef.current = false;
    setManualMode(false);
    autoTriggerRef.current = false;
    smoothedScoreRef.current = 0;
    setScore(0);
    setCountdown(null);
    setScanError(null);
    setFeedbackText('Step into the frame');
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
        if (parsed.ar > 0 && Math.abs(parsed.ar - aspectRef.current) > 0.01) {
          aspectRef.current = parsed.ar;
          setAspect(parsed.ar);
        }
        const raw = parsed.data;
        if (!raw) { setLivePose(null); return; }
        poseSeenRef.current = true;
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
      } else if (parsed.type === 'ready') {
        setCameraReady(true);
      } else if (parsed.type === 'diag') {
        if (__DEV__) {
          if (Date.now() - diagLoggedAtRef.current > 5000) {
            diagLoggedAtRef.current = Date.now();
            logger.debug('[BodyScan] tracking', parsed);
          }
        }
      } else if (parsed.type === 'error') {
        logger.warn('[BodyScan] WebView error', parsed);
        if (parsed.kind === 'model') {
          // The camera works but the pose model didn't load: photos can still be taken on timers
          setTrackingFailed(true);
          setManualAvailable(true);
          setCameraReady(true);
        } else {
          failScan("The camera couldn't start. Allow camera access, check your internet connection, and try again.");
        }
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
  const rect = videoRectFor(aspect, SCREEN_W, SCREEN_H);
  const step = stepIndex(phase);
  const isSidePhase = phase === 'left_capture' || phase === 'right_capture';
  const sideGeometry = isSidePhase ? poseGeometry(livePose, aspect) : null;
  const sideChecks: PoseCheck[] = [
    { label: 'Turned sideways', ok: !!sideGeometry && sideGeometry.shoulderRatio < MAX_SIDE_SHOULDER_RATIO },
    { label: 'Head and feet on screen', ok: !!sideGeometry && sideGeometry.headInFrame && sideGeometry.feetInFrame && sideGeometry.bigEnough },
  ];
  const visibleChecks = manualMode || trackingFailed ? [] : isSidePhase ? sideChecks : phase === 'intro' ? checks : [];
  const progress = isSidePhase ? (sideChecks.filter((c) => c.ok).length / sideChecks.length) * 100 : score;
  const hint: Record<Phase, string> = {
    height: '',
    intro: 'Follow the checklist. The photo is taken automatically.',
    countdown: 'Stay still for the front photo',
    front_capture: 'Taking your front photo...',
    left_capture: 'Turn 90° to your left and stand still',
    right_capture: 'Turn 90° to your right and stand still',
    analyzing: 'Measuring you...',
  };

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

      {/* Pinned exactly over the camera image, so the body lines land on the body */}
      <View style={[styles.videoOverlay, rect]} pointerEvents="none">
        {livePose && (
          <Svg height="100%" width="100%" style={[StyleSheet.absoluteFill, { transform: [{ scaleX: -1 }] }]}>
            {/* Dark under-stroke keeps the lines readable on light walls and light clothes */}
            {BONES.map(([a, b]) => {
              const p1 = livePose[a];
              const p2 = livePose[b];
              if (!p1 || !p2) return null;
              const line = { x1: `${p1.x * 100}%`, y1: `${p1.y * 100}%`, x2: `${p2.x * 100}%`, y2: `${p2.y * 100}%`, strokeLinecap: 'round' as const };
              return (
                <React.Fragment key={`b-${a}-${b}`}>
                  <Line {...line} stroke="#000" strokeWidth="8" opacity={0.35} />
                  <Line {...line} stroke={statusColor} strokeWidth="4.5" />
                </React.Fragment>
              );
            })}
            {JOINTS.map((i) => {
              const p = livePose[i];
              if (!p) return null;
              return <Circle key={`j-${i}`} cx={`${p.x * 100}%`} cy={`${p.y * 100}%`} r={i === 0 ? 7 : 5} fill="#FFF" stroke={statusColor} strokeWidth="2.5" />;
            })}
          </Svg>
        )}

        {countdown !== null && (
          <View style={styles.countdownWrap}>
            <View style={styles.countdownCircle}>
              <Text style={styles.countdownNumber}>{countdown}</Text>
              <Text style={styles.countdownLabel}>HOLD STILL</Text>
            </View>
          </View>
        )}
      </View>

      {/* Instruction card: one big instruction, progress, and a checklist that ticks off live */}
      <BlurView intensity={70} tint="dark" style={[styles.card, { bottom: insets.bottom + 12 }]}>
        <View style={styles.progressTrack}>
          <View style={[styles.progressFill, { width: `${Math.max(4, progress)}%`, backgroundColor: statusColor }]} />
        </View>
        <View style={styles.cardHeadline}>
          {phase === 'left_capture' && <ArrowLeft color="#FFF" size={30} strokeWidth={2.5} />}
          <Text style={[styles.cardTitle, { color: statusColor }]}>{feedbackText}</Text>
          {phase === 'right_capture' && <ArrowRight color="#FFF" size={30} strokeWidth={2.5} />}
        </View>
        {!!hint[phase] && <Text style={styles.cardHint}>{hint[phase]}</Text>}
        {visibleChecks.length > 0 && (
          <View style={styles.checklist}>
            {visibleChecks.map((c) => (
              <View key={c.label} style={styles.checkRow}>
                {c.ok ? (
                  <View style={styles.checkOk}><Check size={14} color="#000" strokeWidth={3} /></View>
                ) : (
                  <CircleIcon size={22} color="rgba(255,255,255,0.35)" />
                )}
                <Text style={[styles.checkText, c.ok && styles.checkTextOk]}>{c.label}</Text>
              </View>
            ))}
          </View>
        )}
        {manualAvailable && phase === 'intro' && (
          <View style={styles.manualBox}>
            <Text style={styles.manualText}>
              {trackingFailed
                ? "Body tracking couldn't start on this phone. You can still take the photos."
                : "Can't see the body lines? You can take the photos without tracking."}
            </Text>
            <TouchableOpacity style={styles.manualBtn} onPress={startManualScan}>
              <Text style={styles.manualBtnText}>Take photos without tracking</Text>
            </TouchableOpacity>
          </View>
        )}
      </BlurView>

      {/* Top bar: back + which of the three photos we're on */}
      <View style={[styles.topBar, { paddingTop: insets.top + 8 }]} pointerEvents="box-none">
        <TouchableOpacity onPress={() => router.back()} style={styles.backBtn}>
          <ChevronLeft color="#FFF" size={26} />
        </TouchableOpacity>
        <View style={styles.steps}>
          {STEPS.map((label, i) => (
            <View key={label} style={styles.stepItem}>
              <View style={[styles.stepDot, i === step && styles.stepDotActive, i < step && styles.stepDotDone]}>
                {i < step ? <Check size={12} color="#000" strokeWidth={3} /> : <Text style={[styles.stepNum, i === step && styles.stepNumActive]}>{i + 1}</Text>}
              </View>
              <Text style={[styles.stepLabel, i <= step && styles.stepLabelActive]}>{label}</Text>
            </View>
          ))}
        </View>
        <View style={styles.backBtnSpacer} />
      </View>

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
  videoOverlay: { position: 'absolute' },

  countdownWrap: { ...StyleSheet.absoluteFill, justifyContent: 'center', alignItems: 'center' },
  countdownCircle: {
    width: 150, height: 150, borderRadius: 75,
    backgroundColor: 'rgba(0,0,0,0.55)',
    borderWidth: 3, borderColor: '#10B981',
    justifyContent: 'center', alignItems: 'center',
  },
  countdownNumber: { color: '#FFF', fontSize: 64, fontWeight: '900' },
  countdownLabel: { color: '#10B981', fontSize: 13, fontWeight: '800', marginTop: -4, letterSpacing: 1 },

  topBar: {
    position: 'absolute', top: 0, left: 0, right: 0,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between',
    paddingHorizontal: 16,
  },
  backBtn: { width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', justifyContent: 'center', alignItems: 'center' },
  backBtnSpacer: { width: 40 },
  steps: { flexDirection: 'row', gap: 14 },
  stepItem: { alignItems: 'center', gap: 4 },
  stepDot: {
    width: 26, height: 26, borderRadius: 13,
    borderWidth: 1.5, borderColor: 'rgba(255,255,255,0.35)',
    justifyContent: 'center', alignItems: 'center',
  },
  stepDotActive: { borderColor: '#FFF', backgroundColor: 'rgba(255,255,255,0.15)' },
  stepDotDone: { borderColor: '#10B981', backgroundColor: '#10B981' },
  stepNum: { color: 'rgba(255,255,255,0.5)', fontSize: 12, fontWeight: '700' },
  stepNumActive: { color: '#FFF' },
  stepLabel: { color: 'rgba(255,255,255,0.45)', fontSize: 11, fontWeight: '600' },
  stepLabelActive: { color: '#FFF' },

  card: {
    position: 'absolute', left: 16, right: 16,
    paddingHorizontal: 22, paddingTop: 18, paddingBottom: 20,
    borderRadius: 26, overflow: 'hidden',
    borderWidth: 1, borderColor: 'rgba(255,255,255,0.1)',
  },
  progressTrack: { height: 6, borderRadius: 3, backgroundColor: 'rgba(255,255,255,0.12)', overflow: 'hidden' },
  progressFill: { height: 6, borderRadius: 3 },
  cardHeadline: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10, marginTop: 16 },
  cardTitle: { fontSize: 24, fontWeight: '800', textAlign: 'center', flexShrink: 1 },
  cardHint: { color: 'rgba(255,255,255,0.7)', fontSize: 15, textAlign: 'center', marginTop: 6, lineHeight: 21 },
  checklist: { marginTop: 16, gap: 10 },
  checkRow: { flexDirection: 'row', alignItems: 'center', gap: 12 },
  checkOk: { width: 22, height: 22, borderRadius: 11, backgroundColor: '#10B981', justifyContent: 'center', alignItems: 'center' },
  checkText: { color: 'rgba(255,255,255,0.6)', fontSize: 15, fontWeight: '500' },
  checkTextOk: { color: '#FFF', fontWeight: '600' },
  manualBox: { marginTop: 16, alignItems: 'center' },
  manualText: { color: 'rgba(255,255,255,0.75)', fontSize: 14, textAlign: 'center', lineHeight: 20 },
  manualBtn: { marginTop: 12, backgroundColor: '#FFF', borderRadius: 24, paddingVertical: 12, paddingHorizontal: 22 },
  manualBtnText: { color: '#000', fontSize: 15, fontWeight: '700' },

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
