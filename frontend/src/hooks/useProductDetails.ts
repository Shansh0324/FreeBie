import { useQuery } from '@tanstack/react-query';
import productService from '../api/services/product.service';
import { logger } from '../utils/logger';
import { classifyError } from '../utils/errorHandler';

export const useProductDetails = (slug: string) => {
  return useQuery({
    queryKey: ['product', slug],
    queryFn: async () => {
      logger.info(`[useProductDetails] Fetching product details for slug: ${slug}`);
      const response = await productService.getProductBySlug(slug);
      return response.data;
    },
    enabled: !!slug,
    // Stock changes often; keep the cache short so the Add to Cart state stays honest
    staleTime: 1000 * 30,
    // A missing product won't appear on retry
    retry: (failureCount, error) => classifyError(error).statusCode !== 404 && failureCount < 1,
  });
};

export default useProductDetails;
