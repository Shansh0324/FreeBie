import { useInfiniteQuery } from '@tanstack/react-query';
import productService from '../api/services/product.service';
import { logger } from '../utils/logger';

const PAGE_SIZE = 20;

export const useSearchProducts = (query: string) => {
  const searchQuery = query.trim();

  const queryResult = useInfiniteQuery({
    queryKey: ['products', 'search', searchQuery],
    queryFn: async ({ pageParam = 1, signal }) => {
      logger.info(`[useSearchProducts] "${searchQuery}" page ${pageParam}`);
      const response = await productService.searchProducts(searchQuery, pageParam, PAGE_SIZE, signal);
      return response.data;
    },
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.pagination?.hasNextPage ? lastPage.pagination.currentPage + 1 : undefined,
    enabled: searchQuery.length > 0,
    staleTime: 1000 * 30,
  });

  return {
    ...queryResult,
    products: queryResult.data?.pages.flatMap((page) => page.products) ?? [],
    totalResults: queryResult.data?.pages[0]?.pagination?.totalProducts ?? 0,
  };
};

export default useSearchProducts;
