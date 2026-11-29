import React, { useCallback, useState } from 'react';
import { View, StyleSheet, RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Heart } from 'lucide-react-native';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';

import useTheme from '../../src/hooks/useTheme';
import { useFavoritesStore } from '../../src/store/useFavoritesStore';
import ProductCard from '../../src/modules/home/components/ProductCard';
import ProductSkeleton from '../../src/modules/home/components/ProductSkeleton';
import EmptyState from '../../src/components/ui/EmptyState';
import Header from '../../src/components/shared/Header';
import { IProductAPI, IWishlistItem } from '../../src/types/product.types';

const TypedFlashList = FlashList as any;

/** ProductCard expects a catalogue product; a wishlist entry carries the fields it shows */
const toCardProduct = (item: IWishlistItem) =>
  ({
    productId: item.productId,
    slug: item.slug || item.productId,
    title: item.name,
    finalPrice: item.price,
    price: item.price,
    thumbnail: item.thumbnail,
    discountPercentage: 0,
    rating: item.rating ?? 0,
    totalReviews: item.totalReviews ?? 0,
  }) as IProductAPI;

export default function SavedItemsScreen() {
  const { colors } = useTheme();
  const router = useRouter();

  const items = useFavoritesStore((s) => s.items);
  const isLoading = useFavoritesStore((s) => s.isLoading);
  const error = useFavoritesStore((s) => s.error);
  const fetchWishlist = useFavoritesStore((s) => s.fetchWishlist);

  const [hasLoaded, setHasLoaded] = useState(false);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    await fetchWishlist();
    setHasLoaded(true);
  }, [fetchWishlist]);

  // Prices, ratings and stock come from the server; refresh whenever the screen is shown
  useFocusEffect(
    useCallback(() => {
      load();
    }, [load])
  );

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    await load();
    setRefreshing(false);
  }, [load]);

  const showSkeletons = !hasLoaded && isLoading && items.length === 0;

  const renderEmpty = () => {
    if (error) {
      return (
        <View style={styles.emptyWrapper}>
          <EmptyState
            icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
            title="Couldn't load saved items"
            description={error}
            actionTitle="Try Again"
            onActionPress={load}
          />
        </View>
      );
    }
    return (
      <View style={styles.emptyWrapper}>
        <EmptyState
          icon={<Heart size={80} color={colors.textTertiary} />}
          title="No Saved Items!"
          description={"You don't have any saved items.\nTap the heart on a product to save it."}
          actionTitle="Browse products"
          onActionPress={() => router.navigate('/')}
        />
      </View>
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Saved Items" showBell={true} />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />
      <View style={styles.screenContainer}>
        <TypedFlashList
          data={showSkeletons ? Array(6).fill({}) : items}
          keyExtractor={(item: any, index: number) => (item.productId ? item.productId : `skeleton-${index}`)}
          renderItem={({ item }: { item: IWishlistItem }) =>
            showSkeletons ? (
              <ProductSkeleton />
            ) : (
              <ProductCard product={toCardProduct(item)} soldOut={item.inStock === false} />
            )
          }
          numColumns={2}
          contentContainerStyle={styles.listContent}
          ListEmptyComponent={showSkeletons ? null : renderEmpty}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl refreshing={refreshing} onRefresh={handleRefresh} tintColor={colors.text} colors={[colors.text]} />
          }
        />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  screenContainer: {
    flex: 1,
    width: '90%',
    alignSelf: 'center',
    marginTop: 16,
  },
  headerSeparator: {
    height: 1,
    width: '90%',
    alignSelf: 'center',
    marginBottom: 8,
  },
  listContent: {
    paddingBottom: 40,
  },
  emptyWrapper: {
    marginTop: 80,
  },
});
