export interface ProductRecommendation {
  title: string;
  source: string;
  price?: string;
  link: string;
  thumbnail?: string;
}

const SERP_TIMEOUT_MS = 10000;

export class SerpService {
  /**
   * Search for products online using SerpApi (Google Shopping).
   * Returns an empty list when the API is not configured or fails, so the assistant
   * never presents invented products as real ones.
   */
  static async searchProducts(query: string): Promise<ProductRecommendation[]> {
    const apiKey = process.env.SERPAPI_KEY;

    if (!apiKey) {
      console.warn('[SerpService] SERPAPI_KEY is not set; product search is disabled.');
      return [];
    }

    try {
      const url = new URL('https://serpapi.com/search');
      url.searchParams.append('engine', 'google_shopping');
      url.searchParams.append('q', query);
      url.searchParams.append('api_key', apiKey);
      url.searchParams.append('num', '5');

      const response = await fetch(url.toString(), { signal: AbortSignal.timeout(SERP_TIMEOUT_MS) });
      if (!response.ok) {
        console.warn(`[SerpService] SerpApi responded with ${response.status} for "${query}"`);
        return [];
      }
      const data: any = await response.json();

      return (data?.shopping_results ?? []).slice(0, 5).map((item: any) => ({
        title: item.title,
        source: item.source,
        price: item.price,
        // Google Shopping links contain raw spaces, which break markdown links and Linking.openURL
        link: (item.product_link || item.link || '').replace(/ /g, '%20').replace(/\(/g, '%28').replace(/\)/g, '%29'),
        thumbnail: item.thumbnail,
      }));
    } catch (error: any) {
      console.error(`[SerpService] Product search failed for "${query}":`, error?.message || error);
      return [];
    }
  }
}
