import { Request, Response } from 'express';
import { productService } from './product.service';
import { ApiResponse } from '../../utils/ApiResponse';
import { asyncHandler } from '../../utils/asyncHandler';
import { IAuthenticatedRequest } from '../auth/auth.types';

export class ProductController {
  /**
   * GET /products
   * Fetch all products with optional filters: category, collection, color, status
   */
  getAll = asyncHandler(async (req: Request, res: Response) => {
    const filters = {
      category: req.query.category as string | undefined,
      collection: req.query.collection as string | undefined,
      color: req.query.color as string | undefined,
      tag: req.query.tag as string | undefined,
      minPrice: req.query.minPrice ? parseFloat(req.query.minPrice as string) : undefined,
      maxPrice: req.query.maxPrice ? parseFloat(req.query.maxPrice as string) : undefined,
      sortBy: req.query.sortBy as string | undefined,
      order: req.query.order as string | undefined,
      page: req.query.page ? parseInt(req.query.page as string, 10) : 1,
      limit: req.query.limit ? parseInt(req.query.limit as string, 10) : 20,
    };

    const result = await productService.getAllProducts(filters);

    res.status(200).json(new ApiResponse(200, result, 'Products fetched successfully.'));
  });

  /**
   * GET /products/:slug
   * Fetch a single product by slug and increment view count
   */
  getBySlug = asyncHandler(async (req: Request, res: Response) => {
    const { slug } = req.params;
    const product = await productService.getProductBySlug(slug);

    res.status(200).json(new ApiResponse(200, product, 'Product fetched successfully.'));
  });

  /**
   * GET /products/trending
   * Fetch top trending products
   */
  getTrending = asyncHandler(async (req: Request, res: Response) => {
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 10;
    const products = await productService.getTrendingProducts(limit);

    res.status(200).json(new ApiResponse(200, products, 'Trending products fetched successfully.'));
  });

  /**
   * GET /products/search?q=keyword
   * Search products by title, description, or tags
   */
  search = asyncHandler(async (req: Request, res: Response) => {
    const query = req.query.q as string;
    const page = req.query.page ? parseInt(req.query.page as string, 10) : 1;
    const limit = req.query.limit ? parseInt(req.query.limit as string, 10) : 20;

    const result = await productService.searchProducts(query, page, limit);

    res.status(200).json(new ApiResponse(200, result, 'Search results fetched successfully.'));
  });
  /**
   * GET /products/categories
   * Fetch all product categories mapped to ICategory format
   */
  getCategories = asyncHandler(async (_req: Request, res: Response) => {
    const categories = await productService.getCategories();
    res.status(200).json(new ApiResponse(200, categories, 'Categories fetched successfully.'));
  });

  /**
   * GET /products/colors
   * Colours available across active products, for the colour filter chips
   */
  getColors = asyncHandler(async (_req: Request, res: Response) => {
    const colors = await productService.getColors();
    res.status(200).json(new ApiResponse(200, colors, 'Colours fetched successfully.'));
  });

  /**
   * POST /products/:slug/reviews
   * Add a review to a product
   */
  addReview = asyncHandler(async (req: IAuthenticatedRequest, res: Response) => {
    const { slug } = req.params;
    const { rating, comment } = req.body;
    
    // Pass user's id and info
    const userId = req.userId!;
    
    const updatedProduct = await productService.addReview(slug, userId, rating, comment.trim());

    res.status(200).json(new ApiResponse(200, updatedProduct, 'Review added successfully.'));
  });
}

export const productController = new ProductController();
export default productController;
