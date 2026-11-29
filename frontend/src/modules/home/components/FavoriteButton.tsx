import React, { useRef, useEffect, useState } from 'react';
import { TouchableOpacity, Animated, StyleSheet, Alert } from 'react-native';
import { Heart } from 'lucide-react-native';
import { useFavoritesStore } from '../../../store/useFavoritesStore';
import useTheme from '../../../hooks/useTheme';
import { IProductAPI } from '../../../types/product.types';

interface FavoriteButtonProps {
  product: IProductAPI;
  size?: number;
}

export const FavoriteButton: React.FC<FavoriteButtonProps> = ({ product, size = 20 }) => {
  const { colors } = useTheme();

  const isFavorite = useFavoritesStore((state) => state.items.some((item) => item.productId === product.productId));
  const toggleWishlist = useFavoritesStore((state) => state.toggleWishlist);
  const scaleValue = useRef(new Animated.Value(1)).current;
  const [busy, setBusy] = useState(false);

  // Animate slightly when favorite state changes from outside
  useEffect(() => {
    if (isFavorite) {
      Animated.sequence([
        Animated.timing(scaleValue, { toValue: 1.2, duration: 150, useNativeDriver: true }),
        Animated.spring(scaleValue, { toValue: 1, friction: 4, useNativeDriver: true }),
      ]).start();
    }
  }, [isFavorite, scaleValue]);

  const handlePress = async () => {
    if (busy) return;

    Animated.sequence([
      Animated.timing(scaleValue, { toValue: 0.8, duration: 100, useNativeDriver: true }),
      Animated.spring(scaleValue, { toValue: 1, friction: 3, useNativeDriver: true }),
    ]).start();

    setBusy(true);
    try {
      await toggleWishlist({
        productId: product.productId,
        slug: product.slug,
        name: product.title,
        price: product.finalPrice,
        thumbnail: product.thumbnail,
        rating: product.rating,
        totalReviews: product.totalReviews,
      });
    } catch (error) {
      // The store has already reverted the optimistic change
      Alert.alert('Saved items', error instanceof Error ? error.message : 'Could not update your saved items.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={handlePress}
      disabled={busy}
      style={[styles.container, { backgroundColor: colors.background }]}
      accessibilityLabel={isFavorite ? 'Remove from saved items' : 'Save item'}
      hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
    >
      <Animated.View style={{ transform: [{ scale: scaleValue }] }}>
        <Heart size={size} color={colors.text} fill={isFavorite ? colors.text : 'transparent'} />
      </Animated.View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  container: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

export default FavoriteButton;
