import React, { memo, useRef, useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  TouchableWithoutFeedback,
  Animated,
  SafeAreaView,
  Dimensions,
  Platform,
  Image,
  Alert,
  ActivityIndicator,
  RefreshControl,
} from 'react-native';
import * as Haptics from 'expo-haptics';
import { useRouter } from 'expo-router';
import { X, SquarePen, Search, Camera, Ruler, Sparkles, Settings } from 'lucide-react-native';
import { InfiniteData, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import client from '../../api/axios/client';
import { ENDPOINTS } from '../../api/endpoints';
import useTheme from '../../hooks/useTheme';
import { getErrorMessage } from '../../utils/errorHandler';
import { IUser } from '../../types/auth.types';

const { height } = Dimensions.get('window');
const MID_Y = height * 0.25;
const PAGE_SIZE = 10;

type ConversationSummary = {
  _id: string;
  title: string;
  last_message_at?: string;
};

type ChatDrawerProps = {
  isOpen: boolean;
  slideAnim: Animated.Value;
  onClose: () => void;
  onNewChat: () => void;
  onSelectConversation: (id: string) => void;
  /** Called after a conversation was deleted on the server */
  onConversationDeleted: (id: string) => void;
  /** Starts the chat's photo upload flow for skin tone analysis */
  onSkinToneAnalysis: () => void;
  user: IUser | null;
  activeConversationId?: string | null;
};

const getInitials = (name?: string) => {
  const parts = (name || '').trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  return ((parts[0][0] || '') + (parts.length > 1 ? parts[parts.length - 1][0] : '')).toUpperCase();
};

const ChatDrawer = ({
  isOpen,
  onClose,
  onNewChat,
  onSelectConversation,
  onConversationDeleted,
  onSkinToneAnalysis,
  user,
  activeConversationId,
}: ChatDrawerProps) => {
  const router = useRouter();
  const queryClient = useQueryClient();
  const { colors } = useTheme();
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [isManualRefresh, setIsManualRefresh] = useState(false);
  const [avatarFailed, setAvatarFailed] = useState(false);

  const queryKey = useMemo(() => ['conversations', 'drawer', PAGE_SIZE], []);

  const {
    data,
    isLoading,
    isError,
    error,
    refetch,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
  } = useInfiniteQuery({
    queryKey,
    queryFn: async ({ pageParam }): Promise<ConversationSummary[]> => {
      const res = await client.get(ENDPOINTS.CHAT.CONVERSATIONS({ limit: PAGE_SIZE, offset: pageParam }));
      return res.data?.data ?? [];
    },
    getNextPageParam: (lastPage, allPages) =>
      lastPage.length === PAGE_SIZE ? allPages.reduce((sum, page) => sum + page.length, 0) : undefined,
    initialPageParam: 0,
    enabled: isOpen,
  });

  const conversations = data?.pages.flat() ?? [];
  const errorMessage = useMemo(() => (error ? getErrorMessage(error) : ''), [error]);

  const scrollY = useRef(new Animated.Value(0)).current;
  const enterAnim = useRef(new Animated.Value(height)).current;
  const flatListRef = useRef<any>(null);

  useEffect(() => {
    if (isOpen) {
      flatListRef.current?.scrollToOffset({ offset: 0, animated: false });
      // The list can change from other screens (new chats, search, deletes); refresh on every open
      if (data) refetch();
      Animated.spring(enterAnim, {
        toValue: 0,
        useNativeDriver: true,
        bounciness: 4,
      }).start();
    } else {
      Animated.timing(enterAnim, {
        toValue: height,
        duration: 300,
        useNativeDriver: true,
      }).start();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    setAvatarFailed(false);
  }, [user?.profileImageUrl, user?.avatar]);

  const sheetTranslateY = scrollY.interpolate({
    inputRange: [-height, 0, MID_Y],
    outputRange: [MID_Y + height, MID_Y, 0],
    extrapolate: 'clamp',
  });

  const overlayOpacity = enterAnim.interpolate({
    inputRange: [0, height],
    outputRange: [1, 0],
    extrapolate: 'clamp',
  });

  const handleManualRefresh = async () => {
    setIsManualRefresh(true);
    try {
      await refetch();
    } finally {
      setIsManualRefresh(false);
    }
  };

  const deleteConversation = async (item: ConversationSummary) => {
    setDeletingId(item._id);
    try {
      await client.delete(ENDPOINTS.CHAT.DELETE_CONVERSATION(item._id));
      queryClient.setQueryData<InfiniteData<ConversationSummary[], number>>(queryKey, (old) =>
        old ? { ...old, pages: old.pages.map(page => page.filter(c => c._id !== item._id)) } : old
      );
      queryClient.invalidateQueries({ queryKey: ['conversations'] });
      onConversationDeleted(item._id);
    } catch (err) {
      Alert.alert("Couldn't delete chat", getErrorMessage(err));
    } finally {
      setDeletingId(null);
    }
  };

  const confirmDelete = (item: ConversationSummary) => {
    if (deletingId) return;
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    Alert.alert('Delete chat?', `"${item.title}" will be permanently deleted.`, [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Delete', style: 'destructive', onPress: () => deleteConversation(item) },
    ]);
  };

  const renderRecentItem = ({ item }: { item: ConversationSummary }) => {
    const isActive = item._id === activeConversationId;
    const isDeleting = item._id === deletingId;
    return (
      <TouchableOpacity
        style={[styles.recentItem, isActive && { backgroundColor: colors.surface }, isDeleting && { opacity: 0.5 }]}
        onPress={() => onSelectConversation(item._id)}
        onLongPress={() => confirmDelete(item)}
        delayLongPress={350}
        disabled={isDeleting}
      >
        <Text style={[styles.recentItemText, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
        {isDeleting && <ActivityIndicator size="small" color={colors.textSecondary} />}
      </TouchableOpacity>
    );
  };

  const avatarUri = !avatarFailed ? user?.profileImageUrl || user?.avatar || '' : '';

  const menuItem = (icon: React.ReactNode, label: string, onPress?: () => void) => (
    <TouchableOpacity
      style={styles.menuItem}
      onPress={() => {
        Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
        onPress?.();
      }}
    >
      {icon}
      <Text style={[styles.menuItemText, { color: colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Animated.View
      style={[StyleSheet.absoluteFill, { zIndex: 100, transform: [{ translateY: enterAnim }] }]}
      pointerEvents={isOpen ? 'box-none' : 'none'}
    >
      <TouchableWithoutFeedback onPress={onClose}>
        <Animated.View style={[styles.drawerOverlay, { opacity: overlayOpacity }]} />
      </TouchableWithoutFeedback>

      <Animated.View
        style={[styles.sheetBackground, { backgroundColor: colors.background, transform: [{ translateY: sheetTranslateY }] }]}
      />

      <View style={StyleSheet.absoluteFill} pointerEvents="box-none">
        <Animated.FlatList
          ref={flatListRef}
          data={conversations}
          keyExtractor={(item: ConversationSummary) => item._id}
          renderItem={renderRecentItem}
          showsVerticalScrollIndicator={false}
          bounces={true}
          onEndReached={() => {
            if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
              fetchNextPage();
            }
          }}
          onEndReachedThreshold={0.5}
          onScroll={Animated.event(
            [{ nativeEvent: { contentOffset: { y: scrollY } } }],
            { useNativeDriver: true }
          )}
          scrollEventThrottle={16}
          onScrollEndDrag={(e) => {
            // Pulling the sheet down past the top dismisses it (iOS overscroll)
            if (e.nativeEvent.contentOffset.y < -60) {
              onClose();
            }
          }}
          // On iOS the same pull-down gesture closes the sheet, so pull-to-refresh is Android only;
          // the list also refreshes every time the drawer opens
          refreshControl={
            Platform.OS === 'android' ? (
              <RefreshControl
                refreshing={isManualRefresh}
                onRefresh={handleManualRefresh}
                colors={[colors.text]}
                progressViewOffset={MID_Y}
              />
            ) : undefined
          }
          contentContainerStyle={{ paddingBottom: 100 }}
          ListHeaderComponent={
            <View>
              <TouchableWithoutFeedback onPress={onClose}>
                <View style={{ height: MID_Y }} />
              </TouchableWithoutFeedback>

              <View style={styles.dragHandleContainer}>
                <View style={[styles.dragHandle, { backgroundColor: colors.border }]} />
              </View>

              <View style={styles.header}>
                <Text style={[styles.title, { color: colors.text }]}>Tailo</Text>
                <TouchableOpacity onPress={onClose} style={[styles.closeBtn, { backgroundColor: colors.surface }]}>
                  <X size={20} color={colors.text} strokeWidth={2} />
                </TouchableOpacity>
              </View>

              <TouchableOpacity style={[styles.newChatPill, { backgroundColor: colors.surface }]} onPress={onNewChat}>
                <SquarePen size={20} color={colors.text} strokeWidth={1.5} />
                <Text style={[styles.newChatText, { color: colors.text }]}>New chat</Text>
              </TouchableOpacity>

              {menuItem(<Search size={22} color={colors.text} strokeWidth={1.5} />, 'Search chats', () => {
                onClose();
                router.push('/search-chats');
              })}

              {menuItem(<Camera size={22} color={colors.text} strokeWidth={1.5} />, 'Skin Tone Analysis', () => {
                onClose();
                onSkinToneAnalysis();
              })}

              {menuItem(<Ruler size={22} color={colors.text} strokeWidth={1.5} />, 'Measurement', () => {
                onClose();
                router.push({
                  pathname: '/measurement-camera',
                  params: { conversationId: activeConversationId || '' },
                });
              })}

              {menuItem(<Sparkles size={22} color={colors.text} strokeWidth={1.5} />, 'Virtual Try on', () => {
                // Try-on starts from a product page, so take the user to the shop
                onClose();
                router.navigate('/');
              })}

              <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Recent</Text>
              {isLoading && (
                <View style={styles.skeletonContainer}>
                  <View style={[styles.skeletonBar, { backgroundColor: colors.skeleton }]} />
                  <View style={[styles.skeletonBar, { width: '80%', backgroundColor: colors.skeleton }]} />
                  <View style={[styles.skeletonBar, { width: '90%', backgroundColor: colors.skeleton }]} />
                </View>
              )}
            </View>
          }
          ListFooterComponent={
            isFetchingNextPage ? (
              <View style={styles.skeletonContainer}>
                <View style={[styles.skeletonBar, { width: '70%', height: 16, backgroundColor: colors.skeleton }]} />
                <View style={[styles.skeletonBar, { width: '50%', height: 16, backgroundColor: colors.skeleton }]} />
              </View>
            ) : isFetchNextPageError ? (
              <View style={styles.inlineError}>
                <Text style={[styles.inlineErrorText, { color: colors.textSecondary }]}>Couldn't load more chats.</Text>
                <TouchableOpacity onPress={() => fetchNextPage()}>
                  <Text style={[styles.retryLink, { color: colors.text }]}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : null
          }
          ListEmptyComponent={
            isLoading ? null : isError ? (
              <View style={styles.inlineError}>
                <Text style={[styles.inlineErrorText, { color: colors.textSecondary }]} numberOfLines={3}>
                  {errorMessage || "Couldn't load your chats."}
                </Text>
                <TouchableOpacity onPress={() => refetch()}>
                  <Text style={[styles.retryLink, { color: colors.text }]}>Retry</Text>
                </TouchableOpacity>
              </View>
            ) : (
              <Text style={[styles.emptyText, { color: colors.textTertiary }]}>No recent chats</Text>
            )
          }
        />

        <SafeAreaView
          style={[styles.stickyFooterSafeArea, { backgroundColor: colors.background, borderTopColor: colors.border }]}
          pointerEvents="box-none"
        >
          <View style={styles.footer}>
            <View style={styles.userRow}>
              {avatarUri ? (
                <Image source={{ uri: avatarUri }} style={styles.avatar} onError={() => setAvatarFailed(true)} />
              ) : (
                <View style={[styles.avatarPlaceholder, { backgroundColor: colors.text }]}>
                  <Text style={[styles.avatarInitials, { color: colors.background }]}>{getInitials(user?.name)}</Text>
                </View>
              )}
              <View style={styles.userInfo}>
                <Text style={[styles.userName, { color: colors.text }]} numberOfLines={1}>{user?.name || 'Account'}</Text>
                {!!user?.email && (
                  <Text style={[styles.userSub, { color: colors.textSecondary }]} numberOfLines={1}>{user.email}</Text>
                )}
              </View>
            </View>
            <TouchableOpacity
              onPress={() => {
                onClose();
                router.push('/profile');
              }}
              hitSlop={10}
              accessibilityLabel="Account settings"
            >
              <Settings size={24} color={colors.text} strokeWidth={1.5} />
            </TouchableOpacity>
          </View>
        </SafeAreaView>
      </View>
    </Animated.View>
  );
};

const styles = StyleSheet.create({
  drawerOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  sheetBackground: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    height: height * 2,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: -4 },
    shadowOpacity: 0.1,
    shadowRadius: 12,
    elevation: 20,
  },
  dragHandleContainer: {
    alignItems: 'center',
    paddingTop: 12,
    paddingBottom: 4,
  },
  dragHandle: {
    width: 40,
    height: 5,
    borderRadius: 3,
  },
  stickyFooterSafeArea: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    borderTopWidth: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  title: {
    fontSize: 22,
    fontWeight: '500',
  },
  closeBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  newChatPill: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 24,
    paddingVertical: 14,
    paddingHorizontal: 20,
    marginHorizontal: 16,
    marginBottom: 8,
  },
  newChatText: {
    fontSize: 16,
    marginLeft: 16,
    fontWeight: '400',
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  menuItemText: {
    fontSize: 16,
    marginLeft: 16,
    fontWeight: '400',
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '500',
    paddingHorizontal: 20,
    marginTop: 16,
    marginBottom: 8,
  },
  recentItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 14,
    paddingHorizontal: 20,
  },
  recentItemText: {
    flex: 1,
    fontSize: 16,
    fontWeight: '400',
    marginRight: 8,
  },
  skeletonContainer: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  skeletonBar: {
    height: 20,
    borderRadius: 4,
    marginBottom: 16,
  },
  emptyText: {
    fontSize: 15,
    paddingHorizontal: 20,
    paddingVertical: 10,
  },
  inlineError: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  inlineErrorText: {
    flex: 1,
    fontSize: 14,
    marginRight: 12,
  },
  retryLink: {
    fontSize: 15,
    fontWeight: '600',
    textDecorationLine: 'underline',
  },
  footer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 16,
  },
  userRow: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    marginRight: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
  },
  avatarPlaceholder: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarInitials: {
    fontSize: 15,
    fontWeight: '600',
  },
  userInfo: {
    flex: 1,
    marginLeft: 12,
  },
  userName: {
    fontSize: 15,
    fontWeight: '500',
  },
  userSub: {
    fontSize: 13,
  },
});

export default memo(ChatDrawer);
