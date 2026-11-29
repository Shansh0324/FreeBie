import React, { useCallback, useMemo, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  Alert,
  StyleSheet,
  Modal,
  Pressable,
  RefreshControl,
  ActivityIndicator,
  ScrollView,
  TouchableOpacity,
} from 'react-native';
import { ShoppingCart } from 'lucide-react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import useTheme from '../../src/hooks/useTheme';
import { useCartStore, cartLineKey } from '../../src/store/useCartStore';
import EmptyState from '../../src/components/ui/EmptyState';
import CartItemCard, { getCartLineIssue } from '../../src/modules/cart/components/CartItemCard';
import CheckoutSummary from '../../src/modules/cart/components/CheckoutSummary';
import { Header } from '../../src/components/shared/Header';
import { ICartItem } from '../../src/types/product.types';

export default function CartScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const items = useCartStore((state) => state.items);
  const itemCount = useCartStore((state) => state.itemCount);
  const subtotal = useCartStore((state) => state.subtotal);
  const isLoading = useCartStore((state) => state.isLoading);
  const pending = useCartStore((state) => state.pending);
  const fetchCart = useCartStore((state) => state.fetchCart);
  const setQuantity = useCartStore((state) => state.setQuantity);
  const removeFromCart = useCartStore((state) => state.removeFromCart);

  const [itemToDelete, setItemToDelete] = useState<ICartItem | null>(null);
  const [refreshing, setRefreshing] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  const loadCart = useCallback(async () => {
    await fetchCart();
    setLoadError(useCartStore.getState().error);
  }, [fetchCart]);

  // Stock and prices can change while the user is elsewhere, so refresh whenever the tab is shown
  useFocusEffect(
    useCallback(() => {
      loadCart();
    }, [loadCart])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await loadCart();
    setRefreshing(false);
  }, [loadCart]);

  const changeQuantity = useCallback(
    async (item: ICartItem, quantity: number) => {
      try {
        await setQuantity(item, quantity);
      } catch (error) {
        Alert.alert('Could not update quantity', error instanceof Error ? error.message : 'Please try again.');
      }
    },
    [setQuantity]
  );

  const handleIncrement = useCallback(
    (item: ICartItem) => {
      if (item.quantity >= item.maxQuantity) return;
      changeQuantity(item, item.quantity + 1);
    },
    [changeQuantity]
  );

  const handleDecrement = useCallback(
    (item: ICartItem) => {
      if (item.quantity <= 1) {
        setItemToDelete(item);
        return;
      }
      // If the cart holds more than is in stock, step straight down to what can be bought
      const next = item.quantity > item.maxQuantity ? item.maxQuantity : item.quantity - 1;
      changeQuantity(item, next);
    },
    [changeQuantity]
  );

  const handleConfirmDelete = async () => {
    const item = itemToDelete;
    setItemToDelete(null);
    if (!item) return;
    try {
      await removeFromCart(item);
    } catch (error) {
      Alert.alert('Could not remove item', error instanceof Error ? error.message : 'Please try again.');
    }
  };

  const openProduct = useCallback(
    (item: ICartItem) => router.push(`/product/${item.slug || item.productId}`),
    [router]
  );

  const issueCount = useMemo(() => items.filter((item) => getCartLineIssue(item)).length, [items]);
  const hasPending = Object.keys(pending).length > 0;

  const checkoutNotice = issueCount
    ? issueCount === 1
      ? '1 item needs your attention before checkout.'
      : `${issueCount} items need your attention before checkout.`
    : null;

  const renderHeader = () => (
    <>
      <Header title="My Cart" showBell={true} />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />
    </>
  );

  // First load: nothing to show yet
  if (isLoading && items.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {renderHeader()}
        <View style={styles.centered}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      </View>
    );
  }

  if (items.length === 0) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        {renderHeader()}
        <ScrollView
          contentContainerStyle={styles.emptyContent}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
          }
        >
          {loadError ? (
            <EmptyState
              title="Couldn't load your cart"
              description={loadError}
              icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
              actionTitle="Try Again"
              onActionPress={loadCart}
            />
          ) : (
            <EmptyState
              title="Your Cart Is Empty!"
              description={"When you add products, they'll\nappear here."}
              icon={<ShoppingCart size={64} color={colors.textTertiary} />}
              actionTitle="Browse products"
              onActionPress={() => router.navigate('/')}
            />
          )}
        </ScrollView>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      {renderHeader()}

      {!!loadError && (
        <View style={[styles.errorBanner, { backgroundColor: colors.errorLight, borderColor: colors.error }]}>
          <Feather name="alert-circle" size={16} color={colors.error} />
          <Text style={[styles.errorBannerText, { color: colors.error }]} numberOfLines={2}>
            {loadError}
          </Text>
          <TouchableOpacity onPress={loadCart} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
            <Text style={[styles.errorBannerAction, { color: colors.text }]}>Retry</Text>
          </TouchableOpacity>
        </View>
      )}

      <FlatList
        data={items}
        keyExtractor={(item) => cartLineKey(item)}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
        }
        renderItem={({ item }) => (
          <CartItemCard
            item={item}
            pending={!!pending[cartLineKey(item)]}
            onPress={openProduct}
            onIncrement={handleIncrement}
            onDecrement={handleDecrement}
            onRemove={setItemToDelete}
          />
        )}
      />

      <CheckoutSummary
        subtotal={subtotal}
        itemCount={itemCount}
        disabled={issueCount > 0 || hasPending}
        notice={checkoutNotice}
        onCheckout={() => router.push('/checkout')}
      />

      {/* Remove confirmation */}
      <Modal visible={!!itemToDelete} transparent animationType="fade" onRequestClose={() => setItemToDelete(null)}>
        <View style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.surfaceElevated }]}>
            <View style={[styles.warningIconContainer, { backgroundColor: colors.errorLight }]}>
              <Feather name="trash-2" size={32} color={colors.error} />
            </View>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Remove Item?</Text>
            <Text style={[styles.modalMessage, { color: colors.textSecondary }]}>
              {itemToDelete
                ? `Remove ${itemToDelete.name} (Size ${itemToDelete.size}) from your cart?`
                : 'Remove this item from your cart?'}
            </Text>
            <View style={styles.modalButtonRow}>
              <Pressable
                style={[styles.modalCancelButton, { backgroundColor: colors.border }]}
                onPress={() => setItemToDelete(null)}
              >
                <Text style={[styles.modalCancelButtonText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable style={[styles.modalConfirmButton, { backgroundColor: colors.error }]} onPress={handleConfirmDelete}>
                <Text style={styles.modalConfirmButtonText}>Remove</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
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
  centered: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  emptyContent: {
    flexGrow: 1,
  },
  listContent: {
    padding: 16,
    paddingBottom: 300, // keep the last items clear of the summary panel
  },
  errorBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginHorizontal: 16,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    borderRadius: 10,
    borderWidth: 1,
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
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
  },
  modalContent: {
    width: '100%',
    borderRadius: 15,
    padding: 32,
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.1,
    shadowRadius: 20,
    elevation: 10,
  },
  warningIconContainer: {
    width: 64,
    height: 64,
    borderRadius: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalTitle: {
    fontSize: 22,
    fontFamily: 'Inter_700Bold',
    marginTop: 16,
    marginBottom: 8,
  },
  modalMessage: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 22,
  },
  modalButtonRow: {
    flexDirection: 'row',
    gap: 12,
    width: '100%',
  },
  modalCancelButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalConfirmButton: {
    flex: 1,
    paddingVertical: 14,
    borderRadius: 12,
    alignItems: 'center',
  },
  modalCancelButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
  modalConfirmButtonText: {
    color: '#FFFFFF',
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
  },
});
