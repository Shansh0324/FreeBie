import React, { useState, useRef, useEffect, useCallback } from 'react';
import {
  View,
  Text,
  StyleSheet,
  ScrollView,
  Image,
  Pressable,
  FlatList,
  Dimensions,
  Animated,
  ActivityIndicator,
  Alert,
  NativeSyntheticEvent,
  NativeScrollEvent,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import useTheme from '../../../hooks/useTheme';
import { IProductAPI } from '../../../types/product.types';
import { useFavoritesStore } from '../../../store/useFavoritesStore';
import { ProductReviews } from './ProductReviews';
import TryOnButton from '../../try-on/components/TryOnButton';
import { useCartStore } from '../../../store/useCartStore';
import { formatCurrency } from '../../../utils/formatters';

const { width, height } = Dimensions.get('window');

/** Per-item cap the server enforces in the cart */
const MAX_PER_ITEM = 10;
const LOW_STOCK_THRESHOLD = 5;

/** Common colour names mapped to a swatch. Anything else is shown as text only. */
const COLOUR_SWATCHES: Record<string, string> = {
  black: '#000000',
  white: '#FFFFFF',
  grey: '#808080',
  gray: '#808080',
  charcoal: '#36454F',
  silver: '#C0C0C0',
  navy: '#1F2A44',
  blue: '#2563EB',
  'light blue': '#93C5FD',
  'sky blue': '#87CEEB',
  teal: '#0F766E',
  green: '#16A34A',
  olive: '#6B7135',
  'olive green': '#6B7135',
  mint: '#98E2C6',
  red: '#DC2626',
  maroon: '#800000',
  burgundy: '#800020',
  wine: '#722F37',
  pink: '#EC4899',
  peach: '#FFCBA4',
  purple: '#7E22CE',
  lavender: '#C4B5FD',
  yellow: '#FACC15',
  mustard: '#D4A017',
  orange: '#F97316',
  rust: '#B7410E',
  brown: '#7C4A2D',
  tan: '#D2B48C',
  beige: '#E8DCC4',
  cream: '#FFFDD0',
  'off white': '#F8F6F0',
  khaki: '#C3B091',
  camel: '#C19A6B',
  gold: '#D4AF37',
};

const swatchFor = (colour?: string): string | null => {
  if (!colour) return null;
  const value = colour.trim().toLowerCase();
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/.test(value)) return value;
  return COLOUR_SWATCHES[value.replace(/[-_]+/g, ' ')] ?? null;
};

type ToastState = { message: string; tone: 'success' | 'error'; actionLabel?: string; onAction?: () => void };

interface ProductDetailsViewProps {
  product: IProductAPI;
  onRefetch?: () => void;
  /** Opens the review form once the screen loads (e.g. from a delivered order) */
  openReviewOnLoad?: boolean;
}

export const ProductDetailsView: React.FC<ProductDetailsViewProps> = ({ product, onRefetch, openReviewOnLoad }) => {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const sizes = product.sizes?.length ? product.sizes : [];
  const stock = Math.max(0, product.stock ?? 0);
  const soldOut = stock <= 0 || product.status === 'sold_out';
  const maxQuantity = Math.min(MAX_PER_ITEM, stock);

  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [selectedSize, setSelectedSize] = useState<string | null>(sizes.length === 1 ? sizes[0] : null);
  const [sizeError, setSizeError] = useState(false);
  const [quantity, setQuantity] = useState(1);
  const [isAdding, setIsAdding] = useState(false);
  const [wishlistBusy, setWishlistBusy] = useState(false);
  const [toast, setToast] = useState<ToastState | null>(null);
  const addingRef = useRef(false);
  const toastOpacity = useRef(new Animated.Value(0)).current;
  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const addToCart = useCartStore((state) => state.addToCart);
  const isWishlisted = useFavoritesStore((state) => state.isInWishlist(product.productId));
  const toggleWishlist = useFavoritesStore((state) => state.toggleWishlist);

  // Keep the chosen quantity valid when stock changes after a refetch
  useEffect(() => {
    setQuantity((q) => Math.max(1, Math.min(q, maxQuantity || 1)));
  }, [maxQuantity]);

  // Drop a selected size the product no longer offers
  useEffect(() => {
    setSelectedSize((current) => {
      if (current && sizes.includes(current)) return current;
      return sizes.length === 1 ? sizes[0] : null;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sizes.join('|')]);

  useEffect(() => () => {
    if (toastTimer.current) clearTimeout(toastTimer.current);
  }, []);

  const showToast = useCallback(
    (next: ToastState) => {
      if (toastTimer.current) clearTimeout(toastTimer.current);
      setToast(next);
      Animated.timing(toastOpacity, { toValue: 1, duration: 180, useNativeDriver: true }).start();
      toastTimer.current = setTimeout(() => {
        Animated.timing(toastOpacity, { toValue: 0, duration: 180, useNativeDriver: true }).start(() => setToast(null));
      }, 3500);
    },
    [toastOpacity]
  );

  const images = (product.images ?? []).filter(Boolean);
  if (images.length === 0 && product.thumbnail) images.push(product.thumbnail);

  const onScroll = (event: NativeSyntheticEvent<NativeScrollEvent>) => {
    const slideSize = event.nativeEvent.layoutMeasurement.width;
    const roundIndex = Math.round(event.nativeEvent.contentOffset.x / slideSize);
    if (roundIndex !== activeImageIndex && roundIndex >= 0 && roundIndex < images.length) {
      setActiveImageIndex(roundIndex);
    }
  };

  const handleToggleWishlist = async () => {
    if (wishlistBusy) return;
    setWishlistBusy(true);
    try {
      await toggleWishlist({
        productId: product.productId,
        slug: product.slug,
        name: product.title,
        price: product.finalPrice,
        thumbnail: product.thumbnail,
        rating: product.rating,
        totalReviews: product.totalReviews,
        inStock: !soldOut,
      });
    } catch (error) {
      showToast({ tone: 'error', message: error instanceof Error ? error.message : 'Could not update your wishlist.' });
    } finally {
      setWishlistBusy(false);
    }
  };

  const handleAddToCart = async () => {
    if (soldOut || addingRef.current) return;
    if (!selectedSize) {
      setSizeError(true);
      showToast({ tone: 'error', message: 'Choose a size first.' });
      return;
    }
    addingRef.current = true;
    setIsAdding(true);
    try {
      await addToCart(product.productId, selectedSize, quantity);
      showToast({
        tone: 'success',
        message: `Added to cart · Size ${selectedSize}${quantity > 1 ? ` · Qty ${quantity}` : ''}`,
        actionLabel: 'View cart',
        onAction: () => router.push('/cart'),
      });
    } catch (error) {
      Alert.alert("Couldn't add to cart", error instanceof Error ? error.message : 'Please try again.');
      // Stock may have changed since the page loaded
      onRefetch?.();
    } finally {
      addingRef.current = false;
      setIsAdding(false);
    }
  };

  const swatch = swatchFor(product.color);
  const hasReviews = (product.totalReviews ?? 0) > 0;
  const canDecrease = !soldOut && quantity > 1;
  const canIncrease = !soldOut && quantity < maxQuantity;
  const addDisabled = soldOut || isAdding;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 + insets.bottom }}>
        {/* Image carousel */}
        <View style={[styles.carouselContainer, { backgroundColor: colors.surface }]}>
          {images.length > 0 ? (
            <FlatList
              data={images}
              keyExtractor={(item, index) => `${index}-${item}`}
              renderItem={({ item }) => (
                <Image source={{ uri: item }} style={[styles.carouselImage, soldOut && styles.imageDimmed]} resizeMode="cover" />
              )}
              horizontal
              pagingEnabled
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              scrollEventThrottle={16}
            />
          ) : (
            <View style={styles.noImage}>
              <Ionicons name="image-outline" size={48} color={colors.textTertiary} />
            </View>
          )}

          {images.length > 1 && (
            <View style={styles.paginationContainer}>
              {images.map((_, index) => (
                <View
                  key={index}
                  style={[
                    styles.paginationDot,
                    {
                      backgroundColor: index === activeImageIndex ? colors.text : colors.textSecondary,
                      width: index === activeImageIndex ? 16 : 6,
                    },
                  ]}
                />
              ))}
            </View>
          )}

          {soldOut && (
            <View style={[styles.soldOutBadge, { backgroundColor: colors.text }]}>
              <Text style={[styles.soldOutBadgeText, { color: colors.background }]}>Out of stock</Text>
            </View>
          )}

          <Pressable
            style={[styles.wishlistButton, { backgroundColor: colors.surfaceElevated }]}
            onPress={handleToggleWishlist}
            disabled={wishlistBusy}
            accessibilityLabel={isWishlisted ? 'Remove from saved items' : 'Save item'}
          >
            <Ionicons name={isWishlisted ? 'heart' : 'heart-outline'} size={24} color={colors.text} />
          </Pressable>

          <View style={styles.tryOnIconContainer}>
            <TryOnButton
              productId={product.slug || product.productId}
              garmentUrl={product.images?.[0] || product.thumbnail}
              variant="icon_bw"
            />
          </View>
        </View>

        <View style={styles.contentContainer}>
          <Text style={[styles.titleText, { color: colors.text }]}>{product.title}</Text>

          <View style={styles.ratingContainer}>
            {hasReviews ? (
              <>
                <Ionicons name="star" size={16} color="#FFB020" />
                <Text style={[styles.ratingText, { color: colors.text }]}>{(product.rating ?? 0).toFixed(1)}/5</Text>
                <Text style={[styles.reviewsText, { color: colors.textSecondary }]}>
                  ({product.totalReviews} {product.totalReviews === 1 ? 'review' : 'reviews'})
                </Text>
              </>
            ) : (
              <Text style={[styles.reviewsText, { color: colors.textSecondary }]}>No reviews yet</Text>
            )}
          </View>

          {!!product.description && (
            <Text style={[styles.descriptionText, { color: colors.textSecondary }]} numberOfLines={3}>
              {product.description}
            </Text>
          )}

          {/* Size */}
          {sizes.length > 0 && (
            <>
              <View style={styles.sectionHeaderRow}>
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Choose size</Text>
                {sizeError && !selectedSize && (
                  <Text style={[styles.sectionHint, { color: colors.error }]}>Select a size</Text>
                )}
              </View>
              <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.sizeContainer}>
                {sizes.map((size) => {
                  const isSelected = selectedSize === size;
                  return (
                    <Pressable
                      key={size}
                      onPress={() => {
                        setSelectedSize(size);
                        setSizeError(false);
                      }}
                      style={[
                        styles.sizeButton,
                        {
                          backgroundColor: isSelected ? colors.text : 'transparent',
                          borderColor: isSelected
                            ? colors.text
                            : sizeError && !selectedSize
                              ? colors.error
                              : colors.border,
                        },
                      ]}
                      accessibilityRole="radio"
                      accessibilityState={{ checked: isSelected }}
                    >
                      <Text style={[styles.sizeText, { color: isSelected ? colors.background : colors.text }]}>{size}</Text>
                    </Pressable>
                  );
                })}
              </ScrollView>
            </>
          )}

          {/* Quantity */}
          <View style={[styles.sectionHeaderRow, styles.quantitySection]}>
            <Text style={[styles.sectionTitle, styles.noMargin, { color: colors.text }]}>Quantity</Text>
            <View style={[styles.quantityContainer, { borderColor: colors.border }]}>
              <Pressable
                onPress={() => setQuantity((q) => Math.max(1, q - 1))}
                disabled={!canDecrease}
                style={styles.quantityButton}
                accessibilityLabel="Decrease quantity"
              >
                <Ionicons name="remove" size={18} color={canDecrease ? colors.text : colors.textTertiary} />
              </Pressable>
              <Text style={[styles.quantityText, { color: soldOut ? colors.textTertiary : colors.text }]}>
                {soldOut ? 0 : quantity}
              </Text>
              <Pressable
                onPress={() => setQuantity((q) => Math.min(maxQuantity, q + 1))}
                disabled={!canIncrease}
                style={styles.quantityButton}
                accessibilityLabel="Increase quantity"
              >
                <Ionicons name="add" size={18} color={canIncrease ? colors.text : colors.textTertiary} />
              </Pressable>
            </View>
          </View>
          {soldOut ? (
            <Text style={[styles.stockText, { color: colors.error }]}>This item is currently out of stock.</Text>
          ) : stock <= LOW_STOCK_THRESHOLD ? (
            <Text style={[styles.stockText, { color: colors.warning }]}>Only {stock} left in stock</Text>
          ) : null}

          {/* Colour */}
          {!!product.color && (
            <>
              <Text style={[styles.sectionTitle, { color: colors.text, marginTop: 24 }]}>Colour</Text>
              <View style={styles.colorDisplayContainer}>
                {!!swatch && <View style={[styles.colorCircle, { backgroundColor: swatch, borderColor: colors.border }]} />}
                <Text style={[styles.colorNameText, { color: colors.textSecondary }]}>{product.color}</Text>
              </View>
            </>
          )}

          {/* Delivery */}
          <View style={[styles.infoCard, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]}>
            <Ionicons name="cube-outline" size={22} color={colors.text} style={styles.infoIcon} />
            <Text style={[styles.infoTitle, { color: colors.text }]}>Free delivery on every order</Text>
          </View>
        </View>

        <ProductReviews product={product} onReviewAdded={onRefetch} openOnLoad={openReviewOnLoad} />
      </ScrollView>

      {/* Toast */}
      {!!toast && (
        <Animated.View
          style={[
            styles.toast,
            { opacity: toastOpacity, bottom: 108 + insets.bottom, backgroundColor: toast.tone === 'error' ? colors.error : colors.text },
          ]}
        >
          <Text style={[styles.toastText, { color: toast.tone === 'error' ? '#FFFFFF' : colors.background }]} numberOfLines={2}>
            {toast.message}
          </Text>
          {!!toast.actionLabel && !!toast.onAction && (
            <Pressable onPress={toast.onAction} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <Text style={[styles.toastAction, { color: toast.tone === 'error' ? '#FFFFFF' : colors.background }]}>
                {toast.actionLabel}
              </Text>
            </Pressable>
          )}
        </Animated.View>
      )}

      {/* Bottom bar */}
      <View
        style={[
          styles.bottomBar,
          { backgroundColor: colors.background, borderTopColor: colors.border, paddingBottom: Math.max(insets.bottom, 16) + 16 },
        ]}
      >
        <View style={styles.priceContainer}>
          <Text style={[styles.priceLabel, { color: colors.textSecondary }]}>Price</Text>
          <View style={styles.priceRow}>
            <Text style={[styles.priceText, { color: colors.text }]}>{formatCurrency(product.finalPrice)}</Text>
            {product.discountPercentage > 0 && product.price > product.finalPrice && (
              <Text style={[styles.mrpText, { color: colors.textSecondary }]}>{formatCurrency(product.price)}</Text>
            )}
          </View>
        </View>
        <Pressable
          style={[styles.addToCartButton, { backgroundColor: addDisabled && soldOut ? colors.border : colors.text }]}
          onPress={handleAddToCart}
          disabled={addDisabled}
          accessibilityRole="button"
          accessibilityState={{ disabled: addDisabled, busy: isAdding }}
        >
          {isAdding ? (
            <ActivityIndicator color={colors.background} />
          ) : soldOut ? (
            <Text style={[styles.addToCartText, { color: colors.textSecondary }]}>Out of stock</Text>
          ) : (
            <>
              <Image
                source={require('../../../../assets/Bag.png')}
                style={{ width: 20, height: 20, tintColor: colors.background }}
                resizeMode="contain"
              />
              <Text style={[styles.addToCartText, { color: colors.background }]}>Add to Cart</Text>
            </>
          )}
        </Pressable>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  carouselContainer: {
    height: height * 0.45,
    width: width - 32,
    marginHorizontal: 16,
    marginTop: 0,
    position: 'relative',
    borderRadius: 16,
    overflow: 'hidden',
  },
  carouselImage: {
    width: width - 32,
    height: height * 0.45,
  },
  imageDimmed: {
    opacity: 0.6,
  },
  noImage: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  paginationContainer: {
    position: 'absolute',
    bottom: 20,
    width: '100%',
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
  },
  paginationDot: {
    height: 6,
    borderRadius: 3,
  },
  soldOutBadge: {
    position: 'absolute',
    top: 16,
    left: 16,
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 8,
  },
  soldOutBadgeText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  wishlistButton: {
    position: 'absolute',
    top: 16,
    right: 16,
    width: 44,
    height: 44,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.1,
    shadowRadius: 8,
    elevation: 3,
  },
  tryOnIconContainer: {
    position: 'absolute',
    bottom: 16,
    right: 16,
    zIndex: 10,
  },
  contentContainer: {
    padding: 24,
    paddingTop: 20,
  },
  titleText: {
    fontSize: 24,
    fontFamily: 'Inter_700Bold',
    lineHeight: 32,
    marginBottom: 12,
  },
  ratingContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    marginBottom: 16,
  },
  ratingText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    marginLeft: 2,
  },
  reviewsText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  descriptionText: {
    fontSize: 15,
    fontFamily: 'Inter_400Regular',
    lineHeight: 24,
    marginBottom: 24,
  },
  sectionHeaderRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  sectionTitle: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
    marginBottom: 16,
  },
  noMargin: {
    marginBottom: 0,
  },
  sectionHint: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    marginBottom: 16,
  },
  sizeContainer: {
    flexDirection: 'row',
  },
  sizeButton: {
    minWidth: 50,
    height: 50,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  sizeText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  quantitySection: {
    marginTop: 24,
  },
  quantityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    height: 40,
  },
  quantityButton: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityText: {
    minWidth: 28,
    textAlign: 'center',
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  stockText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    marginTop: 10,
  },
  colorDisplayContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginBottom: 24,
  },
  colorCircle: {
    width: 32,
    height: 32,
    borderRadius: 16,
    borderWidth: 1,
  },
  colorNameText: {
    fontSize: 16,
    fontFamily: 'Inter_500Medium',
    textTransform: 'capitalize',
  },
  infoCard: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 16,
    borderWidth: 1,
    marginTop: 12,
    marginBottom: 24,
    padding: 16,
  },
  infoIcon: {
    marginRight: 14,
  },
  infoTitle: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
  toast: {
    position: 'absolute',
    left: 16,
    right: 16,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 6,
  },
  toastText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
  },
  toastAction: {
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
    textDecorationLine: 'underline',
  },
  bottomBar: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    flexDirection: 'row',
    paddingHorizontal: 24,
    paddingTop: 16,
    borderTopWidth: 1,
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  priceContainer: {
    flex: 1,
  },
  priceLabel: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginBottom: 4,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: 6,
  },
  priceText: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
  },
  mrpText: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    textDecorationLine: 'line-through',
    marginBottom: 2,
  },
  addToCartButton: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    minWidth: 170,
    paddingHorizontal: 28,
    height: 52,
    borderRadius: 12,
    gap: 8,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.15,
    shadowRadius: 12,
    elevation: 4,
  },
  addToCartText: {
    fontSize: 17,
    fontFamily: 'Inter_600SemiBold',
  },
});

export default ProductDetailsView;
