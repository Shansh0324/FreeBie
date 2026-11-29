import React, { useState, useEffect, useCallback, useRef } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { AlertCircle, PersonStanding } from 'lucide-react-native';
import { WebView } from 'react-native-webview';
import axios from 'axios';
import Header from '../src/components/shared/Header';
import EmptyState from '../src/components/ui/EmptyState';
import useTheme from '../src/hooks/useTheme';
import AITransitionOverlay from '../src/modules/try-on/components/AITransitionOverlay';
import { MEASUREMENT_API_URL } from '../src/config/api';
import { profileService } from '../src/api/services/profile.service';
import { useAuthStore } from '../src/store/useAuthStore';
import { getErrorMessage } from '../src/utils/errorHandler';

type Status = 'loading' | 'generating' | 'ready' | 'empty' | 'error';

/** Response of the measurement service's POST /avatar/generate */
type GeneratedAvatar = {
  avatar_id: string;
  avatar_url: string;
  body_type?: string;
  generated_at?: string;
  version?: number;
};

type AvatarSource = {
  measurements: Record<string, number>;
  bodyType?: string;
  heightCm?: number;
};

const MEASUREMENT_ORIGIN = MEASUREMENT_API_URL.match(/^(https?:\/\/[^/]+)/i)?.[1] ?? MEASUREMENT_API_URL;

/** The measurement service returns a path like /api/v1/avatar/static/...; the profile needs a full URL */
const toAbsoluteUrl = (url: string) =>
  /^https?:\/\//i.test(url) ? url : `${MEASUREMENT_ORIGIN}${url.startsWith('/') ? '' : '/'}${url}`;

const numericOnly = (raw: unknown): Record<string, number> => {
  if (!raw || typeof raw !== 'object') return {};
  return Object.fromEntries(
    Object.entries(raw as Record<string, unknown>).filter(
      (entry): entry is [string, number] => typeof entry[1] === 'number' && Number.isFinite(entry[1])
    )
  );
};

const parseSource = (data: unknown): AvatarSource | null => {
  if (typeof data !== 'string' || !data) return null;
  try {
    const parsed = JSON.parse(data);
    const measurements = numericOnly(parsed.raw_measurements || parsed.measurements);
    if (Object.keys(measurements).length === 0) return null;
    return {
      measurements,
      bodyType: typeof parsed.body_type === 'string' ? parsed.body_type : undefined,
      heightCm: typeof parsed.height_cm === 'number' ? parsed.height_cm : undefined,
    };
  } catch {
    return null;
  }
};

const describeServiceError = (error: unknown) => {
  if (axios.isAxiosError(error)) {
    if (error.code === 'ECONNABORTED') return 'Generating your avatar took too long. Please try again.';
    if (!error.response) {
      const hint = __DEV__ ? `\n\nDev: check that the measurement service is running at ${MEASUREMENT_API_URL}.` : '';
      return `The avatar service is unavailable right now. Please try again later.${hint}`;
    }
    // 503 means avatars aren't set up on the server (missing model or PyTorch); its message says which
    if (error.response.status === 503 && typeof error.response.data?.detail === 'string') {
      return error.response.data.detail;
    }
    return 'The avatar service ran into a problem. Please try again later.';
  }
  return getErrorMessage(error);
};

const buildViewerHtml = (modelUrl: string, background: string, textColor: string) => `
<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no">
  <style>
    body { margin: 0; overflow: hidden; background-color: ${background}; }
    #container { width: 100vw; height: 100vh; }
    .loading {
      position: absolute; top: 50%; left: 50%; transform: translate(-50%, -50%);
      font-family: -apple-system, system-ui, sans-serif;
      color: ${textColor}; font-size: 16px; font-weight: 500;
    }
  </style>
  <script src="https://cdnjs.cloudflare.com/ajax/libs/three.js/r128/three.min.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/controls/OrbitControls.js"></script>
  <script src="https://cdn.jsdelivr.net/npm/three@0.128.0/examples/js/loaders/GLTFLoader.js"></script>
</head>
<body>
  <div id="loading" class="loading">Loading 3D model...</div>
  <div id="container"></div>
  <script>
    const MODEL_URL = ${JSON.stringify(modelUrl)};
    let scene, camera, renderer, controls;

    function post(message) {
      if (window.ReactNativeWebView) window.ReactNativeWebView.postMessage(JSON.stringify(message));
    }

    function init() {
      if (typeof THREE === 'undefined' || !THREE.GLTFLoader) {
        document.getElementById('loading').innerText = 'Failed to load the 3D viewer.';
        post({ type: 'error', error: 'viewer' });
        return;
      }
      const container = document.getElementById('container');
      scene = new THREE.Scene();
      scene.background = new THREE.Color('${background}');

      camera = new THREE.PerspectiveCamera(45, window.innerWidth / window.innerHeight, 0.1, 100);
      camera.position.set(0, 1.2, 3);

      renderer = new THREE.WebGLRenderer({ antialias: true });
      renderer.setSize(window.innerWidth, window.innerHeight);
      renderer.setPixelRatio(window.devicePixelRatio);
      renderer.outputEncoding = THREE.sRGBEncoding;
      container.appendChild(renderer.domElement);

      scene.add(new THREE.AmbientLight(0xffffff, 0.6));
      const directionalLight = new THREE.DirectionalLight(0xffffff, 0.8);
      directionalLight.position.set(2, 2, 2);
      scene.add(directionalLight);
      const backLight = new THREE.DirectionalLight(0xffffff, 0.3);
      backLight.position.set(-2, 2, -2);
      scene.add(backLight);

      controls = new THREE.OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true;
      controls.dampingFactor = 0.05;
      controls.target.set(0, 0.9, 0);

      new THREE.GLTFLoader().load(
        MODEL_URL,
        function (gltf) {
          document.getElementById('loading').style.display = 'none';
          const model = gltf.scene;
          const box = new THREE.Box3().setFromObject(model);
          const center = box.getCenter(new THREE.Vector3());
          model.position.x += (model.position.x - center.x);
          model.position.y += (model.position.y - center.y) + 0.9;
          model.position.z += (model.position.z - center.z);
          scene.add(model);
          post({ type: 'loaded' });
        },
        undefined,
        function (error) {
          document.getElementById('loading').innerText = 'Failed to load model.';
          post({ type: 'error', error: error && error.message });
        }
      );

      window.addEventListener('resize', function () {
        camera.aspect = window.innerWidth / window.innerHeight;
        camera.updateProjectionMatrix();
        renderer.setSize(window.innerWidth, window.innerHeight);
      }, false);
      animate();
    }

    function animate() {
      requestAnimationFrame(animate);
      controls.update();
      renderer.render(scene, camera);
    }

    init();
  </script>
</body>
</html>
`;

export default function AvatarViewerScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ avatarUrl?: string; bodyType?: string; data?: string; action?: string }>();
  const { colors } = useTheme();
  const userId = useAuthStore((state) => state.user?.id);

  const [status, setStatus] = useState<Status>('loading');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [avatarUrl, setAvatarUrl] = useState<string | null>(null);
  const [bodyType, setBodyType] = useState<string | undefined>(
    typeof params.bodyType === 'string' && params.bodyType ? params.bodyType : undefined
  );
  const [savedSource, setSavedSource] = useState<AvatarSource | null>(null);
  const [pendingSave, setPendingSave] = useState<GeneratedAvatar | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const [modelError, setModelError] = useState(false);
  const [viewerKey, setViewerKey] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const saveToProfile = useCallback(async (avatar: GeneratedAvatar) => {
    setIsSaving(true);
    setSaveError(null);
    try {
      await profileService.saveAvatar({
        avatar_id: avatar.avatar_id,
        avatar_url: avatar.avatar_url,
        version: avatar.version,
        body_type: avatar.body_type,
        generated_at: avatar.generated_at,
      });
      if (!mountedRef.current) return;
      setPendingSave(null);
    } catch (error) {
      if (!mountedRef.current) return;
      setPendingSave(avatar);
      setSaveError(getErrorMessage(error));
    } finally {
      if (mountedRef.current) setIsSaving(false);
    }
  }, []);

  const generate = useCallback(async (source: AvatarSource) => {
    if (!userId) {
      setErrorMessage('Please sign in again to generate your avatar.');
      setStatus('error');
      return;
    }
    setStatus('generating');
    setErrorMessage(null);
    setModelError(false);
    try {
      // The avatar service is separate from the FreeBie API: plain axios, never the app's token
      const response = await axios.post<GeneratedAvatar>(
        `${MEASUREMENT_API_URL}/avatar/generate`,
        {
          user_id: userId,
          height_cm: source.heightCm ?? 0,
          measurements: source.measurements,
          body_type: source.bodyType ?? '',
        },
        { timeout: 120000 }
      );
      const generated = response.data;
      if (!generated?.avatar_url || !generated.avatar_id) {
        throw new Error('The avatar service returned an unexpected response. Please try again.');
      }
      const avatar: GeneratedAvatar = { ...generated, avatar_url: toAbsoluteUrl(generated.avatar_url) };
      if (!mountedRef.current) return;
      setAvatarUrl(avatar.avatar_url);
      setBodyType(avatar.body_type || source.bodyType);
      setStatus('ready');
      saveToProfile(avatar);
    } catch (error) {
      if (!mountedRef.current) return;
      setErrorMessage(describeServiceError(error));
      setStatus('error');
    }
  }, [userId, saveToProfile]);

  const loadSaved = useCallback(async () => {
    setStatus('loading');
    setErrorMessage(null);
    setModelError(false);
    try {
      const profile = await profileService.get();
      if (!mountedRef.current) return;
      const measurements = numericOnly(profile.measurements?.raw_measurements);
      setSavedSource(
        Object.keys(measurements).length > 0
          ? { measurements, bodyType: profile.measurements?.body_type, heightCm: profile.measurements?.height_cm }
          : null
      );
      if (profile.avatar?.avatar_url) {
        setAvatarUrl(toAbsoluteUrl(profile.avatar.avatar_url));
        setBodyType(profile.avatar.body_type || profile.measurements?.body_type);
        setStatus('ready');
      } else {
        setStatus('empty');
      }
    } catch (error) {
      if (!mountedRef.current) return;
      setErrorMessage(getErrorMessage(error));
      setStatus('error');
    }
  }, []);

  const generateSource = parseSource(params.data);
  const directUrl = typeof params.avatarUrl === 'string' && params.avatarUrl && params.avatarUrl !== 'fetch_from_db'
    ? params.avatarUrl
    : null;

  useEffect(() => {
    if (params.action === 'generate' && generateSource) {
      generate(generateSource);
    } else if (directUrl) {
      setAvatarUrl(toAbsoluteUrl(directUrl));
      setStatus('ready');
    } else {
      loadSaved();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.action, params.data, params.avatarUrl]);

  const retry = () => {
    if (params.action === 'generate' && generateSource) generate(generateSource);
    else loadSaved();
  };

  const renderBody = () => {
    if (status === 'loading') {
      return (
        <View style={styles.center}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      );
    }

    if (status === 'error') {
      return (
        <View style={styles.center}>
          <AlertCircle size={44} color={colors.error} />
          <Text style={[styles.stateTitle, { color: colors.text }]}>
            {params.action === 'generate' ? "Couldn't generate your avatar" : "Couldn't load your avatar"}
          </Text>
          <Text style={[styles.stateMessage, { color: colors.textSecondary }]}>{errorMessage}</Text>
          <TouchableOpacity style={[styles.primaryButton, { backgroundColor: colors.text }]} onPress={retry}>
            <Text style={[styles.primaryButtonText, { color: colors.background }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'empty') {
      return (
        <View style={styles.center}>
          <EmptyState
            icon={<PersonStanding size={56} color={colors.textTertiary} />}
            title="No 3D avatar yet"
            description={
              savedSource
                ? 'Create a 3D avatar from your saved body measurements.'
                : 'Take a body scan first; your avatar is built from your measurements.'
            }
          />
          <TouchableOpacity
            style={[styles.primaryButton, { backgroundColor: colors.text, marginBottom: 60 }]}
            onPress={() => (savedSource ? generate(savedSource) : router.replace('/measurement-camera'))}
          >
            <Text style={[styles.primaryButtonText, { color: colors.background }]}>
              {savedSource ? 'Generate avatar' : 'Start body scan'}
            </Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (status === 'ready' && avatarUrl) {
      return (
        <View style={{ flex: 1 }}>
          <WebView
            key={`${avatarUrl}-${viewerKey}`}
            source={{ html: buildViewerHtml(avatarUrl, colors.background, colors.textSecondary) }}
            style={[styles.webview, { backgroundColor: colors.background }]}
            onMessage={(event) => {
              try {
                const data = JSON.parse(event.nativeEvent.data);
                if (data.type === 'loaded') setModelError(false);
                if (data.type === 'error') setModelError(true);
              } catch {
                // Ignore messages that are not ours
              }
            }}
            originWhitelist={['*']}
            mixedContentMode="always"
          />

          {modelError && (
            <View style={[styles.banner, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
              <Text style={[styles.bannerText, { color: colors.text }]}>The 3D model couldn't be loaded.</Text>
              <TouchableOpacity
                onPress={() => {
                  setModelError(false);
                  setViewerKey(k => k + 1);
                }}
              >
                <Text style={[styles.bannerAction, { color: colors.text }]}>Reload</Text>
              </TouchableOpacity>
            </View>
          )}

          {!!saveError && pendingSave && (
            <View style={[styles.banner, { backgroundColor: colors.surfaceElevated, borderColor: colors.border, top: modelError ? 72 : 16 }]}>
              <Text style={[styles.bannerText, { color: colors.text }]} numberOfLines={3}>
                {`Avatar not saved to your profile. ${saveError}`}
              </Text>
              <TouchableOpacity onPress={() => saveToProfile(pendingSave)} disabled={isSaving}>
                {isSaving
                  ? <ActivityIndicator size="small" color={colors.text} />
                  : <Text style={[styles.bannerAction, { color: colors.text }]}>Retry</Text>}
              </TouchableOpacity>
            </View>
          )}

          {!!bodyType && (
            <View style={styles.badgeContainer} pointerEvents="none">
              <View style={styles.badge}>
                <Text style={styles.badgeText}>Body Type: {bodyType}</Text>
              </View>
            </View>
          )}
        </View>
      );
    }

    return null;
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Your 3D Avatar" />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />

      {renderBody()}

      <AITransitionOverlay
        visible={status === 'generating'}
        steps={[
          'Initializing 3D workspace...',
          'Stitching measurements...',
          'Generating body topology...',
          'Refining 3D digital profile...',
          'Finalizing avatar...',
        ]}
      />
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
  primaryButton: {
    paddingHorizontal: 28,
    paddingVertical: 14,
    borderRadius: 24,
  },
  primaryButtonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  webview: {
    flex: 1,
  },
  banner: {
    position: 'absolute',
    top: 16,
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 12,
    paddingHorizontal: 14,
    gap: 12,
  },
  bannerText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  bannerAction: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },
  badgeContainer: {
    position: 'absolute',
    bottom: 30,
    left: 0,
    right: 0,
    alignItems: 'center',
  },
  badge: {
    backgroundColor: 'rgba(0,0,0,0.7)',
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 20,
  },
  badgeText: {
    color: '#FFF',
    fontSize: 14,
    fontWeight: '600',
  },
});
