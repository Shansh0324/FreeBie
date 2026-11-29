import { WardrobeItem, IWardrobeItem } from '../../models/WardrobeItem';
import { ApiError } from '../../utils/ApiError';
import { assertObjectId } from '../../utils/query';
import { cloudinaryService } from '../upload/cloudinary.service';

const MAX_WARDROBE_ITEMS = 300;

export interface WardrobeFields {
  name?: string;
  category?: IWardrobeItem['category'];
  color?: string;
  brand?: string;
  notes?: string;
}

const serialize = (item: IWardrobeItem) => ({
  id: item._id.toString(),
  userId: item.user_id.toString(),
  name: item.name,
  imageUrl: item.imageUrl,
  category: item.category,
  color: item.color,
  brand: item.brand,
  notes: item.notes,
  createdAt: item.createdAt,
  updatedAt: item.updatedAt,
});

export class WardrobeService {
  async list(userId: string, category?: string) {
    const query: Record<string, unknown> = { user_id: userId };
    if (category) query.category = category;
    const items = await WardrobeItem.find(query).sort({ createdAt: -1 }).lean<IWardrobeItem[]>();
    return items.map(serialize);
  }

  async create(userId: string, fields: Required<Pick<WardrobeFields, 'category' | 'color'>> & WardrobeFields, image: Buffer) {
    const count = await WardrobeItem.countDocuments({ user_id: userId });
    if (count >= MAX_WARDROBE_ITEMS) {
      throw new ApiError(400, `Your wardrobe can hold up to ${MAX_WARDROBE_ITEMS} items.`);
    }

    const { url, publicId } = await cloudinaryService.uploadImage(image, `freebie/wardrobe/${userId}`);
    try {
      const item = await WardrobeItem.create({ ...fields, user_id: userId, imageUrl: url, imagePublicId: publicId });
      return serialize(item.toObject());
    } catch (error) {
      await cloudinaryService.deleteImage(publicId);
      throw error;
    }
  }

  async update(userId: string, itemId: string, fields: WardrobeFields, image?: Buffer) {
    assertObjectId(itemId, 'item id');
    const item = await WardrobeItem.findOne({ _id: itemId, user_id: userId });
    if (!item) throw new ApiError(404, 'This item is no longer in your wardrobe.');

    const previousPublicId = item.imagePublicId;
    if (image) {
      const { url, publicId } = await cloudinaryService.uploadImage(image, `freebie/wardrobe/${userId}`);
      item.imageUrl = url;
      item.imagePublicId = publicId;
    }
    Object.assign(item, fields);
    await item.save();

    // Remove the old photo only once the new one is safely stored
    if (image && previousPublicId) await cloudinaryService.deleteImage(previousPublicId);
    return serialize(item.toObject());
  }

  async remove(userId: string, itemId: string) {
    assertObjectId(itemId, 'item id');
    const item = await WardrobeItem.findOneAndDelete({ _id: itemId, user_id: userId }).lean<IWardrobeItem>();
    if (!item) throw new ApiError(404, 'This item is no longer in your wardrobe.');
    if (item.imagePublicId) await cloudinaryService.deleteImage(item.imagePublicId);
  }
}

export const wardrobeService = new WardrobeService();
export default wardrobeService;
