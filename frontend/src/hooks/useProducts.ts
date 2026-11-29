import { useInfiniteQuery } from '@tanstack/react-query';
import productService from '../api/services/product.service';
import { logger } from '../utils/logger';

export const ALL_CATEGORIES = 'All';

export interface UseProductsOptions {
  /** Category name as returned by GET /products/categories, or 'All' */
  category?: string;
  color?: string;
  sortBy?: string;
  order?: 'asc' | 'desc';
  minPrice?: number;
  maxPrice?: number;
  limit?: number;
}

export const useProducts = (options: UseProductsOptions = {}) => {
  const { category = ALL_CATEGORIES, color, sortBy, order, minPrice, maxPrice, limit = 10 } = options;

  const query = useInfiniteQuery({
    queryKey: ['products', { category, color, sortBy, order, minPrice, maxPrice, limit }],
    queryFn: async ({ pageParam = 1, signal }) => {
      logger.info(
        `[useProducts] page ${pageParam} | category: ${category} | color: ${color ?? '-'} | sort: ${sortBy ?? '-'} ${order ?? ''} | price: ${minPrice ?? '-'}-${maxPrice ?? '-'}`
      );

      const response = await productService.getProducts(
        {
          category: category === ALL_CATEGORIES ? undefined : category,
          color: color || undefined,
          sortBy,
          order,
          minPrice,
          maxPrice,
          page: pageParam,
          limit,
        },
        signal
      );
      return response.data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.pagination.hasNextPage ? lastPage.pagination.currentPage + 1 : undefined,
  });

  return {
    ...query,
    products: query.data?.pages.flatMap((page) => page.products) ?? [],
    totalProducts: query.data?.pages[0]?.pagination.totalProducts ?? 0,
    // Skeletons only when there's nothing to show yet (first load or a new filter combination)
    showSkeletons: query.isPending,
  };
};

export default useProducts;
