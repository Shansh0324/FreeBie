import React, { useEffect } from 'react';
import { View, StyleSheet } from 'react-native';
import { useLocalSearchParams, useRouter, Stack } from 'expo-router';
import { Feather } from '@expo/vector-icons';

import { useProductDetails } from '../../src/hooks/useProductDetails';
import { ProductDetailsView } from '../../src/modules/product/components/ProductDetailsView';
import { ProductDetailsSkeleton } from '../../src/modules/product/components/ProductDetailsSkeleton';
import EmptyState from '../../src/components/ui/EmptyState';
import useTheme from '../../src/hooks/useTheme';
import { Header } from '../../src/components/shared/Header';
import { classifyError } from '../../src/utils/errorHandler';

export default function ProductDetailsScreen() {
  const { id, review } = useLocalSearchParams<{ id: string; review?: string }>();
  const router = useRouter();
  const { colors } = useTheme();

  // Hooks must run on every render, so the missing-id case is handled after them
  const { data: product, isPending, isError, error, refetch, isRefetching } = useProductDetails(id ?? '');

  useEffect(() => {
    if (id) return;
    if (router.canGoBack()) router.back();
    else router.replace('/');
  }, [id, router]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/');
  };

  const renderBody = () => {
    if (!id) return null;

    if (isError && !product) {
      const { statusCode, message } = classifyError(error);
      if (statusCode === 404) {
        return (
          <EmptyState
            title="Product not found"
            description="This product is no longer available."
            icon={<Feather name="shopping-bag" size={56} color={colors.textTertiary} />}
            actionTitle="Go back"
            onActionPress={goBack}
          />
        );
      }
      return (
        <EmptyState
          title="Couldn't load this product"
          description={message}
          icon={<Feather name="wifi-off" size={56} color={colors.textTertiary} />}
          actionTitle={isRefetching ? 'Retrying...' : 'Try Again'}
          onActionPress={() => refetch()}
        />
      );
    }

    if (isPending || !product) {
      return <ProductDetailsSkeleton />;
    }

    return <ProductDetailsView product={product} onRefetch={() => refetch()} openReviewOnLoad={review === '1'} />;
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Stack.Screen options={{ headerShown: false }} />
      <Header title="Details" showBell={true} />
      {renderBody()}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
});
