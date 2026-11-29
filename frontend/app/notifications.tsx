import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../src/components/shared/Header';
import EmptyState from '../src/components/ui/EmptyState';
import useTheme from '../src/hooks/useTheme';
import notificationService from '../src/api/services/notification.service';
import { useNotificationStore } from '../src/store/useNotificationStore';
import { INotification, NotificationType } from '../src/types/commerce.types';
import { getErrorMessage } from '../src/utils/errorHandler';
import { formatRelativeTime } from '../src/utils/formatters';

const PAGE_SIZE = 20;

const ICONS: Record<NotificationType, keyof typeof Ionicons.glyphMap> = {
  order: 'cube-outline',
  try_on: 'shirt-outline',
  account: 'person-outline',
};

/** Merges pages without duplicates (new notifications can shift items between pages) */
const mergeById = (existing: INotification[], incoming: INotification[]) => {
  const seen = new Set(existing.map((n) => n._id));
  return [...existing, ...incoming.filter((n) => !seen.has(n._id))];
};

export default function NotificationsScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const setUnreadCount = useNotificationStore((s) => s.setUnreadCount);

  const [items, setItems] = useState<INotification[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [loadMoreError, setLoadMoreError] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hasNextPage, setHasNextPage] = useState(false);
  const [isMarkingAll, setIsMarkingAll] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);

  const pageRef = useRef(1);
  const hasLoadedRef = useRef(false);
  const requestInFlightRef = useRef(false);

  const loadFirstPage = useCallback(
    async (mode: 'initial' | 'refresh' | 'silent') => {
      if (mode === 'initial') setIsLoading(true);
      if (mode === 'refresh') setIsRefreshing(true);
      requestInFlightRef.current = true;
      try {
        const page = await notificationService.list(1, PAGE_SIZE);
        setUnreadCount(page.unreadCount);
        if (mode === 'silent' && hasLoadedRef.current) {
          // Coming back to the screen: put new and updated items on top, keep the pages already loaded
          const freshIds = new Set(page.items.map((n) => n._id));
          setItems((prev) => [...page.items, ...prev.filter((n) => !freshIds.has(n._id))]);
        } else {
          setItems(page.items);
          setHasNextPage(page.pagination.hasNextPage);
          pageRef.current = 1;
        }
        hasLoadedRef.current = true;
        setError(null);
        setLoadMoreError(null);
      } catch (err) {
        const message = getErrorMessage(err);
        if (!hasLoadedRef.current) setError(message);
        else if (mode === 'refresh') Alert.alert('Could not refresh', message);
      } finally {
        requestInFlightRef.current = false;
        setIsLoading(false);
        setIsRefreshing(false);
      }
    },
    [setUnreadCount]
  );

  useFocusEffect(
    useCallback(() => {
      loadFirstPage(hasLoadedRef.current ? 'silent' : 'initial');
    }, [loadFirstPage])
  );

  const loadMore = async (isRetry = false) => {
    // After a failed page, wait for an explicit retry instead of looping on onEndReached
    if (!hasNextPage || requestInFlightRef.current || (loadMoreError && !isRetry)) return;
    setLoadMoreError(null);
    requestInFlightRef.current = true;
    setIsLoadingMore(true);
    try {
      const nextPage = pageRef.current + 1;
      const page = await notificationService.list(nextPage, PAGE_SIZE);
      setItems((prev) => mergeById(prev, page.items));
      setHasNextPage(page.pagination.hasNextPage);
      setUnreadCount(page.unreadCount);
      pageRef.current = nextPage;
    } catch (err) {
      setLoadMoreError(getErrorMessage(err));
    } finally {
      requestInFlightRef.current = false;
      setIsLoadingMore(false);
    }
  };

  const markLocalRead = (id: string) => {
    const now = new Date().toISOString();
    setItems((prev) => prev.map((n) => (n._id === id && !n.readAt ? { ...n, readAt: now } : n)));
  };

  const openTarget = (item: INotification) => {
    const { orderId, productId } = item.data || {};
    if (item.type === 'order' && orderId) {
      router.push(`/orders/${orderId}`);
    } else if (item.type === 'try_on' && productId) {
      router.push(`/product/try-on/${productId}`);
    }
  };

  const handlePress = async (item: INotification) => {
    if (busyId) return;
    if (!item.readAt) {
      // Mark read optimistically so the badge drops right away; roll back if the server refuses
      markLocalRead(item._id);
      const previousCount = useNotificationStore.getState().unreadCount;
      setUnreadCount(previousCount - 1);
      notificationService.markRead(item._id).catch(() => {
        setItems((prev) => prev.map((n) => (n._id === item._id ? { ...n, readAt: null } : n)));
        useNotificationStore.getState().refreshUnreadCount();
      });
    }
    openTarget(item);
  };

  const handleMarkAllRead = async () => {
    if (isMarkingAll) return;
    setIsMarkingAll(true);
    try {
      await notificationService.markAllRead();
      const now = new Date().toISOString();
      setItems((prev) => prev.map((n) => (n.readAt ? n : { ...n, readAt: now })));
      setUnreadCount(0);
    } catch (err) {
      Alert.alert('Could not mark as read', getErrorMessage(err));
    } finally {
      setIsMarkingAll(false);
    }
  };

  const handleLongPress = (item: INotification) => {
    if (busyId) return;
    Alert.alert('Delete notification?', item.title, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setBusyId(item._id);
          try {
            await notificationService.remove(item._id);
            setItems((prev) => prev.filter((n) => n._id !== item._id));
            if (!item.readAt) setUnreadCount(useNotificationStore.getState().unreadCount - 1);
          } catch (err) {
            Alert.alert('Could not delete notification', getErrorMessage(err));
          } finally {
            setBusyId(null);
          }
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: INotification }) => {
    const isUnread = !item.readAt;
    const isBusy = busyId === item._id;
    return (
      <TouchableOpacity
        onPress={() => handlePress(item)}
        onLongPress={() => handleLongPress(item)}
        delayLongPress={350}
        activeOpacity={0.7}
        disabled={isBusy}
        style={[
          styles.item,
          { borderBottomColor: colors.border, backgroundColor: isUnread ? colors.surface : colors.background },
          isBusy ? styles.dimmed : null,
        ]}
        accessibilityHint="Long press to delete"
      >
        <View style={[styles.iconWrap, { backgroundColor: isUnread ? colors.text : colors.surface }]}>
          <Ionicons name={ICONS[item.type] || 'notifications-outline'} size={20} color={isUnread ? colors.background : colors.text} />
        </View>
        <View style={styles.itemBody}>
          <View style={styles.itemTitleRow}>
            <Text
              style={[styles.itemTitle, { color: colors.text }, isUnread ? styles.itemTitleUnread : null]}
              numberOfLines={2}
            >
              {item.title}
            </Text>
            {isUnread && <View style={[styles.unreadDot, { backgroundColor: colors.text }]} />}
          </View>
          {!!item.body && (
            <Text style={[styles.itemText, { color: colors.textSecondary }]} numberOfLines={3}>
              {item.body}
            </Text>
          )}
          <Text style={[styles.itemTime, { color: colors.textTertiary }]}>{formatRelativeTime(item.createdAt)}</Text>
        </View>
        {isBusy && <ActivityIndicator size="small" color={colors.text} style={styles.itemSpinner} />}
      </TouchableOpacity>
    );
  };

  const renderFooter = () => {
    if (isLoadingMore) {
      return <ActivityIndicator size="small" color={colors.text} style={styles.footerLoader} />;
    }
    if (loadMoreError) {
      return (
        <View style={styles.footerError}>
          <Text style={[styles.footerErrorText, { color: colors.textSecondary }]}>{loadMoreError}</Text>
          <TouchableOpacity
            onPress={() => loadMore(true)}
            hitSlop={8}
          >
            <Text style={[styles.linkText, { color: colors.text }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return null;
  };

  const renderBody = () => {
    if (isLoading) {
      return <ActivityIndicator size="large" color={colors.text} style={styles.loader} />;
    }
    if (error) {
      return (
        <EmptyState
          icon={<Ionicons name="cloud-offline-outline" size={64} color={colors.textTertiary} />}
          title="Couldn't load notifications"
          description={error}
          actionTitle="Try again"
          onActionPress={() => loadFirstPage('initial')}
        />
      );
    }
    return (
      <FlatList
        data={items}
        keyExtractor={(item) => item._id}
        renderItem={renderItem}
        onEndReached={() => loadMore()}
        onEndReachedThreshold={0.4}
        ListFooterComponent={renderFooter}
        contentContainerStyle={[
          items.length === 0 ? styles.listEmpty : null,
          { paddingBottom: insets.bottom + 24 },
        ]}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={() => loadFirstPage('refresh')} tintColor={colors.text} />
        }
        ListHeaderComponent={
          unreadCount > 0 && items.length > 0 ? (
            <View style={[styles.listHeader, { borderBottomColor: colors.border }]}>
              <Text style={[styles.unreadText, { color: colors.textSecondary }]}>
                {unreadCount} unread
              </Text>
              <TouchableOpacity onPress={handleMarkAllRead} disabled={isMarkingAll} hitSlop={8}>
                {isMarkingAll ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Text style={[styles.linkText, { color: colors.text }]}>Mark all as read</Text>
                )}
              </TouchableOpacity>
            </View>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon={<Ionicons name="notifications-off-outline" size={64} color={colors.textTertiary} />}
            title="No notifications"
            description="Order updates and finished try-ons will show up here."
          />
        }
      />
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Notifications" />
      {renderBody()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  loader: { marginTop: 60 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  listHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  unreadText: { fontSize: 13, fontFamily: 'Inter_500Medium' },
  linkText: { fontSize: 14, fontFamily: 'Inter_600SemiBold', textDecorationLine: 'underline' },
  item: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingVertical: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  iconWrap: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 14,
  },
  itemBody: { flex: 1 },
  itemTitleRow: { flexDirection: 'row', alignItems: 'flex-start' },
  itemTitle: { flex: 1, fontSize: 15, fontFamily: 'Inter_500Medium' },
  itemTitleUnread: { fontFamily: 'Inter_700Bold' },
  unreadDot: { width: 8, height: 8, borderRadius: 4, marginLeft: 8, marginTop: 6 },
  itemText: { fontSize: 14, fontFamily: 'Inter_400Regular', lineHeight: 20, marginTop: 4 },
  itemTime: { fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 6 },
  itemSpinner: { marginLeft: 8, alignSelf: 'center' },
  dimmed: { opacity: 0.5 },
  footerLoader: { marginVertical: 20 },
  footerError: { alignItems: 'center', paddingVertical: 20, paddingHorizontal: 20, gap: 8 },
  footerErrorText: { fontSize: 13, fontFamily: 'Inter_400Regular', textAlign: 'center' },
});
