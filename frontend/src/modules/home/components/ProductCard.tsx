import React, { memo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Dimensions } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import { Star } from 'lucide-react-native';
import { IProductAPI } from '../../../types/product.types';
import useTheme from '../../../hooks/useTheme';
import FavoriteButton from './FavoriteButton';
import { formatCurrency } from '../../../utils/formatters';

const { width } = Dimensions.get('window');
const SCREEN_WIDTH = width * 0.9; // 90% of screen
const CARD_GAP = 12;
const CARD_WIDTH = (SCREEN_WIDTH - CARD_GAP) / 2;

interface ProductCardProps {
  product: IProductAPI;
  /** Overrides the stock check, e.g. for wishlist items that only carry an inStock flag */
  soldOut?: boolean;
}

const ProductCard: React.FC<ProductCardProps> = ({ product, soldOut }) => {
  const { colors } = useTheme();
  const router = useRouter();

  const isSoldOut =
    soldOut ?? (product.status === 'sold_out' || (typeof product.stock === 'number' && product.stock <= 0));
  const hasDiscount = product.discountPercentage > 0;
  const hasRating = (product.totalReviews ?? 0) > 0 && (product.rating ?? 0) > 0;

  return (
    <TouchableOpacity
      activeOpacity={0.9}
      onPress={() => router.push(`/product/${product.slug || product.productId}`)}
      style={[styles.container, { marginHorizontal: CARD_GAP / 2, marginBottom: CARD_GAP }]}
    >
      <View style={[styles.imageContainer, { backgroundColor: colors.surface }]}>
        {!!product.thumbnail && (
          <Image
            source={{ uri: product.thumbnail }}
            style={[styles.image, isSoldOut && styles.imageDimmed]}
            contentFit="cover"
            transition={200}
          />
        )}

        <View style={styles.favoriteContainer}>
          <FavoriteButton product={product} />
        </View>

        {isSoldOut && (
          <View style={[styles.soldOutBadge, { backgroundColor: colors.text }]}>
            <Text style={[styles.soldOutText, { color: colors.background }]}>Out of stock</Text>
          </View>
        )}

        {hasRating && (
          <View style={[styles.ratingContainer, { backgroundColor: colors.background }]}>
            <Star size={12} color="#FFC107" fill="#FFC107" />
            <Text style={[styles.ratingText, { color: colors.text }]}>{product.rating.toFixed(1)}</Text>
          </View>
        )}
      </View>

      <View style={styles.detailsContainer}>
        <Text numberOfLines={1} style={[styles.titleText, { color: colors.text }]}>
          {product.title}
        </Text>

        <View style={styles.priceContainer}>
          <Text style={[styles.finalPrice, { color: colors.textSecondary }]}>{formatCurrency(product.finalPrice)}</Text>
          {hasDiscount && (
            <Text style={[styles.discountText, { color: colors.error }]}>-{product.discountPercentage}%</Text>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    width: CARD_WIDTH,
    overflow: 'hidden',
  },
  imageContainer: {
    width: '100%',
    aspectRatio: 3 / 4,
    borderRadius: 16,
    position: 'relative',
    overflow: 'hidden',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageDimmed: {
    opacity: 0.5,
  },
  favoriteContainer: {
    position: 'absolute',
    top: 8,
    right: 8,
    zIndex: 10,
  },
  soldOutBadge: {
    position: 'absolute',
    top: 8,
    left: 8,
    paddingHorizontal: 8,
    paddingVertical: 4,
    borderRadius: 8,
    zIndex: 10,
  },
  soldOutText: {
    fontSize: 10,
    fontFamily: 'Inter_600SemiBold',
  },
  ratingContainer: {
    position: 'absolute',
    bottom: 8,
    left: 8,
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 4,
    borderRadius: 12,
    gap: 4,
    zIndex: 10,
    opacity: 0.92,
  },
  ratingText: {
    fontSize: 10,
    fontFamily: 'Inter_700Bold',
  },
  detailsContainer: {
    paddingTop: 12,
    paddingBottom: 4,
    paddingHorizontal: 4,
  },
  titleText: {
    fontSize: 14,
    fontFamily: 'Inter_700Bold',
    marginBottom: 4,
  },
  priceContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  finalPrice: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
  },
  discountText: {
    fontSize: 10,
    fontFamily: 'Inter_700Bold',
  },
});

export default memo(ProductCard);
