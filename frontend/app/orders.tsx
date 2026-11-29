import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  FlatList,
  RefreshControl,
} from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { PackageX } from 'lucide-react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';

import Header from '../src/components/shared/Header';
import EmptyState from '../src/components/ui/EmptyState';
import useTheme from '../src/hooks/useTheme';
import orderService from '../src/api/services/order.service';
import { IOrder, OrderFilter, OrderStatus } from '../src/types/commerce.types';
import { formatCurrency, formatDate } from '../src/utils/formatters';
import { getErrorMessage } from '../src/utils/errorHandler';

const TABS: { key: OrderFilter; label: string }[] = [
  { key: 'active', label: 'Active' },
  { key: 'completed', label: 'Completed' },
  { key: 'cancelled', label: 'Cancelled' },
];

const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'Placed',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const EMPTY_COPY: Record<OrderFilter, { title: string; description: string }> = {
  active: { title: 'No active orders', description: 'Orders you place will show here until they are delivered.' },
  completed: { title: 'No completed orders', description: 'Delivered orders will show here.' },
  cancelled: { title: 'No cancelled orders', description: 'Orders you cancel will show here.' },
};

type TabState = { orders: IOrder[] | null; error: string | null };

const INITIAL_STATE: Record<OrderFilter, TabState> = {
  active: { orders: null, error: null },
  completed: { orders: null, error: null },
  cancelled: { orders: null, error: null },
};

export default function OrdersScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const [activeTab, setActiveTab] = useState<OrderFilter>('active');
  const [tabs, setTabs] = useState(INITIAL_STATE);
  const [refreshing, setRefreshing] = useState(false);
  // Latest request per tab, so a slow older response can't overwrite a newer one
  const requestIds = useRef<Record<OrderFilter, number>>({ active: 0, completed: 0, cancelled: 0 });

  const loadOrders = useCallback(async (filter: OrderFilter) => {
    const requestId = ++requestIds.current[filter];
    try {
      const orders = await orderService.getOrders(filter);
      if (requestId !== requestIds.current[filter]) return;
      setTabs((prev) => ({ ...prev, [filter]: { orders, error: null } }));
    } catch (error) {
      if (requestId !== requestIds.current[filter]) return;
      const message = getErrorMessage(error);
      setTabs((prev) => ({ ...prev, [filter]: { ...prev[filter], error: message } }));
    }
  }, []);

  // Statuses change while the user is away (and after a cancel on the details screen)
  useFocusEffect(
    useCallback(() => {
      loadOrders(activeTab);
    }, [activeTab, loadOrders])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadOrders(activeTab);
    setRefreshing(false);
  }, [activeTab, loadOrders]);

  const current = tabs[activeTab];

  const renderTab = ({ key, label }: { key: OrderFilter; label: string }) => {
    const isActive = activeTab === key;
    return (
      <TouchableOpacity
        key={key}
        style={[
          styles.tab,
          isActive && styles.activeTab,
          isActive && { backgroundColor: isDark ? colors.surfaceElevated : colors.background },
        ]}
        onPress={() => setActiveTab(key)}
        activeOpacity={0.8}
        accessibilityRole="tab"
        accessibilityState={{ selected: isActive }}
      >
        <Text
          style={[
            styles.tabText,
            { color: isActive ? colors.text : colors.textSecondary },
            isActive && styles.activeTabText,
          ]}
        >
          {label}
        </Text>
      </TouchableOpacity>
    );
  };

  const renderOrder = ({ item }: { item: IOrder }) => {
    const first = item.items[0];
    const more = item.items.length - 1;
    const isCancelled = item.status === 'cancelled';
    const isDelivered = item.status === 'delivered';

    return (
      <TouchableOpacity
        activeOpacity={0.8}
        onPress={() => router.push(`/orders/${item.id}`)}
        style={[styles.card, { borderColor: colors.border, backgroundColor: colors.background }]}
      >
        <View style={styles.cardTop}>
          <View style={styles.cardTopText}>
            <Text style={[styles.orderNumber, { color: colors.text }]}>Order #{item.orderNumber}</Text>
            <Text style={[styles.orderDate, { color: colors.textSecondary }]}>{formatDate(item.createdAt)}</Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor: isCancelled ? colors.errorLight : isDelivered ? colors.successLight : colors.surface,
              },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                { color: isCancelled ? colors.error : isDelivered ? colors.success : colors.text },
              ]}
            >
              {STATUS_LABEL[item.status] ?? item.status}
            </Text>
          </View>
        </View>

        <View style={[styles.cardDivider, { backgroundColor: colors.border }]} />

        <View style={styles.cardBody}>
          <View style={[styles.thumbnail, { backgroundColor: colors.surface }]}>
            {!!first?.thumbnail && (
              <Image source={{ uri: first.thumbnail }} style={styles.thumbnailImage} contentFit="cover" />
            )}
          </View>
          <View style={styles.cardContent}>
            <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={1}>
              {first?.name ?? 'Order'}
            </Text>
            {more > 0 ? (
              <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                +{more} more {more === 1 ? 'item' : 'items'}
              </Text>
            ) : first ? (
              <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                Size {first.size} · Qty {first.quantity}
              </Text>
            ) : null}
            <Text style={[styles.totalText, { color: colors.text }]}>{formatCurrency(item.total)}</Text>
          </View>
          <Feather name="chevron-right" size={20} color={colors.textSecondary} />
        </View>
      </TouchableOpacity>
    );
  };

  const renderBody = () => {
    // First load of this tab
    if (current.orders === null && !current.error) {
      return <ActivityIndicator size="large" color={colors.text} style={styles.loader} />;
    }

    if (current.orders === null && current.error) {
      return (
        <EmptyState
          title="Couldn't load your orders"
          description={current.error}
          icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
          actionTitle="Try Again"
          onActionPress={() => loadOrders(activeTab)}
        />
      );
    }

    return (
      <FlatList
        data={current.orders ?? []}
        renderItem={renderOrder}
        keyExtractor={(item) => item.id}
        showsVerticalScrollIndicator={false}
        contentContainerStyle={styles.listContent}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
        }
        ListHeaderComponent={
          current.error ? (
            <TouchableOpacity
              onPress={() => loadOrders(activeTab)}
              style={[styles.errorBanner, { backgroundColor: colors.errorLight, borderColor: colors.error }]}
            >
              <Text style={[styles.errorBannerText, { color: colors.error }]} numberOfLines={2}>
                {current.error}
              </Text>
              <Text style={[styles.errorBannerAction, { color: colors.text }]}>Retry</Text>
            </TouchableOpacity>
          ) : null
        }
        ListEmptyComponent={
          <View style={styles.emptyWrapper}>
            <EmptyState
              icon={<PackageX size={80} color={colors.textTertiary} />}
              title={EMPTY_COPY[activeTab].title}
              description={EMPTY_COPY[activeTab].description}
              actionTitle={activeTab === 'active' ? 'Browse products' : undefined}
              onActionPress={activeTab === 'active' ? () => router.navigate('/') : undefined}
            />
          </View>
        }
      />
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Header title="My Orders" showBell={true} />

      <View style={styles.tabContainer}>
        <View style={[styles.tabWrapper, { backgroundColor: colors.surface }]}>{TABS.map(renderTab)}</View>
      </View>

      <View style={styles.listContainer}>{renderBody()}</View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  tabContainer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
  },
  tabWrapper: {
    flexDirection: 'row',
    borderRadius: 12,
    padding: 4,
  },
  tab: {
    flex: 1,
    paddingVertical: 10,
    alignItems: 'center',
    borderRadius: 8,
  },
  activeTab: {
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.1,
    shadowRadius: 2,
    elevation: 2,
  },
  tabText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 14,
  },
  activeTabText: {
    fontFamily: 'Inter_600SemiBold',
  },
  listContainer: {
    flex: 1,
    paddingHorizontal: 20,
  },
  loader: {
    marginTop: 50,
  },
  listContent: {
    paddingBottom: 40,
    paddingTop: 8,
    flexGrow: 1,
  },
  emptyWrapper: {
    flex: 1,
    marginTop: 60,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 12,
  },
  errorBannerText: {
    flex: 1,
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
  errorBannerAction: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },
  card: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
  },
  cardTop: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  cardTopText: {
    flex: 1,
    marginRight: 8,
  },
  orderNumber: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  orderDate: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    marginTop: 2,
  },
  statusBadge: {
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 6,
  },
  statusText: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 11,
  },
  cardDivider: {
    height: 1,
    marginVertical: 12,
  },
  cardBody: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  thumbnail: {
    width: 64,
    height: 80,
    borderRadius: 8,
    overflow: 'hidden',
  },
  thumbnailImage: {
    width: '100%',
    height: '100%',
  },
  cardContent: {
    flex: 1,
    marginHorizontal: 14,
  },
  itemName: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
  },
  itemMeta: {
    fontFamily: 'Inter_400Regular',
    fontSize: 12,
    marginTop: 4,
  },
  totalText: {
    fontFamily: 'Inter_700Bold',
    fontSize: 15,
    marginTop: 8,
  },
});
