import React, { memo } from 'react';
import { View, Text, StyleSheet, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { Trash2, Plus, Minus } from 'lucide-react-native';
import useTheme from '../../../hooks/useTheme';
import { ICartItem } from '../../../types/product.types';
import { formatCurrency } from '../../../utils/formatters';

interface CartItemCardProps {
  item: ICartItem;
  /** A request for this line is in flight */
  pending: boolean;
  onPress: (item: ICartItem) => void;
  onIncrement: (item: ICartItem) => void;
  onDecrement: (item: ICartItem) => void;
  onRemove: (item: ICartItem) => void;
}

/** A line the user can't check out as-is: sold out, or more in the cart than is in stock */
export const getCartLineIssue = (item: ICartItem): string | null => {
  if (!item.inStock || item.maxQuantity <= 0) return 'Out of stock. Remove it to continue.';
  if (item.quantity > item.maxQuantity) return `Only ${item.maxQuantity} available. Reduce the quantity to continue.`;
  return null;
};

const CartItemCard: React.FC<CartItemCardProps> = ({
  item,
  pending,
  onPress,
  onIncrement,
  onDecrement,
  onRemove,
}) => {
  const { colors } = useTheme();
  const issue = getCartLineIssue(item);
  const outOfStock = !item.inStock || item.maxQuantity <= 0;
  const canIncrement = !pending && !outOfStock && item.quantity < item.maxQuantity;
  const canDecrement = !pending && !outOfStock;

  return (
    <TouchableOpacity
      activeOpacity={0.8}
      onPress={() => onPress(item)}
      style={[
        styles.cardContainer,
        { backgroundColor: colors.surfaceElevated, borderColor: issue ? colors.error : colors.border },
      ]}
    >
      <View style={[styles.imageContainer, { backgroundColor: colors.surface }]}>
        {!!item.thumbnail && (
          <Image
            source={{ uri: item.thumbnail }}
            style={[styles.image, outOfStock && styles.imageDimmed]}
            contentFit="cover"
          />
        )}
      </View>

      <View style={styles.detailsContainer}>
        <View style={styles.topRow}>
          <Text style={[styles.titleText, { color: colors.text }]} numberOfLines={1}>
            {item.name}
          </Text>
          <TouchableOpacity
            onPress={() => onRemove(item)}
            disabled={pending}
            style={styles.deleteButton}
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            accessibilityLabel={`Remove ${item.name} from cart`}
          >
            <Trash2 size={16} color={pending ? colors.textTertiary : colors.error} />
          </TouchableOpacity>
        </View>

        <Text style={[styles.sizeText, { color: colors.textSecondary }]}>Size {item.size}</Text>

        {!!issue && (
          <Text style={[styles.issueText, { color: colors.error }]} numberOfLines={2}>
            {issue}
          </Text>
        )}

        <View style={styles.bottomRow}>
          <Text style={[styles.priceText, { color: outOfStock ? colors.textSecondary : colors.text }]}>
            {formatCurrency(item.price)}
          </Text>

          {outOfStock ? (
            <View style={[styles.outOfStockBadge, { backgroundColor: colors.errorLight }]}>
              <Text style={[styles.outOfStockText, { color: colors.error }]}>Out of stock</Text>
            </View>
          ) : (
            <View style={[styles.quantityContainer, { borderColor: colors.border }]}>
              <TouchableOpacity
                onPress={() => onDecrement(item)}
                disabled={!canDecrement}
                style={styles.quantityButton}
                accessibilityLabel="Decrease quantity"
              >
                <Minus size={14} color={canDecrement ? colors.text : colors.textTertiary} />
              </TouchableOpacity>

              <View style={styles.quantityValue}>
                {pending ? (
                  <ActivityIndicator size="small" color={colors.text} />
                ) : (
                  <Text style={[styles.quantityText, { color: colors.text }]}>{item.quantity}</Text>
                )}
              </View>

              <TouchableOpacity
                onPress={() => onIncrement(item)}
                disabled={!canIncrement}
                style={styles.quantityButton}
                accessibilityLabel="Increase quantity"
              >
                <Plus size={14} color={canIncrement ? colors.text : colors.textTertiary} />
              </TouchableOpacity>
            </View>
          )}
        </View>

        {!outOfStock && !issue && item.quantity >= item.maxQuantity && (
          <Text style={[styles.limitText, { color: colors.textSecondary }]}>
            Maximum quantity reached
          </Text>
        )}
      </View>
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  cardContainer: {
    flexDirection: 'row',
    borderRadius: 12,
    borderWidth: 1,
    padding: 12,
    marginBottom: 16,
  },
  imageContainer: {
    width: 80,
    height: 80,
    borderRadius: 8,
    overflow: 'hidden',
    marginRight: 16,
  },
  image: {
    width: '100%',
    height: '100%',
  },
  imageDimmed: {
    opacity: 0.4,
  },
  detailsContainer: {
    flex: 1,
    justifyContent: 'space-between',
  },
  topRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  titleText: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
    marginRight: 8,
  },
  deleteButton: {
    padding: 4,
  },
  sizeText: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
    marginBottom: 8,
  },
  issueText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginBottom: 8,
  },
  bottomRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  priceText: {
    fontSize: 15,
    fontFamily: 'Inter_700Bold',
  },
  quantityContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 8,
    height: 32,
  },
  quantityButton: {
    width: 32,
    height: 32,
    justifyContent: 'center',
    alignItems: 'center',
  },
  quantityValue: {
    width: 24,
    alignItems: 'center',
    justifyContent: 'center',
  },
  quantityText: {
    textAlign: 'center',
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  outOfStockBadge: {
    paddingHorizontal: 10,
    paddingVertical: 6,
    borderRadius: 6,
  },
  outOfStockText: {
    fontSize: 12,
    fontFamily: 'Inter_600SemiBold',
  },
  limitText: {
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    marginTop: 6,
    textAlign: 'right',
  },
});

export default memo(CartItemCard);
