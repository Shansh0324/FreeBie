import React, { useCallback, useMemo, useRef, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Image } from 'expo-image';
import { Feather } from '@expo/vector-icons';
import { ShoppingCart } from 'lucide-react-native';
import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../src/components/shared/Header';
import EmptyState from '../src/components/ui/EmptyState';
import useTheme from '../src/hooks/useTheme';
import { useCartStore, cartLineKey } from '../src/store/useCartStore';
import { getCartLineIssue } from '../src/modules/cart/components/CartItemCard';
import addressService from '../src/api/services/address.service';
import orderService from '../src/api/services/order.service';
import { IAddress } from '../src/types/commerce.types';
import { formatCurrency } from '../src/utils/formatters';
import { getErrorMessage } from '../src/utils/errorHandler';

const formatAddress = (address: IAddress) =>
  [address.line1, address.line2, address.landmark, `${address.city}, ${address.state} ${address.postalCode}`]
    .filter(Boolean)
    .join(', ');

export default function CheckoutScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const items = useCartStore((state) => state.items);
  const itemCount = useCartStore((state) => state.itemCount);
  const subtotal = useCartStore((state) => state.subtotal);
  const cartLoading = useCartStore((state) => state.isLoading);
  const cartError = useCartStore((state) => state.error);
  const fetchCart = useCartStore((state) => state.fetchCart);

  const [addresses, setAddresses] = useState<IAddress[] | null>(null);
  const [addressError, setAddressError] = useState<string | null>(null);
  const [selectedAddressId, setSelectedAddressId] = useState<string | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [isPlacing, setIsPlacing] = useState(false);
  const [orderError, setOrderError] = useState<string | null>(null);
  // Set once the order exists, so the emptied cart doesn't flash the empty state while navigating away
  const [orderPlaced, setOrderPlaced] = useState(false);
  // Guards against a second tap landing before the disabled state renders
  const placingRef = useRef(false);
  const knownAddressIds = useRef<Set<string> | null>(null);

  const loadAddresses = useCallback(async () => {
    try {
      const list = await addressService.list();
      setAddressError(null);
      setAddresses(list);

      // A freshly added address (back from the form) becomes the selection
      const previous = knownAddressIds.current;
      const added = previous ? list.filter((a) => !previous.has(a._id)) : [];
      knownAddressIds.current = new Set(list.map((a) => a._id));

      setSelectedAddressId((current) => {
        if (added.length === 1) return added[0]._id;
        if (current && list.some((a) => a._id === current)) return current;
        return (list.find((a) => a.isDefault) ?? list[0])?._id ?? null;
      });
    } catch (error) {
      setAddressError(getErrorMessage(error));
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      loadAddresses();
      fetchCart();
    }, [loadAddresses, fetchCart])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await Promise.all([loadAddresses(), fetchCart()]);
    setRefreshing(false);
  }, [loadAddresses, fetchCart]);

  const goToCart = useCallback(() => {
    if (router.canGoBack()) router.back();
    else router.replace('/cart');
  }, [router]);

  const issueCount = useMemo(() => items.filter((item) => getCartLineIssue(item)).length, [items]);
  const selectedAddress = addresses?.find((a) => a._id === selectedAddressId) ?? null;
  const canPlaceOrder = !!selectedAddress && items.length > 0 && issueCount === 0 && !isPlacing;

  const placeOrder = async () => {
    if (!selectedAddress || placingRef.current) return;
    placingRef.current = true;
    setIsPlacing(true);
    setOrderError(null);
    try {
      const order = await orderService.checkout(selectedAddress._id);
      setOrderPlaced(true);
      useCartStore.getState().markCheckedOut();
      router.replace(`/orders/${order.id}?placed=1`);
    } catch (error) {
      const message = getErrorMessage(error);
      setOrderError(message);
      // Stock or prices may have changed; show the cart as the server sees it now
      fetchCart();
      Alert.alert("Couldn't place your order", message, [
        { text: 'Back to cart', onPress: goToCart },
        { text: 'OK', style: 'cancel' },
      ]);
    } finally {
      placingRef.current = false;
      setIsPlacing(false);
    }
  };

  const renderAddressSection = () => {
    if (addresses === null && !addressError) {
      return (
        <View style={styles.sectionLoader}>
          <ActivityIndicator color={colors.text} />
        </View>
      );
    }

    if (addresses === null && addressError) {
      return (
        <View style={[styles.messageCard, { borderColor: colors.border }]}>
          <Text style={[styles.messageText, { color: colors.textSecondary }]}>{addressError}</Text>
          <TouchableOpacity onPress={loadAddresses} style={[styles.outlineButton, { borderColor: colors.text }]}>
            <Text style={[styles.outlineButtonText, { color: colors.text }]}>Try Again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    if (!addresses || addresses.length === 0) {
      return (
        <View style={[styles.messageCard, { borderColor: colors.border }]}>
          <Feather name="map-pin" size={24} color={colors.textSecondary} />
          <Text style={[styles.messageTitle, { color: colors.text }]}>No delivery address yet</Text>
          <Text style={[styles.messageText, { color: colors.textSecondary }]}>
            Add an address to place your order.
          </Text>
          <TouchableOpacity
            onPress={() => router.push('/addresses/form')}
            style={[styles.solidButton, { backgroundColor: colors.text }]}
          >
            <Text style={[styles.solidButtonText, { color: colors.background }]}>Add address</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <View style={styles.addressList}>
        {addresses.map((address) => {
          const selected = address._id === selectedAddressId;
          return (
            <TouchableOpacity
              key={address._id}
              activeOpacity={0.8}
              onPress={() => setSelectedAddressId(address._id)}
              style={[
                styles.addressCard,
                { borderColor: selected ? colors.text : colors.border, backgroundColor: colors.background },
              ]}
              accessibilityRole="radio"
              accessibilityState={{ checked: selected }}
            >
              <View style={[styles.radioOuter, { borderColor: selected ? colors.text : colors.textTertiary }]}>
                {selected && <View style={[styles.radioInner, { backgroundColor: colors.text }]} />}
              </View>
              <View style={styles.addressBody}>
                <View style={styles.addressTitleRow}>
                  <Text style={[styles.addressLabel, { color: colors.text }]}>{address.label}</Text>
                  {address.isDefault && (
                    <View style={[styles.defaultBadge, { backgroundColor: colors.surface }]}>
                      <Text style={[styles.defaultBadgeText, { color: colors.textSecondary }]}>Default</Text>
                    </View>
                  )}
                </View>
                <Text style={[styles.addressName, { color: colors.text }]}>
                  {address.fullName} · {address.phone}
                </Text>
                <Text style={[styles.addressText, { color: colors.textSecondary }]}>{formatAddress(address)}</Text>
              </View>
            </TouchableOpacity>
          );
        })}
        {!!addressError && (
          <Text style={[styles.inlineError, { color: colors.error }]}>{addressError}</Text>
        )}
      </View>
    );
  };

  // Cart still loading for the first time, or the order was just placed and we're leaving
  if ((cartLoading && items.length === 0) || orderPlaced) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Header title="Checkout" />
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      </View>
    );
  }

  if (items.length === 0 && cartError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Header title="Checkout" />
        <EmptyState
          title="Couldn't load your cart"
          description={cartError}
          icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
          actionTitle="Try Again"
          onActionPress={fetchCart}
        />
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Stack.Screen options={{ headerShown: false }} />
        <Header title="Checkout" />
        <EmptyState
          title="Your cart is empty"
          description="Add items to your cart to check out."
          icon={<ShoppingCart size={64} color={colors.textTertiary} />}
          actionTitle="Back to cart"
          onActionPress={goToCart}
        />
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Header title="Checkout" />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />

      <ScrollView
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
        }
      >
        {/* Delivery address */}
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Delivery address</Text>
          {!!addresses && addresses.length > 0 && (
            <TouchableOpacity onPress={() => router.push('/addresses/form')} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.linkText, { color: colors.text }]}>+ Add new address</Text>
            </TouchableOpacity>
          )}
        </View>
        {renderAddressSection()}

        {/* Items */}
        <View style={[styles.sectionDivider, { backgroundColor: colors.border }]} />
        <View style={styles.sectionHeader}>
          <Text style={[styles.sectionTitle, { color: colors.text }]}>
            Items ({itemCount})
          </Text>
          <TouchableOpacity onPress={goToCart} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={[styles.linkText, { color: colors.text }]}>Edit cart</Text>
          </TouchableOpacity>
        </View>

        {items.map((item) => {
          const issue = getCartLineIssue(item);
          return (
            <View key={cartLineKey(item)} style={styles.itemRow}>
              <View style={[styles.itemImage, { backgroundColor: colors.surface }]}>
                {!!item.thumbnail && (
                  <Image source={{ uri: item.thumbnail }} style={styles.itemImageFill} contentFit="cover" />
                )}
              </View>
              <View style={styles.itemBody}>
                <Text style={[styles.itemName, { color: colors.text }]} numberOfLines={1}>
                  {item.name}
                </Text>
                <Text style={[styles.itemMeta, { color: colors.textSecondary }]}>
                  Size {item.size} · Qty {item.quantity} × {formatCurrency(item.price)}
                </Text>
                {!!issue && <Text style={[styles.itemIssue, { color: colors.error }]}>{issue}</Text>}
              </View>
              <Text style={[styles.itemTotal, { color: colors.text }]}>
                {formatCurrency(item.price * item.quantity)}
              </Text>
            </View>
          );
        })}

        {/* Price breakdown */}
        <View style={[styles.sectionDivider, { backgroundColor: colors.border }]} />
        <Text style={[styles.sectionTitle, styles.sectionTitleSpaced, { color: colors.text }]}>Order summary</Text>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Sub-total</Text>
          <Text style={[styles.summaryValue, { color: colors.text }]}>{formatCurrency(subtotal)}</Text>
        </View>
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.textSecondary }]}>Delivery</Text>
          <Text style={[styles.summaryValue, { color: colors.success }]}>Free</Text>
        </View>
        <View style={[styles.summaryDivider, { backgroundColor: colors.border }]} />
        <View style={styles.summaryRow}>
          <Text style={[styles.summaryLabel, { color: colors.text }]}>Total</Text>
          <Text style={[styles.totalValue, { color: colors.text }]}>{formatCurrency(subtotal)}</Text>
        </View>

        {issueCount > 0 && (
          <View style={[styles.noticeCard, { backgroundColor: colors.errorLight, borderColor: colors.error }]}>
            <Text style={[styles.noticeText, { color: colors.error }]}>
              Some items in your cart are unavailable in the quantity you chose. Update your cart to continue.
            </Text>
            <TouchableOpacity onPress={goToCart}>
              <Text style={[styles.noticeAction, { color: colors.text }]}>Go to cart</Text>
            </TouchableOpacity>
          </View>
        )}

        {!!orderError && issueCount === 0 && (
          <View style={[styles.noticeCard, { backgroundColor: colors.errorLight, borderColor: colors.error }]}>
            <Text style={[styles.noticeText, { color: colors.error }]}>{orderError}</Text>
            <TouchableOpacity onPress={goToCart}>
              <Text style={[styles.noticeAction, { color: colors.text }]}>Back to cart</Text>
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>

      {/* Bottom bar */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 8 },
        ]}
      >
        <View style={styles.bottomTotal}>
          <Text style={[styles.bottomTotalLabel, { color: colors.textSecondary }]}>Total</Text>
          <Text style={[styles.bottomTotalValue, { color: colors.text }]}>{formatCurrency(subtotal)}</Text>
        </View>
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={placeOrder}
          disabled={!canPlaceOrder}
          style={[styles.placeButton, { backgroundColor: canPlaceOrder ? colors.text : colors.border }]}
          accessibilityRole="button"
          accessibilityState={{ disabled: !canPlaceOrder, busy: isPlacing }}
        >
          {isPlacing ? (
            <ActivityIndicator color={colors.background} />
          ) : (
            <Text style={[styles.placeButtonText, { color: canPlaceOrder ? colors.background : colors.textSecondary }]}>
              Place order
            </Text>
          )}
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerSeparator: {
    height: 1,
    width: '90%',
    alignSelf: 'center',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingTop: 16,
    paddingBottom: 140,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 12,
  },
  sectionTitle: {
    fontSize: 17,
    fontFamily: 'Inter_700Bold',
  },
  sectionTitleSpaced: {
    marginBottom: 12,
  },
  linkText: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },
  sectionDivider: {
    height: 1,
    marginVertical: 20,
  },
  sectionLoader: {
    paddingVertical: 24,
    alignItems: 'center',
  },
  messageCard: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 20,
    alignItems: 'center',
    gap: 8,
  },
  messageTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  messageText: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
  },
  solidButton: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderRadius: 10,
  },
  solidButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  outlineButton: {
    marginTop: 8,
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  outlineButtonText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  addressList: {
    gap: 12,
  },
  addressCard: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 12,
    padding: 14,
  },
  radioOuter: {
    width: 20,
    height: 20,
    borderRadius: 10,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
    marginRight: 12,
  },
  radioInner: {
    width: 10,
    height: 10,
    borderRadius: 5,
  },
  addressBody: {
    flex: 1,
  },
  addressTitleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginBottom: 4,
  },
  addressLabel: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  defaultBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  defaultBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter_500Medium',
  },
  addressName: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    marginBottom: 2,
  },
  addressText: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    lineHeight: 19,
  },
  inlineError: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
  },
  itemRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 14,
  },
  itemImage: {
    width: 56,
    height: 56,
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
  itemIssue: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginTop: 4,
  },
  itemTotal: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  summaryLabel: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  summaryValue: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  summaryDivider: {
    height: 1,
    marginVertical: 8,
  },
  totalValue: {
    fontSize: 16,
    fontFamily: 'Inter_700Bold',
  },
  noticeCard: {
    marginTop: 16,
    borderWidth: 1,
    borderRadius: 10,
    padding: 12,
    gap: 8,
  },
  noticeText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    lineHeight: 19,
  },
  noticeAction: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textDecorationLine: 'underline',
  },
  bottomBar: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 14,
    borderTopWidth: 1,
    gap: 16,
  },
  bottomTotal: {
    flex: 1,
  },
  bottomTotalLabel: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginBottom: 2,
  },
  bottomTotalValue: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  placeButton: {
    height: 52,
    minWidth: 160,
    borderRadius: 12,
    paddingHorizontal: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  placeButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
});
