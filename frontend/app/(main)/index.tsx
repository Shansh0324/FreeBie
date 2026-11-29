import React, { useState, useCallback, useEffect } from 'react';
import { View, Text, RefreshControl, StyleSheet, ActivityIndicator, TouchableOpacity, Dimensions, Image } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import { Heart } from 'lucide-react-native';
import { Feather } from '@expo/vector-icons';
import { useRouter } from 'expo-router';

import ScreenWrapper from '../../src/components/layouts/ScreenWrapper';
import useTheme from '../../src/hooks/useTheme';
import SearchBar from '../../src/modules/home/components/SearchBar';
import CategorySlider from '../../src/modules/home/components/CategorySlider';
import ProductCard from '../../src/modules/home/components/ProductCard';
import ProductSkeleton from '../../src/modules/home/components/ProductSkeleton';
import FilterModal, { ProductFilterValues } from '../../src/modules/home/components/FilterModal';
import useProducts from '../../src/hooks/useProducts';
import EmptyState from '../../src/components/ui/EmptyState';
import { NotificationBell } from '../../src/components/shared/Header';
import { useFavoritesStore } from '../../src/store/useFavoritesStore';
import { useAuthStore } from '../../src/store/useAuthStore';

const TypedFlashList = FlashList as any;
const { width } = Dimensions.get('window');

export default function HomeScreen() {
  const { colors } = useTheme();
  const [filterModalVisible, setFilterModalVisible] = useState(false);
  const router = useRouter();

  // Filters applied from the modal (the wishlist itself is fetched by the tab layout)
  const [filters, setFilters] = useState<ProductFilterValues>({});
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);
  const filtersActive = Object.values(filters).some((v) => v !== undefined);

  const {
    products,
    isFetchingNextPage,
    hasNextPage,
    fetchNextPage,
    refetch,
    showSkeletons,
    error,
    isFetchNextPageError,
  } = useProducts({ ...filters, limit: 10 });

  const loadMore = useCallback(() => {
    if (!isFetchingNextPage && hasNextPage) {
      fetchNextPage();
    }
  }, [isFetchingNextPage, hasNextPage, fetchNextPage]);

  const handleRefresh = useCallback(async () => {
    setIsPullRefreshing(true);
    try {
      await refetch();
    } finally {
      setIsPullRefreshing(false);
    }
  }, [refetch]);

  const handleApplyFilters = useCallback((next: ProductFilterValues) => {
    setFilters(next);
  }, []);

  const clearFilters = useCallback(() => {
    setFilters({});
  }, []);

  // The colour chips and the Filters sheet share the same colour filter
  const selectColor = useCallback((color: string | undefined) => {
    setFilters((current) => ({ ...current, color }));
  }, []);

  const renderHeader = () => (
    <View style={styles.header}>
      <View style={styles.headerTop}>
        <View>
          <Text style={[styles.title, { color: colors.text }]}>Discover</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <TouchableOpacity
            activeOpacity={0.7}
            style={styles.iconButton}
            onPress={() => router.push('/saved')}
          >
            <Heart size={24} color={colors.text} />
          </TouchableOpacity>

          <NotificationBell style={styles.iconButton} />
        </View>
      </View>

      <SearchBar onFilterPress={() => setFilterModalVisible(true)} filterActive={filtersActive} />

      <View style={styles.categoriesWrapper}>
        <CategorySlider selectedColor={filters.color} onSelectColor={selectColor} />
      </View>
    </View>
  );

  const renderFooter = () => {
    if (isFetchNextPageError && products.length > 0) {
      return (
        <TouchableOpacity style={styles.footerLoader} onPress={() => fetchNextPage()}>
          <Text style={{ color: colors.textSecondary, fontFamily: 'Inter_500Medium', fontSize: 13 }}>
            Couldn't load more products. Tap to retry.
          </Text>
        </TouchableOpacity>
      );
    }
    if (!isFetchingNextPage) return <View style={{ height: 24 }} />;
    return (
      <View style={styles.footerLoader}>
        <ActivityIndicator size="small" color={colors.primary} />
      </View>
    );
  };

  const renderEmpty = () => {
    if (showSkeletons) return null;

    if (error) {
      return (
        <EmptyState
          title="Oops! Something went wrong"
          description={error instanceof Error ? error.message : "Failed to load products"}
          actionTitle="Try Again"
          onActionPress={handleRefresh}
        />
      );
    }

    return (
      <EmptyState
        title="No products found"
        description={`We couldn't find any products matching your filters.`}
        actionTitle={filtersActive ? 'Clear Filters' : undefined}
        onActionPress={filtersActive ? clearFilters : undefined}
      />
    );
  };

  return (
    <ScreenWrapper scrollable={false}>
      <View style={styles.screenContainer}>
        <TypedFlashList
          data={showSkeletons ? Array(6).fill({}) : products}
          keyExtractor={(item: any, index: number) => item.productId ? `${item.productId}-${index}` : `skeleton-${index}`}
          renderItem={({ item }: any) =>
            showSkeletons ? (
              <ProductSkeleton />
            ) : (
              <ProductCard product={item as any} />
            )
          }
          numColumns={2}
          estimatedItemSize={280}
          contentContainerStyle={styles.listContent}
          ListHeaderComponent={renderHeader()}
          ListFooterComponent={renderFooter}
          ListEmptyComponent={renderEmpty}
          onEndReached={loadMore}
          onEndReachedThreshold={0.4}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={isPullRefreshing}
              onRefresh={handleRefresh}
              tintColor={colors.primary}
              colors={[colors.primary]}
            />
          }
        />
      </View>

      <FilterModal
        visible={filterModalVisible}
        value={filters}
        onClose={() => setFilterModalVisible(false)}
        onApply={handleApplyFilters}
      />
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  screenContainer: {
    flex: 1,
    width: '90%',
    alignSelf: 'center',
  },
  header: {
    paddingBottom: 8,
    paddingTop: 12,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingTop: 12,
  },
  title: {
    fontSize: 32,
    fontFamily: 'Inter_600SemiBold',
  },
  iconButton: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
  },
  categoriesWrapper: {
    marginTop: 12,
  },
  listContent: {
    paddingBottom: 100, // extra space so cards don't hide behind floating nav
  },
  footerLoader: {
    paddingVertical: 24,
    alignItems: 'center',
  },
});
