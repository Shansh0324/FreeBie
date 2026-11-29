import React, { useState, useRef, useEffect, useCallback, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  StyleSheet,
  KeyboardAvoidingView,
  Platform,
  SafeAreaView,
  TouchableWithoutFeedback,
  Keyboard,
  Image,
  FlatList,
  Animated,
  Dimensions,
  ActivityIndicator,
  Alert,
  RefreshControl,
  Linking,
  Share,
} from 'react-native';
import Reanimated, { FadeIn } from 'react-native-reanimated';
import * as ImagePicker from 'expo-image-picker';
import * as Clipboard from 'expo-clipboard';
import * as Speech from 'expo-speech';
import { StatusBar } from 'expo-status-bar';
import { useRouter, useLocalSearchParams, router as globalRouter } from 'expo-router';
import {
  ThumbsUp,
  ThumbsDown,
  RotateCw,
  Copy,
  Check,
  Share2,
  Volume2,
  VolumeX,
  Plus,
  Square,
  ArrowUp,
  ArrowDown,
  SquarePen,
  ShoppingBag,
  AlertCircle,
} from 'lucide-react-native';
import { setAudioModeAsync } from 'expo-audio';
import { useVideoPlayer, VideoView } from 'expo-video';
import Markdown from 'react-native-markdown-display';
import EventSource from 'react-native-sse';
import MetallicShimmerText from '../../src/components/ui/MetallicShimmerText';
import { useAuthStore } from '../../src/store/useAuthStore';
import client from '../../src/api/axios/client';
import { refreshAccessToken } from '../../src/api/axios/interceptors';
import { appendImage, prepareImage, uploadMultipart } from '../../src/api/upload';
import { queryClient } from '../../src/api/queryClient';
import ENDPOINTS from '../../src/api/endpoints';
import { API_BASE_URL } from '../../src/config/api';
import ChatDrawer from '../../src/components/chat/ChatDrawer';
import RecommendationModal from '../../src/components/chat/RecommendationModal';
import useTheme from '../../src/hooks/useTheme';
import { classifyError, getErrorMessage } from '../../src/utils/errorHandler';
import { ThemeColors } from '../../src/theme';

const groupIcon = require('../../assets/Group.png');
const vecIcon = require('../../assets/vec.png');
const bgVideo = require('../../assets/chatBg.mp4');
const arrowIcon = require('../../assets/arrow.png');

const { width } = Dimensions.get('window');

const ANALYZING_TEXT = 'Analyzing your skin tone...';
const IMAGE_PROMPT = 'I have uploaded an image for you to analyze my skin tone and give me recommendations.';
// Mirrors the prompt the server saves for a measurement callback, so the chat matches after a reload
const MEASUREMENT_PROMPT =
  "I've just completed my measurement analysis! Please give me some fashion recommendations based on my newly saved sizes.";
const FALLBACK_REGENERATE_PROMPT = 'Can you give me another recommendation?';
const MAX_MESSAGE_LENGTH = 4000;
const STREAM_FLUSH_MS = 50;

type Feedback = 'like' | 'dislike';

type Recommendation = {
  title: string;
  source: string;
  price?: string;
  link: string;
  thumbnail?: string;
};

type MeasurementScan = {
  measurements: Record<string, number>;
  recommended_sizes: Record<string, string>;
  body_type?: string;
  confidence?: number;
};

type TurnRequest =
  | { kind: 'text'; text: string }
  | { kind: 'image'; imageUri: string }
  | { kind: 'measurement'; scan: MeasurementScan };

type Message = {
  id: string;
  /** Server id of a saved bot message; feedback is only possible once this is known */
  serverId?: string;
  /** Links a user message with the bot reply it produced */
  turnId?: string;
  text: string;
  isUser: boolean;
  feedback?: Feedback | null;
  isNew?: boolean;
  isTypingComplete?: boolean;
  recommendations?: Recommendation[];
  isGenerating?: boolean;
  isFetchingRecommendations?: boolean;
  imageUri?: string;
  isAnalyzingImage?: boolean;
  error?: string;
  retry?: TurnRequest;
};

type ChatStream = { close: () => void };

type StreamHandlers = {
  onText: (text: string) => void;
  onTool: () => void;
  onRecommendations: (recommendations: Recommendation[]) => void;
  onDone: (serverId: string | null) => void;
  onError: (message: string) => void;
};

const makeId = () => `${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
const isServerId = (id?: string) => !!id && /^[a-f\d]{24}$/i.test(id);

const describeStreamError = (event: any): string => {
  if (event?.type === 'timeout') return 'The reply took too long. Please try again.';
  if (event?.type === 'exception') return 'Something went wrong. Please try again.';
  const status: number = event?.xhrStatus ?? 0;
  if (!status) return 'Unable to connect to server. Please check your internet connection.';
  let serverMessage = '';
  try {
    serverMessage = JSON.parse(event.message)?.message || '';
  } catch {
    // Not a JSON body
  }
  if (status === 429) return 'Too many requests. Please wait a moment and try again.';
  if (status >= 500) return 'Server error. Please try again later.';
  return serverMessage || 'Something went wrong. Please try again.';
};

/**
 * POSTs to an SSE chat route. EventSource bypasses the axios interceptors, so a 401 renews
 * the access token and retries once (the server rejects with 401 before saving anything).
 */
const openChatStream = (path: string, body: object, handlers: StreamHandlers): ChatStream => {
  let source: EventSource | null = null;
  let finished = false;
  let retriedAuth = false;

  const shutdown = () => {
    finished = true;
    if (source) {
      source.removeAllEventListeners();
      source.close();
      source = null;
    }
  };

  const connect = (token: string | null) => {
    if (finished) return;
    const es = new EventSource(`${API_BASE_URL}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(body),
      // Never re-send the POST when the stream ends
      pollingInterval: 0,
      timeoutBeforeConnection: 0,
    });
    source = es;

    es.addEventListener('message', (event) => {
      if (finished || !event.data) return;
      let data: any;
      try {
        data = JSON.parse(event.data);
      } catch {
        return;
      }
      if (data.text) handlers.onText(String(data.text));
      if (data.tool) handlers.onTool();
      if (Array.isArray(data.recommendations)) handlers.onRecommendations(data.recommendations);
      if (data.error) {
        shutdown();
        handlers.onError(typeof data.error === 'string' ? data.error : 'Something went wrong. Please try again.');
        return;
      }
      if (data.done) {
        shutdown();
        handlers.onDone(typeof data._id === 'string' ? data._id : null);
      }
    });

    es.addEventListener('error', (event: any) => {
      if (finished) return;
      if (event?.type === 'error' && event.xhrStatus === 401 && !retriedAuth) {
        retriedAuth = true;
        es.removeAllEventListeners();
        es.close();
        source = null;
        refreshAccessToken()
          .then(connect)
          .catch((err) => {
            if (finished) return;
            shutdown();
            const classified = classifyError(err);
            handlers.onError(
              classified.isNetworkError || classified.isTimeoutError
                ? classified.message
                : 'Your session has expired. Please sign in again.'
            );
          });
        return;
      }
      shutdown();
      handlers.onError(describeStreamError(event));
    });
  };

  connect(useAuthStore.getState().accessToken);
  return { close: shutdown };
};

/** Markdown links become "label (url)" so shared/copied text keeps the destination */
const toShareText = (markdown: string) =>
  markdown
    .replace(/🔗/g, '')
    .replace(/\[([^\]]+)\]\(([^)]+)\)/g, '$1 ($2)')
    .replace(/(\*\*|__)(.*?)\1/g, '$2')
    .replace(/`/g, '')
    .trim();

const toSpeechText = (markdown: string) =>
  markdown
    .replace(/🔗/g, '')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/^#+\s*/gm, '')
    .replace(/^\s*[-*+]\s+/gm, '')
    .replace(/[*_`>#]/g, '')
    .replace(/\n{2,}/g, '\n')
    .trim();

const parseMeasurementScan = (value: unknown): MeasurementScan | null => {
  if (typeof value !== 'string' || !value) return null;
  try {
    const parsed = JSON.parse(value);
    if (!parsed || typeof parsed.measurements !== 'object' || !parsed.measurements) return null;
    return {
      measurements: parsed.measurements,
      recommended_sizes: parsed.recommended_sizes ?? {},
      body_type: parsed.body_type,
      confidence: parsed.confidence,
    };
  } catch {
    return null;
  }
};

const toMessage = (msg: any): Message => {
  const isUser = msg.role === 'user';
  const feedback = msg.metadata?.feedback;
  return {
    id: String(msg._id),
    serverId: !isUser && isServerId(String(msg._id)) ? String(msg._id) : undefined,
    text: msg.content || '',
    isUser,
    recommendations: msg.metadata?.recommendations,
    imageUri: msg.attachmentUrl || undefined,
    feedback: feedback === 'like' || feedback === 'dislike' ? feedback : null,
  };
};

export default function ChatScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const bgPlayer = useVideoPlayer(bgVideo, (player) => {
    player.loop = true;
    player.muted = true;
    player.play();
  });
  const params = useLocalSearchParams<{
    conversationId?: string;
    requestId?: string;
    autoMessage?: string;
    measurementScan?: string;
  }>();

  const [inputText, setInputText] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [activeConversationId, setActiveConversationId] = useState<string | null>(null);
  const [isTyping, setIsTyping] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isLoadingChat, setIsLoadingChat] = useState(false);
  const [loadError, setLoadError] = useState<{ id: string; message: string } | null>(null);
  const [isAutoScrollEnabled, setIsAutoScrollEnabled] = useState(true);
  const [showScrollButton, setShowScrollButton] = useState(false);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [activeRecommendations, setActiveRecommendations] = useState<Recommendation[] | null>(null);
  const [speakingId, setSpeakingId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  // Drawer Animation State
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const slideAnim = useRef(new Animated.Value(width)).current;

  const flatListRef = useRef<FlatList>(null);
  const scrollFrameRef = useRef<number | null>(null);
  const activeIdRef = useRef<string | null>(null);
  const streamRef = useRef<ChatStream | null>(null);
  const currentTurnRef = useRef<{ turnId: string; botId: string } | null>(null);
  const loadSeqRef = useRef(0);
  const handledRequestRef = useRef<string | null>(null);
  const feedbackPendingRef = useRef(new Set<string>());
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const audioModeSetRef = useRef(false);
  const messagesEmptyRef = useRef(true);
  messagesEmptyRef.current = messages.length === 0;

  const markdownStyles = useMemo(() => createMarkdownStyles(colors), [colors]);

  const setActiveConversation = useCallback((id: string | null) => {
    activeIdRef.current = id;
    setActiveConversationId(id);
  }, []);

  const patchMessage = useCallback((id: string, patch: Partial<Message> | ((m: Message) => Partial<Message>)) => {
    setMessages(prev => prev.map(m => (m.id === id ? { ...m, ...(typeof patch === 'function' ? patch(m) : patch) } : m)));
  }, []);

  // Streamed chunks arrive far faster than the screen needs them; batch them into one state update
  const pendingStreamRef = useRef<{ id: string; text: string } | null>(null);
  const streamFlushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flushStreamText = useCallback(() => {
    if (streamFlushTimerRef.current) {
      clearTimeout(streamFlushTimerRef.current);
      streamFlushTimerRef.current = null;
    }
    const pending = pendingStreamRef.current;
    pendingStreamRef.current = null;
    if (!pending || !pending.text) return;

    setMessages(prev => prev.map(m => {
      if (m.id !== pending.id) return m;
      const base = m.text === ANALYZING_TEXT ? '' : m.text;
      return { ...m, text: base + pending.text, isAnalyzingImage: false };
    }));
  }, []);

  const queueStreamText = useCallback((id: string, text: string) => {
    if (pendingStreamRef.current && pendingStreamRef.current.id !== id) flushStreamText();
    if (!pendingStreamRef.current) pendingStreamRef.current = { id, text: '' };
    pendingStreamRef.current.text += text;
    if (!streamFlushTimerRef.current) {
      streamFlushTimerRef.current = setTimeout(flushStreamText, STREAM_FLUSH_MS);
    }
  }, [flushStreamText]);

  useEffect(() => () => {
    if (streamFlushTimerRef.current) clearTimeout(streamFlushTimerRef.current);
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
    if (scrollFrameRef.current !== null) cancelAnimationFrame(scrollFrameRef.current);
    streamRef.current?.close();
    Speech.stop();
  }, []);

  // Coalesce scroll requests to one per frame; stacked animated scrolls make streaming text jitter
  const scrollToBottom = useCallback(() => {
    if (scrollFrameRef.current !== null) return;
    scrollFrameRef.current = requestAnimationFrame(() => {
      scrollFrameRef.current = null;
      flatListRef.current?.scrollToEnd({ animated: false });
    });
  }, []);

  // Once the reply starts appearing, "Thinking..." would just sit underneath it
  const lastMessage = messages[messages.length - 1];
  const isBotStreaming = !!lastMessage && !lastMessage.isUser && !!lastMessage.text;

  const user = useAuthStore((state) => state.user);
  const firstName = (user?.name || '').trim().split(' ')[0];

  const toggleDrawer = useCallback(() => {
    const toValue = isDrawerOpen ? width : 0;
    Animated.timing(slideAnim, {
      toValue,
      duration: 300,
      useNativeDriver: true,
    }).start();
    setIsDrawerOpen(!isDrawerOpen);
  }, [isDrawerOpen, slideAnim]);

  const stopSpeaking = useCallback(() => {
    Speech.stop();
    setSpeakingId(null);
  }, []);

  /** Drops the in-flight reply without touching the message list (used when the list is replaced) */
  const abortActiveTurn = useCallback(() => {
    streamRef.current?.close();
    streamRef.current = null;
    currentTurnRef.current = null;
    if (streamFlushTimerRef.current) clearTimeout(streamFlushTimerRef.current);
    streamFlushTimerRef.current = null;
    pendingStreamRef.current = null;
    setIsTyping(false);
    setIsStreaming(false);
  }, []);

  const stopGeneration = useCallback(() => {
    const turn = currentTurnRef.current;
    if (!turn) return;
    streamRef.current?.close();
    streamRef.current = null;
    currentTurnRef.current = null;
    flushStreamText();
    setIsTyping(false);
    setIsStreaming(false);
    // Keep whatever was already written; drop the bubble if nothing arrived yet
    setMessages(prev => prev.flatMap(m => {
      if (m.id !== turn.botId) return [m];
      if (!m.text || m.text === ANALYZING_TEXT) return [];
      return [{ ...m, isGenerating: false, isAnalyzingImage: false, isFetchingRecommendations: false }];
    }));
  }, [flushStreamText]);

  const ensureConversation = async (): Promise<string> => {
    if (activeIdRef.current) return activeIdRef.current;
    const res = await client.post(ENDPOINTS.CHAT.START_SESSION);
    const id: string | undefined = res.data?.data?._id;
    if (!id) throw new Error('Could not start a new chat. Please try again.');
    setActiveConversation(id);
    queryClient.invalidateQueries({ queryKey: ['conversations'] });
    return id;
  };

  /** Sends one user turn (text, photo or measurement result) and streams the reply into a new bubble */
  const runTurn = async (request: TurnRequest) => {
    if (currentTurnRef.current) return;

    const turnId = makeId();
    const botId = makeId();
    currentTurnRef.current = { turnId, botId };
    const isCurrent = () => currentTurnRef.current?.turnId === turnId;

    const userMessage: Message = {
      id: makeId(),
      turnId,
      isUser: true,
      text: request.kind === 'text' ? request.text : request.kind === 'measurement' ? MEASUREMENT_PROMPT : '',
      imageUri: request.kind === 'image' ? request.imageUri : undefined,
    };
    const botMessage: Message = {
      id: botId,
      turnId,
      isUser: false,
      text: request.kind === 'image' ? ANALYZING_TEXT : '',
      isNew: true,
      isGenerating: true,
      isTypingComplete: false,
      isAnalyzingImage: request.kind === 'image',
    };

    setMessages(prev => [...prev, userMessage, botMessage]);
    setIsTyping(true);
    setIsStreaming(true);
    setIsAutoScrollEnabled(true);

    const finishTurn = () => {
      flushStreamText();
      streamRef.current = null;
      currentTurnRef.current = null;
      setIsTyping(false);
      setIsStreaming(false);
    };

    const fail = (message: string) => {
      if (!isCurrent()) return;
      finishTurn();
      patchMessage(botId, m => ({
        text: m.text === ANALYZING_TEXT ? '' : m.text,
        isGenerating: false,
        isAnalyzingImage: false,
        isFetchingRecommendations: false,
        isTypingComplete: true,
        error: message,
        retry: request,
      }));
    };

    try {
      const conversationId = await ensureConversation();
      let path: string = ENDPOINTS.CHAT.MESSAGE_STREAM;
      let body: Record<string, unknown>;

      if (request.kind === 'image') {
        const formData = new FormData();
        formData.append('conversation_id', conversationId);
        appendImage(formData, 'image', await prepareImage(request.imageUri));
        const upload = await uploadMultipart<{ analysis_id: string }>(ENDPOINTS.CHAT.IMAGE_ANALYSIS, formData);
        body = { conversation_id: conversationId, content: IMAGE_PROMPT, analysis_id: upload.data.analysis_id };
      } else if (request.kind === 'measurement') {
        path = ENDPOINTS.CHAT.MEASUREMENT_CALLBACK_STREAM;
        body = { conversation_id: conversationId, measurement_data: request.scan };
      } else {
        body = { conversation_id: conversationId, content: request.text };
      }

      // The user may have stopped or left this chat while the session/upload was in progress
      if (!isCurrent()) return;

      streamRef.current = openChatStream(path, body, {
        onText: (text) => queueStreamText(botId, text),
        onTool: () => {
          flushStreamText();
          patchMessage(botId, { isFetchingRecommendations: true, isAnalyzingImage: false });
        },
        onRecommendations: (recommendations) => {
          flushStreamText();
          patchMessage(botId, { recommendations, isFetchingRecommendations: false, isAnalyzingImage: false });
        },
        onDone: (serverId) => {
          if (!isCurrent()) return;
          finishTurn();
          patchMessage(botId, m => ({
            serverId: isServerId(serverId ?? undefined) ? serverId! : undefined,
            text: m.text === ANALYZING_TEXT ? '' : m.text,
            isGenerating: false,
            isAnalyzingImage: false,
            isFetchingRecommendations: false,
          }));
          queryClient.invalidateQueries({ queryKey: ['conversations'] });
        },
        onError: fail,
      });
    } catch (error) {
      fail(getErrorMessage(error));
    }
  };

  const handleSend = () => {
    const text = inputText.trim();
    if (!text || currentTurnRef.current) return;
    if (text.length > MAX_MESSAGE_LENGTH) {
      Alert.alert('Message too long', `Messages can be up to ${MAX_MESSAGE_LENGTH} characters.`);
      return;
    }
    setInputText('');
    runTurn({ kind: 'text', text });
  };

  const retryTurn = (message: Message) => {
    if (!message.retry || currentTurnRef.current) return;
    const request = message.retry;
    setMessages(prev => prev.filter(m => m.turnId !== message.turnId));
    runTurn(request);
  };

  const regenerate = (botMessage: Message) => {
    if (currentTurnRef.current) return;
    const index = messages.findIndex(m => m.id === botMessage.id);
    const previousUser = messages.slice(0, index).reverse().find(m => m.isUser);
    const text = previousUser?.text && previousUser.text !== '[Image Attached]' ? previousUser.text : FALLBACK_REGENERATE_PROMPT;
    runTurn({ kind: 'text', text });
  };

  const pickImage = async (source: 'camera' | 'library') => {
    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        const message = source === 'camera'
          ? 'Allow camera access to take a photo for skin tone analysis.'
          : 'Allow photo library access to upload a photo for skin tone analysis.';
        Alert.alert(
          'Permission required',
          message,
          permission.canAskAgain
            ? [{ text: 'OK' }]
            : [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]
        );
        return;
      }

      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, quality: 0.8 };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      const uri = !result.canceled ? result.assets?.[0]?.uri : undefined;
      if (uri) runTurn({ kind: 'image', imageUri: uri });
    } catch (error) {
      Alert.alert(source === 'camera' ? "Couldn't open the camera" : "Couldn't open your photos", getErrorMessage(error));
    }
  };

  const handleImagePick = () => {
    if (currentTurnRef.current) return;
    Keyboard.dismiss();
    Alert.alert('Skin tone analysis', 'Use a clear, front-facing photo taken in natural light.', [
      { text: 'Take Photo', onPress: () => pickImage('camera') },
      { text: 'Choose from Library', onPress: () => pickImage('library') },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const resetChat = useCallback(() => {
    loadSeqRef.current += 1;
    abortActiveTurn();
    stopSpeaking();
    setMessages([]);
    setInputText('');
    setLoadError(null);
    setIsLoadingChat(false);
    setActiveConversation(null);
  }, [abortActiveTurn, stopSpeaking, setActiveConversation]);

  const handleNewChat = useCallback(() => {
    resetChat();
    if (isDrawerOpen) toggleDrawer();
  }, [resetChat, isDrawerOpen, toggleDrawer]);

  /** Loads a conversation's history; resolves to false if it could not be loaded */
  const loadConversation = async (id: string, isRefresh = false): Promise<boolean> => {
    const seq = ++loadSeqRef.current;
    if (!isRefresh) {
      abortActiveTurn();
      stopSpeaking();
      setMessages([]);
      setLoadError(null);
      setIsLoadingChat(true);
      setActiveConversation(id);
    }
    try {
      const res = await client.get(ENDPOINTS.CHAT.CONVERSATION(id));
      if (seq !== loadSeqRef.current) return false;
      const history: any[] = res.data?.data?.messages ?? [];
      setMessages(history.map(toMessage));
      setActiveConversation(id);
      setLoadError(null);
      return true;
    } catch (error) {
      if (seq !== loadSeqRef.current) return false;
      const message = getErrorMessage(error);
      if (isRefresh) {
        Alert.alert("Couldn't refresh this chat", message);
      } else {
        setLoadError({ id, message });
      }
      return false;
    } finally {
      if (seq === loadSeqRef.current && !isRefresh) setIsLoadingChat(false);
    }
  };

  const handleSelectConversation = (id: string) => {
    if (isDrawerOpen) toggleDrawer();
    if (id === activeIdRef.current && !loadError && messages.length > 0) return;
    loadConversation(id);
  };

  const handleConversationDeleted = (id: string) => {
    if (id === activeIdRef.current) resetChat();
  };

  const onRefresh = async () => {
    const id = activeIdRef.current;
    if (!id || currentTurnRef.current) return;
    setIsRefreshing(true);
    await loadConversation(id, true);
    setIsRefreshing(false);
  };

  // Navigation into the chat: open a conversation, and optionally send a message or a measurement result
  useEffect(() => {
    const targetId = typeof params.conversationId === 'string' && params.conversationId ? params.conversationId : null;
    const autoMessage = typeof params.autoMessage === 'string' ? params.autoMessage.trim().slice(0, MAX_MESSAGE_LENGTH) : '';
    const scan = parseMeasurementScan(params.measurementScan);
    if (!targetId && !autoMessage && !scan) return;

    const key = [targetId, params.requestId, autoMessage, params.measurementScan].join('|');
    if (handledRequestRef.current === key) return;
    handledRequestRef.current = key;

    (async () => {
      if (targetId) {
        if (targetId !== activeIdRef.current || messagesEmptyRef.current) {
          const loaded = await loadConversation(targetId);
          if (!loaded) return;
        }
      } else {
        resetChat();
      }
      if (!scan && !autoMessage) return;
      if (currentTurnRef.current) stopGeneration();
      if (scan) runTurn({ kind: 'measurement', scan });
      else runTurn({ kind: 'text', text: autoMessage });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [params.conversationId, params.requestId, params.autoMessage, params.measurementScan]);

  const handleFeedback = async (message: Message, value: Feedback) => {
    if (!isServerId(message.serverId) || feedbackPendingRef.current.has(message.id)) return;
    const previous = message.feedback ?? null;
    const next = previous === value ? null : value;
    feedbackPendingRef.current.add(message.id);
    patchMessage(message.id, { feedback: next });
    try {
      await client.put(ENDPOINTS.CHAT.MESSAGE_FEEDBACK(message.serverId!), { feedback: next });
    } catch (error) {
      patchMessage(message.id, { feedback: previous });
      Alert.alert("Couldn't save feedback", getErrorMessage(error));
    } finally {
      feedbackPendingRef.current.delete(message.id);
    }
  };

  const copyMessage = async (message: Message) => {
    try {
      await Clipboard.setStringAsync(toShareText(message.text));
      setCopiedId(message.id);
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current);
      copiedTimerRef.current = setTimeout(() => setCopiedId(null), 1500);
    } catch (error) {
      Alert.alert("Couldn't copy", getErrorMessage(error));
    }
  };

  const shareMessage = async (message: Message) => {
    try {
      await Share.share({ message: toShareText(message.text) });
    } catch (error) {
      Alert.alert("Couldn't share", getErrorMessage(error));
    }
  };

  const toggleSpeech = async (message: Message) => {
    if (speakingId === message.id) {
      stopSpeaking();
      return;
    }
    const text = toSpeechText(message.text).slice(0, Speech.maxSpeechInputLength || 4000);
    if (!text) return;

    if (!audioModeSetRef.current) {
      audioModeSetRef.current = true;
      // Lets speech play even when the iPhone's silent switch is on
      await setAudioModeAsync({ playsInSilentMode: true }).catch(() => {});
    }

    Speech.stop();
    setSpeakingId(message.id);
    const clear = () => setSpeakingId(current => (current === message.id ? null : current));
    Speech.speak(text, {
      onDone: clear,
      onStopped: clear,
      onError: () => {
        clear();
        Alert.alert("Couldn't read this message aloud", 'Text-to-speech is not available right now.');
      },
    });
  };

  const renderMessage = ({ item }: { item: Message }) => {
    if (item.isUser) {
      const isOnlyImage = item.text === '[Image Attached]' || item.text === '';

      return (
        <View style={styles.userMessageContainer}>
          {item.imageUri && (
            <Image
              source={{ uri: item.imageUri }}
              style={[styles.userImage, { marginBottom: isOnlyImage ? 0 : 4, backgroundColor: colors.surface }]}
              resizeMode="cover"
            />
          )}
          {!isOnlyImage && (
            <View style={[styles.userMessageBubble, { backgroundColor: colors.surface }]}>
              <Text style={[styles.userMessageText, { color: colors.text }]}>{item.text}</Text>
            </View>
          )}
        </View>
      );
    }

    const isFullyDone = !item.isGenerating && item.isTypingComplete !== false;
    const canGiveFeedback = isServerId(item.serverId);
    const showText = !!item.text || (item.isGenerating && !item.error);

    return (
      <View style={styles.botMessageContainer}>
        {showText && (item.isNew && !item.isTypingComplete && !item.error ? (
          <TypewriterText
            text={item.text || ''}
            isGenerating={item.isGenerating}
            markdownStyle={markdownStyles}
            onComplete={() => {
              setMessages(prev => prev.map(m => m.id === item.id ? { ...m, isTypingComplete: true } : m));
            }}
          />
        ) : (
          <Markdown rules={markdownRules as any} style={markdownStyles}>{(item.text || ' ').replace(/🔗/g, '')}</Markdown>
        ))}

        {item.isFetchingRecommendations && (
          <View style={{ marginTop: 12 }}>
            <View style={{ flexDirection: 'row', gap: 10 }}>
              {[1, 2, 3].map(i => (
                <View key={i} style={[styles.recSkeletonCard, { backgroundColor: colors.surface }]}>
                  <View style={[styles.recSkeletonImage, { backgroundColor: colors.skeleton }]} />
                  <View style={{ padding: 8, gap: 6 }}>
                    <View style={[styles.recSkeletonLine, { width: '80%', backgroundColor: colors.skeleton }]} />
                    <View style={[styles.recSkeletonLine, { width: '50%', backgroundColor: colors.skeleton }]} />
                  </View>
                </View>
              ))}
            </View>
          </View>
        )}

        {item.recommendations && item.recommendations.length > 0 && isFullyDone && (
          <TouchableOpacity
            style={[styles.recommendationsButton, { backgroundColor: colors.surface, borderColor: colors.border }]}
            onPress={() => setActiveRecommendations(item.recommendations!)}
            activeOpacity={0.8}
          >
            <ShoppingBag size={18} color={colors.text} />
            <Text style={[styles.recommendationsButtonText, { color: colors.text }]}>
              View {item.recommendations.length} Recommendations
            </Text>
          </TouchableOpacity>
        )}

        {!!item.error && (
          <View style={[styles.errorRow, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <AlertCircle size={18} color={colors.error} />
            <Text style={[styles.errorText, { color: colors.text }]}>{item.error}</Text>
            {item.retry && (
              <TouchableOpacity
                onPress={() => retryTurn(item)}
                disabled={isStreaming}
                style={[styles.retryButton, { borderColor: colors.text, opacity: isStreaming ? 0.4 : 1 }]}
              >
                <RotateCw size={14} color={colors.text} strokeWidth={2} />
                <Text style={[styles.retryButtonText, { color: colors.text }]}>Retry</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        {isFullyDone && !item.error && !!item.text && (
          <View style={styles.botActionRow}>
            <View style={styles.botActionLeft}>
              <TouchableOpacity
                onPress={() => handleFeedback(item, 'like')}
                disabled={!canGiveFeedback}
                style={[styles.actionIcon, !canGiveFeedback && styles.actionDisabled]}
                accessibilityLabel="Good response"
              >
                <ThumbsUp size={20} color={colors.text} fill={item.feedback === 'like' ? colors.text : 'transparent'} strokeWidth={1.5} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => handleFeedback(item, 'dislike')}
                disabled={!canGiveFeedback}
                style={[styles.actionIcon, !canGiveFeedback && styles.actionDisabled]}
                accessibilityLabel="Bad response"
              >
                <ThumbsDown size={20} color={colors.text} fill={item.feedback === 'dislike' ? colors.text : 'transparent'} strokeWidth={1.5} />
              </TouchableOpacity>
              <TouchableOpacity
                onPress={() => regenerate(item)}
                disabled={isStreaming}
                style={[styles.actionIcon, isStreaming && styles.actionDisabled]}
                accessibilityLabel="Regenerate response"
              >
                <RotateCw size={20} color={colors.textSecondary} strokeWidth={1.5} />
              </TouchableOpacity>
              <TouchableOpacity onPress={() => copyMessage(item)} style={styles.actionIcon} accessibilityLabel="Copy message">
                {copiedId === item.id
                  ? <Check size={20} color={colors.text} strokeWidth={2} />
                  : <Copy size={20} color={colors.textSecondary} strokeWidth={1.5} />}
              </TouchableOpacity>
              <TouchableOpacity onPress={() => shareMessage(item)} style={styles.actionIcon} accessibilityLabel="Share message">
                <Share2 size={20} color={colors.textSecondary} strokeWidth={1.5} />
              </TouchableOpacity>
            </View>
            <TouchableOpacity
              onPress={() => toggleSpeech(item)}
              style={styles.actionIcon}
              accessibilityLabel={speakingId === item.id ? 'Stop reading aloud' : 'Read aloud'}
            >
              {speakingId === item.id
                ? <VolumeX size={20} color={colors.text} strokeWidth={1.8} />
                : <Volume2 size={20} color={colors.textSecondary} strokeWidth={1.5} />}
            </TouchableOpacity>
          </View>
        )}
        <View style={{ height: 10 }} />
      </View>
    );
  };

  const isChatActive = messages.length > 0;
  const showVideo = !isChatActive && !isLoadingChat && !loadError;
  const headerIconBg = isDark ? 'rgba(38, 38, 38, 0.8)' : 'rgba(255, 255, 255, 0.7)';
  const canSend = inputText.trim().length > 0;

  const renderContent = () => {
    if (isLoadingChat) {
      return (
        <View style={styles.centerContent}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      );
    }

    if (loadError) {
      return (
        <View style={styles.centerContent}>
          <AlertCircle size={44} color={colors.error} />
          <Text style={[styles.loadErrorTitle, { color: colors.text }]}>Couldn't load this chat</Text>
          <Text style={[styles.loadErrorMessage, { color: colors.textSecondary }]}>{loadError.message}</Text>
          <View style={styles.loadErrorActions}>
            <TouchableOpacity
              style={[styles.loadErrorButton, { backgroundColor: colors.text }]}
              onPress={() => loadConversation(loadError.id)}
            >
              <Text style={[styles.loadErrorButtonText, { color: colors.background }]}>Try again</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.loadErrorButton, { borderWidth: 1, borderColor: colors.text }]}
              onPress={handleNewChat}
            >
              <Text style={[styles.loadErrorButtonText, { color: colors.text }]}>New chat</Text>
            </TouchableOpacity>
          </View>
        </View>
      );
    }

    if (!isChatActive) {
      return (
        <TouchableWithoutFeedback onPress={Keyboard.dismiss}>
          <View style={styles.centerContent}>
            <Image source={vecIcon} style={[styles.centerImage, { tintColor: colors.text }]} resizeMode="contain" />
            <Text
              style={[
                styles.welcomeText,
                { color: colors.text, textShadowColor: isDark ? 'rgba(0, 0, 0, 0.6)' : 'rgba(255, 255, 255, 0.6)' },
              ]}
            >
              {firstName ? `What's the\nvibe, ${firstName}?` : "What's the\nvibe?"}
            </Text>
          </View>
        </TouchableWithoutFeedback>
      );
    }

    return (
      <FlatList
        ref={flatListRef}
        data={messages}
        keyExtractor={(item) => item.id}
        renderItem={renderMessage}
        extraData={[speakingId, copiedId, isStreaming, colors]}
        contentContainerStyle={styles.messagesList}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        showsVerticalScrollIndicator={false}
        onScroll={(e) => {
          const { layoutMeasurement, contentOffset, contentSize } = e.nativeEvent;
          const isAtBottom = layoutMeasurement.height + contentOffset.y >= contentSize.height - 50;
          setIsAutoScrollEnabled(isAtBottom);
          setShowScrollButton(!isAtBottom && contentSize.height > layoutMeasurement.height);
        }}
        onContentSizeChange={() => {
          if (isAutoScrollEnabled) scrollToBottom();
        }}
        onLayout={() => {
          if (isAutoScrollEnabled) {
            setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 100);
          }
        }}
        refreshControl={
          activeConversationId ? (
            <RefreshControl
              refreshing={isRefreshing}
              onRefresh={onRefresh}
              enabled={!isStreaming}
              tintColor={colors.text}
              colors={[colors.text]}
            />
          ) : undefined
        }
        ListFooterComponent={
          <View style={{ paddingBottom: 40 }}>
            {isTyping && !isBotStreaming && <TypingIndicator color={colors.text} isDark={isDark} />}
            <Text style={[styles.disclaimerText, { color: colors.textSecondary }]}>Tailo is AI and can make mistakes.</Text>
          </View>
        }
      />
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, !showVideo && { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      {showVideo && (
        <>
          <VideoView
            player={bgPlayer}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            nativeControls={false}
          />
          <View
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: isDark ? 'rgba(0, 0, 0, 0.55)' : 'rgba(255, 255, 255, 0.2)' },
            ]}
          />
        </>
      )}

      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <Reanimated.View style={{ flex: 1 }} entering={FadeIn.duration(400).delay(100)}>
          <View style={styles.innerContainer}>
            <View style={styles.header}>
              <View style={styles.headerLeft}>
                <TouchableOpacity style={[styles.headerIcon, { backgroundColor: headerIconBg }]} onPress={() => router.back()}>
                  <Image source={arrowIcon} style={{ width: 24, height: 24, tintColor: colors.text }} resizeMode="contain" />
                </TouchableOpacity>
              </View>

              <View style={styles.headerRight}>
                {(isChatActive || !!loadError) && (
                  <TouchableOpacity
                    style={[styles.headerIcon, { marginRight: 8, backgroundColor: headerIconBg }]}
                    onPress={handleNewChat}
                    accessibilityLabel="New chat"
                  >
                    <SquarePen size={20} color={colors.text} strokeWidth={1.5} />
                  </TouchableOpacity>
                )}
                <TouchableOpacity
                  style={[styles.headerIcon, { backgroundColor: headerIconBg }]}
                  onPress={toggleDrawer}
                  accessibilityLabel="Open menu"
                >
                  <Image source={groupIcon} style={{ width: 18, height: 18, tintColor: colors.text }} resizeMode="contain" />
                </TouchableOpacity>
              </View>
            </View>

            <View style={styles.content}>{renderContent()}</View>
          </View>

          {isChatActive && showScrollButton && (
            <View style={styles.fabContainer}>
              <TouchableOpacity
                style={[styles.fabButton, { backgroundColor: headerIconBg, borderColor: colors.border }]}
                onPress={() => flatListRef.current?.scrollToEnd({ animated: true })}
              >
                <ArrowDown size={20} color={colors.text} />
              </TouchableOpacity>
            </View>
          )}

          <View style={styles.inputSection}>
            <View
              style={[
                styles.inputPill,
                { backgroundColor: isDark ? 'rgba(38, 38, 38, 0.95)' : 'rgba(255, 255, 255, 0.95)' },
              ]}
            >
              <TouchableOpacity
                style={[styles.plusButton, isStreaming && styles.actionDisabled]}
                onPress={handleImagePick}
                disabled={isStreaming}
                accessibilityLabel="Upload a photo for skin tone analysis"
              >
                <Plus size={36} color={colors.text} strokeWidth={1} />
              </TouchableOpacity>

              <TextInput
                style={[styles.input, { fontSize: inputText.length === 0 ? 22 : 18, color: colors.text }]}
                placeholder="Ask Tailo"
                placeholderTextColor={colors.textSecondary}
                value={inputText}
                onChangeText={setInputText}
                multiline={true}
                maxLength={MAX_MESSAGE_LENGTH}
                onFocus={() => {
                  setIsAutoScrollEnabled(true);
                  setTimeout(() => flatListRef.current?.scrollToEnd({ animated: true }), 150);
                }}
              />

              {isStreaming ? (
                <TouchableOpacity
                  style={[styles.sendButtonInner, { backgroundColor: colors.text }]}
                  onPress={stopGeneration}
                  accessibilityLabel="Stop generating"
                >
                  <Square size={18} color={colors.background} fill={colors.background} />
                </TouchableOpacity>
              ) : (
                <TouchableOpacity
                  style={[styles.sendButtonInner, { backgroundColor: colors.text, opacity: canSend ? 1 : 0.4 }]}
                  onPress={handleSend}
                  disabled={!canSend}
                  accessibilityLabel="Send message"
                >
                  <ArrowUp size={22} color={colors.background} />
                </TouchableOpacity>
              )}
            </View>
          </View>

          <RecommendationModal
            recommendations={activeRecommendations}
            onClose={() => setActiveRecommendations(null)}
          />
        </Reanimated.View>
      </KeyboardAvoidingView>

      <ChatDrawer
        isOpen={isDrawerOpen}
        slideAnim={slideAnim}
        onClose={toggleDrawer}
        onNewChat={handleNewChat}
        onSelectConversation={handleSelectConversation}
        onConversationDeleted={handleConversationDeleted}
        onSkinToneAnalysis={handleImagePick}
        user={user}
        activeConversationId={activeConversationId}
      />
    </SafeAreaView>
  );
}

const TypingIndicator = ({ color, isDark }: { color: string; isDark: boolean }) => {
  const [dotCount, setDotCount] = useState(1);

  useEffect(() => {
    const timer = setInterval(() => setDotCount(c => (c % 3) + 1), 400);
    return () => clearInterval(timer);
  }, []);

  return (
    <View style={styles.botMessageContainer}>
      <MetallicShimmerText
        text={`Thinking${'.'.repeat(dotCount)}`}
        style={styles.botMessageText}
        shimmerColor={isDark ? 'white' : 'dark'}
        baseTextColor={color}
      />
    </View>
  );
};

const TypewriterText = React.memo(({ text, isGenerating, onComplete, markdownStyle }: {
  text: string;
  isGenerating?: boolean;
  onComplete?: () => void;
  markdownStyle: any;
}) => {
  const safeText = text || '';
  const [displayedText, setDisplayedText] = useState('');
  const indexRef = useRef(0);
  const hasCompletedRef = useRef(false);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const tick = () => {
      if (indexRef.current < safeText.length) {
        const diff = safeText.length - indexRef.current;
        const chunkSize = diff > 20 ? 2 : 1;
        indexRef.current = Math.min(indexRef.current + chunkSize, safeText.length);
        setDisplayedText(safeText.slice(0, indexRef.current));
        timerRef.current = setTimeout(tick, 30);
      }
    };

    // Only start ticking if there's new text to show
    if (indexRef.current < safeText.length) {
      tick();
    }

    return () => {
      if (timerRef.current) clearTimeout(timerRef.current);
    };
  }, [safeText]);

  // Separate effect for completion callback
  useEffect(() => {
    if (isGenerating === false && indexRef.current >= safeText.length && !hasCompletedRef.current) {
      hasCompletedRef.current = true;
      if (onComplete) onComplete();
    }
  }, [isGenerating, displayedText, safeText, onComplete]);

  // Auto-close markdown tags so they render formatted while typing instead of showing raw stars
  const getFormattedText = (value: string) => {
    let result = value.replace(/🔗/g, '');

    const trailingWhitespaceMatch = result.match(/\s+$/);
    const trailingWhitespace = trailingWhitespaceMatch ? trailingWhitespaceMatch[0] : '';
    if (trailingWhitespace) {
      result = result.substring(0, result.length - trailingWhitespace.length);
    }

    // Strip dangling trailing markdown characters that cause visual glitches during typing
    result = result.replace(/[*_`]+$/, '');

    const boldCount = (result.match(/\*\*/g) || []).length;
    if (boldCount % 2 !== 0) {
      result += '**';
    }

    // Unclosed single * (ignoring ** and list bullet points)
    const listStarsCount = (result.match(/(^|\n)\s*\*(?=\s)/g) || []).length;
    const singleStars = (result.match(/\*/g) || []).length - (boldCount * 2) - listStarsCount;
    if (singleStars % 2 !== 0) {
      result += '*';
    }

    const backticks = (result.match(/`/g) || []).length;
    if (backticks % 2 !== 0) {
      result += '`';
    }

    return result + trailingWhitespace;
  };

  return <Markdown rules={markdownRules as any} style={markdownStyle}>{getFormattedText(displayedText)}</Markdown>;
});

const createMarkdownStyles = (colors: ThemeColors) => StyleSheet.create({
  body: {
    fontSize: 17,
    color: colors.text,
    fontFamily: 'Inter_400Regular',
    lineHeight: 26,
    letterSpacing: 0.3,
  },
  strong: {
    fontWeight: 'bold',
  },
  em: {
    fontStyle: 'italic',
  },
  p: {
    marginTop: 0,
    marginBottom: 8,
  },
  list_item: {
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  bullet_list: {
    marginBottom: 8,
  },
  hr: {
    backgroundColor: colors.border,
    height: 1,
    marginVertical: 16,
    width: '100%',
  },
  link: {
    color: colors.text,
    fontFamily: 'Inter_600Medium',
    fontWeight: 'bold',
  },
  code_inline: {
    backgroundColor: colors.surface,
    color: colors.text,
  },
  hollowCircle: {
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 1.5,
    borderColor: colors.text,
    marginRight: 12,
    marginTop: 8,
  },
});

const markdownRules = {
  link: (node: any, children: any, parent: any, styles: any) => {
    return (
      <Text
        key={node.key}
        style={styles.link}
        onPress={() => {
          let url = node.attributes.href;
          if (!url) return;
          if (url.startsWith('/')) {
            globalRouter.push(url);
            return;
          }
          if (!url.startsWith('http://') && !url.startsWith('https://')) {
            url = 'https://' + url;
          }
          Linking.openURL(url).catch(() => Alert.alert("Couldn't open link", 'Please try again later.'));
        }}
      >
        {children}
      </Text>
    );
  },
  bullet_list_icon: () => null,
  list_item: (node: any, children: any, parent: any, styles: any) => {
    return (
      <View key={node.key} style={styles.list_item}>
        <View style={styles.hollowCircle} />
        <View style={{ flex: 1 }}>
          {children}
        </View>
      </View>
    );
  },
};

const styles = StyleSheet.create({
  safeArea: { flex: 1, backgroundColor: 'transparent' },
  container: { flex: 1, backgroundColor: 'transparent' },
  innerContainer: { flex: 1 },
  header: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    paddingHorizontal: 16, paddingVertical: 12, marginTop: Platform.OS === 'android' ? 24 : 0, zIndex: 10,
  },
  headerLeft: { flexDirection: 'row', alignItems: 'center' },
  headerRight: { flexDirection: 'row', alignItems: 'center' },
  headerIcon: {
    padding: 8, borderRadius: 20, justifyContent: 'center', alignItems: 'center',
  },
  content: { flex: 1 },
  centerContent: { flex: 1, alignItems: 'center', justifyContent: 'center', paddingBottom: 40, paddingHorizontal: 24 },
  centerImage: { width: 48, height: 48, marginBottom: 20 },
  welcomeText: {
    fontSize: 32, fontWeight: '400', fontFamily: 'Inter_400Regular',
    textAlign: 'center', lineHeight: 40,
    textShadowOffset: { width: 0, height: 1 }, textShadowRadius: 8,
  },
  loadErrorTitle: { fontSize: 18, fontFamily: 'Inter_700Bold', marginTop: 16, marginBottom: 8, textAlign: 'center' },
  loadErrorMessage: { fontSize: 14, fontFamily: 'Inter_400Regular', textAlign: 'center', marginBottom: 24 },
  loadErrorActions: { flexDirection: 'row', gap: 12 },
  loadErrorButton: { paddingHorizontal: 24, paddingVertical: 12, borderRadius: 24 },
  loadErrorButtonText: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  messagesList: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 24 },
  userMessageContainer: { alignItems: 'flex-end', marginBottom: 24 },
  userImage: { width: 200, height: 250, borderRadius: 12 },
  userMessageBubble: {
    paddingHorizontal: 18, paddingVertical: 14,
    borderRadius: 24, maxWidth: '85%',
  },
  userMessageText: { fontSize: 17, fontFamily: 'Inter_400Regular', lineHeight: 26, letterSpacing: 0.2 },
  botMessageContainer: { marginBottom: 24, width: '100%' },
  botMessageText: { fontSize: 16, fontFamily: 'Inter_400Regular', lineHeight: 24, paddingHorizontal: 4 },
  recSkeletonCard: { width: 140, height: 170, borderRadius: 12, overflow: 'hidden' },
  recSkeletonImage: { width: '100%', height: 100 },
  recSkeletonLine: { height: 10, borderRadius: 4 },
  recommendationsButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 16,
    borderRadius: 12,
    borderWidth: 1,
    alignSelf: 'flex-start',
    marginTop: 8,
    marginBottom: 4,
  },
  recommendationsButtonText: { marginLeft: 8, fontSize: 14, fontWeight: '600', fontFamily: 'Inter_600SemiBold' },
  errorRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    marginTop: 4,
    gap: 10,
  },
  errorText: { flex: 1, fontSize: 14, fontFamily: 'Inter_400Regular', lineHeight: 20 },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 16,
    paddingVertical: 6,
    paddingHorizontal: 12,
    gap: 6,
  },
  retryButtonText: { fontSize: 13, fontFamily: 'Inter_600SemiBold' },
  botActionRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', width: '100%', marginTop: 16 },
  botActionLeft: { flexDirection: 'row', alignItems: 'center' },
  actionIcon: { padding: 8, marginRight: 4 },
  actionDisabled: { opacity: 0.35 },
  disclaimerText: { textAlign: 'left', fontSize: 14, fontFamily: 'Inter_400Regular', marginBottom: 15 },
  inputSection: { paddingHorizontal: 16, paddingBottom: Platform.OS === 'ios' ? 16 : 24, backgroundColor: 'transparent' },
  inputPill: {
    flexDirection: 'row', alignItems: 'center',
    borderRadius: 40, minHeight: 72, paddingLeft: 12, paddingRight: 12,
    shadowColor: '#000', shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.1, shadowRadius: 8, elevation: 4,
  },
  plusButton: { padding: 4, marginRight: 4, justifyContent: 'center', alignItems: 'center' },
  input: { flex: 1, minHeight: 40, maxHeight: 120, fontFamily: 'Inter_400Regular', paddingVertical: 8, marginLeft: 8 },
  sendButtonInner: { width: 44, height: 44, borderRadius: 22, justifyContent: 'center', alignItems: 'center', marginLeft: 8 },
  fabContainer: {
    position: 'absolute',
    bottom: Platform.OS === 'ios' ? 100 : 110,
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 20,
  },
  fabButton: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    borderWidth: 1,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 4,
    elevation: 3,
  },
});
