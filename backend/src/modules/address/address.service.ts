import { Address, IAddress } from '../../models/Address';
import { ApiError } from '../../utils/ApiError';

const MAX_ADDRESSES = 10;

type AddressInput = Partial<
  Pick<IAddress, 'label' | 'fullName' | 'phone' | 'line1' | 'line2' | 'landmark' | 'city' | 'state' | 'postalCode' | 'isDefault'>
>;

export class AddressService {
  async list(userId: string) {
    return Address.find({ userId }).sort({ isDefault: -1, updatedAt: -1 }).lean();
  }

  async get(userId: string, addressId: string) {
    const address = await Address.findOne({ _id: addressId, userId }).lean();
    if (!address) throw new ApiError(404, 'Address not found.');
    return address;
  }

  async create(userId: string, input: AddressInput) {
    const count = await Address.countDocuments({ userId });
    if (count >= MAX_ADDRESSES) {
      throw new ApiError(400, `You can save up to ${MAX_ADDRESSES} addresses. Delete one to add another.`);
    }

    // The first address is always the default
    const makeDefault = count === 0 || input.isDefault === true;
    if (makeDefault) await this.clearDefault(userId);

    const address = await Address.create({ ...input, userId, isDefault: makeDefault });
    return address.toObject();
  }

  async update(userId: string, addressId: string, input: AddressInput) {
    const existing = await Address.findOne({ _id: addressId, userId });
    if (!existing) throw new ApiError(404, 'Address not found.');

    if (input.isDefault === true) {
      await this.clearDefault(userId);
    } else if (input.isDefault === false && existing.isDefault) {
      // Keep exactly one default: unsetting it is done by choosing another address as default
      delete input.isDefault;
    }

    Object.assign(existing, input);
    await existing.save();
    return existing.toObject();
  }

  async setDefault(userId: string, addressId: string) {
    const address = await Address.findOne({ _id: addressId, userId });
    if (!address) throw new ApiError(404, 'Address not found.');
    await this.clearDefault(userId);
    address.isDefault = true;
    await address.save();
    return address.toObject();
  }

  async remove(userId: string, addressId: string): Promise<void> {
    const deleted = await Address.findOneAndDelete({ _id: addressId, userId });
    if (!deleted) throw new ApiError(404, 'Address not found.');

    // Promote the most recently used address so the user still has a default
    if (deleted.isDefault) {
      const next = await Address.findOne({ userId }).sort({ updatedAt: -1 });
      if (next) {
        next.isDefault = true;
        await next.save();
      }
    }
  }

  private async clearDefault(userId: string) {
    await Address.updateMany({ userId, isDefault: true }, { $set: { isDefault: false } });
  }
}

export const addressService = new AddressService();
export default addressService;
