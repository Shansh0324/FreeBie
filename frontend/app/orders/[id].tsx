import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  RefreshControl,
  Modal,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { PackageX } from 'lucide-react-native';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';

import Header from '../../src/components/shared/Header';
import EmptyState from '../../src/components/ui/EmptyState';
import useTheme from '../../src/hooks/useTheme';
import orderService from '../../src/api/services/order.service';
import { IOrder, OrderStatus } from '../../src/types/commerce.types';
import { formatCurrency, formatDate, formatDateTime } from '../../src/utils/formatters';
import { classifyError, getErrorMessage } from '../../src/utils/errorHandler';

const STATUS_LABEL: Record<OrderStatus, string> = {
  placed: 'Placed',
  packed: 'Packed',
  shipped: 'Shipped',
  out_for_delivery: 'Out for delivery',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
};

const FLOW: OrderStatus[] = ['placed', 'packed', 'shipped', 'out_for_delivery', 'delivered'];
const MAX_REASON_LENGTH = 200;

interface TimelineStep {
  status: OrderStatus;
  done: boolean;
  current: boolean;
  at?: string;
  note?: string;
}

const buildTimeline = (order: IOrder): TimelineStep[] => {
  const lastEvent = (status: OrderStatus) => [...order.statusHistory].reverse().find((e) => e.status === status);
  const atFor = (status: OrderStatus) => lastEvent(status)?.at ?? (status === 'placed' ? order.createdAt : undefined);

  if (order.status === 'cancelled') {
    // Show only the steps the order actually went through, then the cancellation
    const reached = FLOW.filter((status) => status === 'placed' || lastEvent(status));
    const cancelled = lastEvent('cancelled');
    return [
      ...reached.map((status) => ({ status, done: true, current: false, at: atFor(status), note: lastEvent(status)?.note })),
      {
        status: 'cancelled' as const,
        done: true,
        current: true,
        at: cancelled?.at,
        note: order.cancelReason || cancelled?.note,
      },
    ];
  }

  const currentIndex = FLOW.indexOf(order.status);
  return FLOW.map((status, index) => ({
    status,
    done: index <= currentIndex,
    current: index === currentIndex,
    at: index <= currentIndex ? atFor(status) : undefined,
    note: index <= currentIndex ? lastEvent(status)?.note : undefined,
  }));
};

export default function OrderDetailsScreen() {
  const { id, placed } = useLocalSearchParams<{ id: string; placed?: string }>();
  const { colors } = useTheme();
  const router = useRouter();

  const [order, setOrder] = useState<IOrder | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [showPlacedBanner, setShowPlacedBanner] = useState(placed === '1');

  const [cancelVisible, setCancelVisible] = useState(false);
  const [cancelReason, setCancelReason] = useState('');
  const [cancelError, setCancelError] = useState<string | null>(null);
  const [isCancelling, setIsCancelling] = useState(false);
  const cancellingRef = useRef(false);

  const loadOrder = useCallback(async () => {
    if (!id) {
      setNotFound(true);
      return;
    }
    try {
      const result = await orderService.getOrder(id);
      setOrder(result);
      setError(null);
      setNotFound(false);
    } catch (err) {
      const { statusCode } = classifyError(err);
      if (statusCode === 404 || statusCode === 400) {
        setNotFound(true);
      } else {
        setError(getErrorMessage(err));
      }
    }
  }, [id]);

  useFocusEffect(
    useCallback(() => {
      loadOrder();
    }, [loadOrder])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadOrder();
    setRefreshing(false);
  }, [loadOrder]);

  const openCancel = () => {
    setCancelReason('');
    setCancelError(null);
    setCancelVisible(true);
  };

  const confirmCancel = async () => {
    if (!order || cancellingRef.current) return;
    cancellingRef.current = true;
    setIsCancelling(true);
    setCancelError(null);
    try {
      const updated = await orderService.cancelOrder(order.id, cancelReason.trim() || undefined);
      setOrder(updated);
      setCancelVisible(false);
      loadOrder();
    } catch (err) {
      setCancelError(getErrorMessage(err));
    } finally {
      cancellingRef.current = false;
      setIsCancelling(false);
    }
  };

  const openProduct = (slugOrId: string, review = false) =>
    router.push(review ? `/product/${slugOrId}?review=1` : `/product/${slugOrId}`);

  const screen = (content: React.ReactNode) => (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Header title="Order Details" />
      {content}
    </View>
  );

  if (notFound) {
    return screen(
      <EmptyState
        title="Order not found"
        description="This order doesn't exist or isn't linked to your account."
        icon={<PackageX size={72} color={colors.textTertiary} />}
        actionTitle="View my orders"
        onActionPress={() => router.replace('/orders')}
      />
    );
  }

  if (!order && error) {
    return screen(
      <EmptyState
        title="Couldn't load this order"
        description={error}
        icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
        actionTitle="Try Again"
        onActionPress={loadOrder}
      />
    );
  }

  if (!order) {
    return screen(
      <View style={styles.centered}>
        <ActivityIndicator size="large" color={colors.text} />
      </View>
    );
  }

  const timeline = buildTimeline(order);
  const isDelivered = order.status === 'delivered';
  const address = order.shippingAddress;

  return screen(
    <>
      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
        }
      >
        {showPlacedBanner && (
          <View style={[styles.placedBanner, { backgroundColor: colors.successLight, borderColor: colors.success }]}>
            <Feather name="check-circle" size={20} color={colors.success} />
            <View style={styles.placedBannerText}>
              <Text style={[styles.placedTitle, { color: colors.text }]}>Order placed</Text>
              <Text style={[styles.placedSubtitle, { color: colors.textSecondary }]}>
                We'll update the status below as your order moves.
              </Text>
            </View>
            <TouchableOpacity onPress={() => setShowPlacedBanner(false)} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Feather name="x" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        )}

        {!!error && (
          <TouchableOpacity
            onPress={loadOrder}
            style={[styles.errorBanner, { backgroundColor: colors.errorLight, borderColor: colors.error }]}
          >
            <Text style={[styles.errorBannerText, { color: colors.error }]} numberOfLines={2}>
              {error}
            </Text>
            <Text style={[styles.errorBannerAction, { color: colors.text }]}>Retry</Text>
          </TouchableOpacity>
        )}

        {/* Summary */}
        <View style={styles.summaryHeader}>
          <View style={styles.flex}>
            <Text style={[styles.orderNumber, { color: colors.text }]}>Order #{order.orderNumber}</Text>
            <Text style={[styles.orderDate, { color: colors.textSecondary }]}>Placed on {formatDate(order.createdAt)}</Text>
          </View>
          <View
            style={[
              styles.statusBadge,
              {
                backgroundColor:
                  order.status === 'cancelled' ? colors.errorLight : isDelivered ? colors.successLight : colors.surface,
              },
            ]}
          >
            <Text
              style={[
                styles.statusText,
                { color: order.status === 'cancelled' ? colors.error : isDelivered ? colors.success : colors.text },
              ]}
            >
              {STATUS_LABEL[order.status] ?? order.status}
            </Text>
          </View>
        </View>

        {/* Tracking */}
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Order status</Text>
        <View style={styles.timeline}>
          {timeline.map((step, index) => {
            const isLast = index === timeline.length - 1;
            const isCancelStep = step.status === 'cancelled';
            const dotColor = isCancelStep ? colors.error : step.done ? colors.text : colors.border;
            const nextDone = !isLast && timeline[index + 1].done;
            return (
              <View key={step.status} style={styles.timelineRow}>
                <View style={styles.nodeColumn}>
                  <View style={[styles.nodeOuter, { borderColor: dotColor, backgroundColor: colors.background }]}>
                    {step.done && <View style={[styles.nodeInner, { backgroundColor: dotColor }]} />}
                  </View>
                  {!isLast && (
                    <View style={[styles.nodeLine, { backgroundColor: nextDone ? colors.text : colors.border }]} />
                  )}
                </View>
                <View style={[styles.nodeContent, isLast && styles.nodeContentLast]}>
                  <Text
                    style={[
                      styles.nodeTitle,
                      { color: isCancelStep ? colors.error : step.done ? colors.text : colors.textSecondary },
                      step.current && styles.nodeTitleCurrent,
                    ]}
                  >
                    {STATUS_LABEL[step.status]}
                  </Text>
                  {!!step.at && (
                    <Text style={[styles.nodeSubtitle, { color: colors.textSecondary }]}>{formatDateTime(step.at)}</Text>
                  )}
                  {!!step.note && (
                    <Text style={[styles.nodeNote, { color: colors.textSecondary }]}>
                      {isCancelStep ? `Reason: ${step.note}` : step.note}
                    </Text>
                  )}
                </View>
              </View>
            );
          })}
        </View>

        {/* Items */}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Text style={[styles.sectionTitle, { color: colors.text }]}>
          Items ({order.itemCount})
        </Text>
        {order.items.map((item) => {
          const target = item.slug || item.productId;
          return (
            <View key={`${item.productId}-${item.size}`} style={styles.itemBlock}>
              <TouchableOpacity activeOpacity={0.8} onPress={() => openProduct(target)} style={styles.itemRow}>
                <View style={[styles.itemImage, { backgroundColor: colors.surface }]}>
                  {!!item.thumbnail && (
                    <Image source={{ uri: item.thumbnail }} style={styles.itemImageFill} contentFit="cover" />
                  )}
                </View>
                <View style={styles.itemBody}>
                  <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={2}>
                    {item.name}
                  </Text>
                  <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                    Size {item.size} · Qty {item.quantity} × {formatCurrency(item.unitPrice)}
                  </Text>
                </View>
                <Text style={[styles.itemTotal, { color: colors.text }]}>{formatCurrency(item.lineTotal)}</Text>
              </TouchableOpacity>
              {isDelivered && (
                <TouchableOpacity
                  onPress={() => openProduct(target, true)}
                  style={[styles.reviewButton, { borderColor: colors.text }]}
                >
                  <Feather name="star" size={14} color={colors.text} />
                  <Text style={[styles.reviewButtonText, { color: colors.text }]}>Write a review</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}

        {/* Address */}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Delivery address</Text>
        <Text style={[styles.addressName, { color: colors.text }]}>{address.fullName}</Text>
        <Text style={[styles.addressText, { color: colors.textSecondary }]}>
          {[address.line1, address.line2, address.landmark].filter(Boolean).join(', ')}
        </Text>
        <Text style={[styles.addressText, { color: colors.textSecondary }]}>
          {address.city}, {address.state} {address.postalCode}
          {address.country ? `, ${address.country}` : ''}
        </Text>
        <Text style={[styles.addressText, { color: colors.textSecondary }]}>Phone: {address.phone}</Text>

        {/* Price */}
        <View style={[styles.divider, { backgroundColor: colors.border }]} />
        <Text style={[styles.sectionTitle, { color: colors.text }]}>Price details</Text>
        <View style={styles.priceRow}>
          <Text style={[styles.priceLabel, { color: colors.textSecondary }]}>
            Sub-total ({order.itemCount} {order.itemCount === 1 ? 'item' : 'items'})
          </Text>
          <Text style={[styles.priceValue, { color: colors.text }]}>{formatCurrency(order.subtotal)}</Text>
        </View>
        <View style={styles.priceRow}>
          <Text style={[styles.priceLabel, { color: colors.textSecondary }]}>Delivery</Text>
          {order.shippingFee > 0 ? (
            <Text style={[styles.priceValue, { color: colors.text }]}>{formatCurrency(order.shippingFee)}</Text>
          ) : (
            <Text style={[styles.priceValue, { color: colors.success }]}>Free</Text>
          )}
        </View>
        <View style={[styles.priceDivider, { backgroundColor: colors.border }]} />
        <View style={styles.priceRow}>
          <Text style={[styles.priceLabel, { color: colors.text }]}>Total</Text>
          <Text style={[styles.totalValue, { color: colors.text }]}>{formatCurrency(order.total)}</Text>
        </View>

        {order.canCancel && (
          <TouchableOpacity onPress={openCancel} style={[styles.cancelButton, { borderColor: colors.error }]}>
            <Text style={[styles.cancelButtonText, { color: colors.error }]}>Cancel order</Text>
          </TouchableOpacity>
        )}
      </ScrollView>

      {/* Cancel confirmation */}
      <Modal
        visible={cancelVisible}
        transparent
        animationType="fade"
        onRequestClose={() => !isCancelling && setCancelVisible(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surfaceElevated }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Cancel this order?</Text>
            <Text style={[styles.modalMessage, { color: colors.textSecondary }]}>
              Order #{order.orderNumber} will be cancelled. This can't be undone.
            </Text>
            <TextInput
              value={cancelReason}
              onChangeText={setCancelReason}
              placeholder="Reason (optional)"
              placeholderTextColor={colors.inputPlaceholder}
              maxLength={MAX_REASON_LENGTH}
              multiline
              editable={!isCancelling}
              style={[
                styles.reasonInput,
                { color: colors.inputText, borderColor: colors.border, backgroundColor: colors.inputBackground },
              ]}
            />
            <Text style={[styles.counter, { color: colors.textTertiary }]}>
              {cancelReason.length}/{MAX_REASON_LENGTH}
            </Text>
            {!!cancelError && <Text style={[styles.modalError, { color: colors.error }]}>{cancelError}</Text>}
            <View style={styles.modalButtonRow}>
              <TouchableOpacity
                disabled={isCancelling}
                style={[styles.modalButton, { backgroundColor: colors.border }]}
                onPress={() => setCancelVisible(false)}
              >
                <Text style={[styles.modalButtonText, { color: colors.text }]}>Keep order</Text>
              </TouchableOpacity>
              <TouchableOpacity
                disabled={isCancelling}
                style={[styles.modalButton, { backgroundColor: colors.error }]}
                onPress={confirmCancel}
              >
                {isCancelling ? (
                  <ActivityIndicator color="#FFFFFF" />
                ) : (
                  <Text style={[styles.modalButtonText, { color: '#FFFFFF' }]}>Cancel order</Text>
                )}
              </TouchableOpacity>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  flex: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 48,
  },
  placedBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 14,
    borderRadius: 12,
    borderWidth: 1,
    marginBottom: 16,
  },
  placedBannerText: {
    flex: 1,
  },
  placedTitle: {
    fontSize: 15,
    fontFamily: 'Inter_700Bold',
  },
  placedSubtitle: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 12,
    borderRadius: 10,
    borderWidth: 1,
    marginBottom: 16,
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
  summaryHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 24,
  },
  orderNumber: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  orderDate: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    marginTop: 4,
  },
  statusBadge: {
    paddingHorizontal: 10,
    paddingVertical: 5,
    borderRadius: 6,
    marginLeft: 8,
  },
  statusText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: 'Inter_700Bold',
    marginBottom: 16,
  },
  timeline: {
    marginBottom: 4,
  },
  timelineRow: {
    flexDirection: 'row',
  },
  nodeColumn: {
    width: 24,
    alignItems: 'center',
    marginRight: 14,
  },
  nodeOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  nodeInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  nodeLine: {
    width: 1.5,
    flex: 1,
    marginVertical: 4,
  },
  nodeContent: {
    flex: 1,
    paddingBottom: 24,
  },
  nodeContentLast: {
    paddingBottom: 0,
  },
  nodeTitle: {
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
  },
  nodeTitleCurrent: {
    fontFamily: 'Inter_700Bold',
  },
  nodeSubtitle: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
  },
  nodeNote: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    marginTop: 4,
    lineHeight: 18,
  },
  divider: {
    height: 1,
    marginVertical: 24,
  },
  itemBlock: {
    marginBottom: 16,
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  itemImage: {
    width: 64,
    height: 80,
    borderRadius: 8,
    overflow: 'hidden',
  },
  itemImageFill: {
    width: '100%',
    height: '100%',
  },
  itemBody: {
    flex: 1,
    marginHorizontal: 12,
  },
  itemName: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    marginBottom: 4,
  },
  itemMeta: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
  },
  itemTotal: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  reviewButton: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    marginTop: 10,
    marginLeft: 76,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
  },
  reviewButtonText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  addressName: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    marginBottom: 4,
  },
  addressText: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    lineHeight: 20,
  },
  priceRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  priceLabel: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  priceValue: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  priceDivider: {
    height: 1,
    marginVertical: 8,
  },
  totalValue: {
    fontSize: 16,
    fontFamily: 'Inter_700Bold',
  },
  cancelButton: {
    marginTop: 28,
    height: 50,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelButtonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalContent: {
    borderRadius: 15,
    padding: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
    marginBottom: 8,
  },
  modalMessage: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    lineHeight: 20,
    marginBottom: 16,
  },
  reasonInput: {
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    minHeight: 80,
    textAlignVertical: 'top',
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
  },
  counter: {
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    textAlign: 'right',
    marginTop: 4,
  },
  modalError: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    marginTop: 8,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalButton: {
    flex: 1,
    height: 48,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  modalButtonText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
});
