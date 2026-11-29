import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Modal,
  ScrollView,
  TextInput,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { X } from 'lucide-react-native';
import useTheme from '../../../hooks/useTheme';
import { useProductCategories, useProductColors } from './CategorySlider';

export interface ProductFilterValues {
  sortBy?: string;
  order?: 'asc' | 'desc';
  minPrice?: number;
  maxPrice?: number;
  color?: string;
  /** Category name from GET /products/categories */
  category?: string;
}

interface FilterModalProps {
  visible: boolean;
  /** Filters currently applied; the form starts from these each time it opens */
  value: ProductFilterValues;
  onClose: () => void;
  onApply: (filters: ProductFilterValues) => void;
}

/** Sort options map onto the backend's sortBy/order. "Relevance" is the server default (trending). */
const SORT_OPTIONS: { key: string; label: string; sortBy?: string; order?: 'asc' | 'desc' }[] = [
  { key: 'relevance', label: 'Relevance' },
  { key: 'newest', label: 'Newest', sortBy: 'createdAt', order: 'desc' },
  { key: 'price_asc', label: 'Price: Low - High', sortBy: 'finalPrice', order: 'asc' },
  { key: 'price_desc', label: 'Price: High - Low', sortBy: 'finalPrice', order: 'desc' },
  { key: 'rating', label: 'Top rated', sortBy: 'rating', order: 'desc' },
  { key: 'reviews', label: 'Most reviewed', sortBy: 'totalReviews', order: 'desc' },
];

const sortKeyFor = (value: ProductFilterValues) =>
  SORT_OPTIONS.find((o) => o.sortBy === value.sortBy && o.order === value.order)?.key ?? 'relevance';

const parsePrice = (text: string): number | undefined => {
  const digits = text.replace(/[^0-9]/g, '');
  return digits ? Number(digits) : undefined;
};

export const FilterModal: React.FC<FilterModalProps> = ({ visible, value, onClose, onApply }) => {
  const { colors, isDark } = useTheme();

  const [sortKey, setSortKey] = useState('relevance');
  const [minText, setMinText] = useState('');
  const [maxText, setMaxText] = useState('');
  const [colour, setColour] = useState<string | undefined>(undefined);
  const [category, setCategory] = useState<string | undefined>(undefined);
  const { data: colourOptions = [] } = useProductColors();
  const { data: categoryOptions = [] } = useProductCategories();

  // Start from the applied filters every time the sheet opens, so closing without applying discards edits
  useEffect(() => {
    if (!visible) return;
    setSortKey(sortKeyFor(value));
    setMinText(value.minPrice !== undefined ? String(value.minPrice) : '');
    setMaxText(value.maxPrice !== undefined ? String(value.maxPrice) : '');
    setColour(value.color);
    setCategory(value.category);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const minPrice = parsePrice(minText);
  const maxPrice = parsePrice(maxText);
  const priceError =
    minPrice !== undefined && maxPrice !== undefined && minPrice > maxPrice
      ? 'Minimum price must be less than maximum price.'
      : null;

  const handleApply = () => {
    if (priceError) return;
    const sort = SORT_OPTIONS.find((o) => o.key === sortKey);
    onApply({
      sortBy: sort?.sortBy,
      order: sort?.order,
      minPrice: minPrice && minPrice > 0 ? minPrice : undefined,
      maxPrice,
      color: colour,
      category,
    });
    onClose();
  };

  const handleReset = () => {
    setSortKey('relevance');
    setMinText('');
    setMaxText('');
    setColour(undefined);
    setCategory(undefined);
  };

  const chipBorder = isDark ? '#2C2C2E' : '#E5E5E5';

  const renderChip = (key: string, label: string, active: boolean, onPress: () => void) => (
    <TouchableOpacity
      key={key}
      onPress={onPress}
      style={[
        styles.chip,
        { borderColor: active ? colors.text : chipBorder, backgroundColor: active ? colors.text : 'transparent' },
      ]}
      accessibilityRole="button"
      accessibilityState={{ selected: active }}
    >
      <Text style={[styles.chipText, { color: active ? colors.background : colors.text }]}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <Modal visible={visible} transparent animationType="slide" onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.overlay}>
        <TouchableOpacity style={styles.backdrop} activeOpacity={1} onPress={onClose} />
        <View style={[styles.content, { backgroundColor: colors.background }]}>
          <View style={[styles.dragHandle, { backgroundColor: colors.border }]} />

          <View style={styles.header}>
            <Text style={[styles.title, { color: colors.text }]}>Filters</Text>
            <TouchableOpacity onPress={onClose} style={styles.closeButton} accessibilityLabel="Close filters">
              <X size={20} color={colors.text} />
            </TouchableOpacity>
          </View>

          <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />

          <ScrollView style={styles.body} showsVerticalScrollIndicator={false} keyboardShouldPersistTaps="handled">
            <Text style={[styles.sectionTitle, { color: colors.text }]}>Sort By</Text>
            <View style={styles.chipWrap}>
              {SORT_OPTIONS.map((o) => renderChip(o.key, o.label, sortKey === o.key, () => setSortKey(o.key)))}
            </View>

            <View style={[styles.sectionSeparator, { backgroundColor: colors.border }]} />

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Price (₹)</Text>
            <View style={styles.priceRow}>
              <View style={[styles.priceInputWrap, { borderColor: priceError ? colors.error : chipBorder }]}>
                <Text style={[styles.pricePrefix, { color: colors.textSecondary }]}>Min</Text>
                <TextInput
                  value={minText}
                  onChangeText={(t) => setMinText(t.replace(/[^0-9]/g, ''))}
                  placeholder="0"
                  placeholderTextColor={colors.inputPlaceholder}
                  keyboardType="number-pad"
                  maxLength={7}
                  style={[styles.priceInput, { color: colors.text }]}
                />
              </View>
              <Text style={[styles.priceDash, { color: colors.textSecondary }]}>–</Text>
              <View style={[styles.priceInputWrap, { borderColor: priceError ? colors.error : chipBorder }]}>
                <Text style={[styles.pricePrefix, { color: colors.textSecondary }]}>Max</Text>
                <TextInput
                  value={maxText}
                  onChangeText={(t) => setMaxText(t.replace(/[^0-9]/g, ''))}
                  placeholder="Any"
                  placeholderTextColor={colors.inputPlaceholder}
                  keyboardType="number-pad"
                  maxLength={7}
                  style={[styles.priceInput, { color: colors.text }]}
                />
              </View>
            </View>
            {!!priceError && <Text style={[styles.errorText, { color: colors.error }]}>{priceError}</Text>}

            <View style={[styles.sectionSeparator, { backgroundColor: colors.border }]} />

            <Text style={[styles.sectionTitle, { color: colors.text }]}>Colour</Text>
            <View style={styles.chipWrap}>
              {renderChip('any', 'Any', !colour, () => setColour(undefined))}
              {colourOptions.map(({ name }) =>
                renderChip(name, name.charAt(0).toUpperCase() + name.slice(1), colour?.toLowerCase() === name.toLowerCase(), () => setColour(name))
              )}
            </View>

            {/* Only worth showing once the catalogue has more than one category */}
            {categoryOptions.length > 1 && (
              <>
                <View style={[styles.sectionSeparator, { backgroundColor: colors.border }]} />
                <Text style={[styles.sectionTitle, { color: colors.text }]}>Category</Text>
                <View style={styles.chipWrap}>
                  {renderChip('all-categories', 'All', !category, () => setCategory(undefined))}
                  {categoryOptions.map(({ name }) =>
                    renderChip(name, name.replace(/_/g, ' '), category === name, () => setCategory(name))
                  )}
                </View>
              </>
            )}

            <View style={styles.bodyBottomSpace} />
          </ScrollView>

          <View style={styles.footer}>
            <TouchableOpacity
              style={[styles.resetButton, { borderColor: colors.text }]}
              onPress={handleReset}
              activeOpacity={0.8}
            >
              <Text style={[styles.resetButtonText, { color: colors.text }]}>Reset</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.applyButton, { backgroundColor: priceError ? colors.border : colors.text }]}
              onPress={handleApply}
              disabled={!!priceError}
              activeOpacity={0.8}
            >
              <Text style={[styles.applyButtonText, { color: priceError ? colors.textSecondary : colors.background }]}>
                Apply Filters
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
};

const styles = StyleSheet.create({
  overlay: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.4)',
  },
  backdrop: {
    flex: 1,
  },
  content: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    maxHeight: '85%',
  },
  dragHandle: {
    width: 40,
    height: 4,
    borderRadius: 2,
    alignSelf: 'center',
    marginTop: 12,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  headerSeparator: {
    width: '90%',
    height: 1,
    alignSelf: 'center',
  },
  title: {
    fontSize: 20,
    fontFamily: 'Inter_600SemiBold',
  },
  closeButton: {
    padding: 4,
  },
  body: {
    paddingHorizontal: 24,
    paddingTop: 24,
  },
  bodyBottomSpace: {
    height: 16,
  },
  sectionTitle: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
    marginBottom: 14,
  },
  chipWrap: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  chip: {
    paddingHorizontal: 14,
    paddingVertical: 9,
    borderRadius: 8,
    borderWidth: 1,
  },
  chipText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
  sectionSeparator: {
    height: 1,
    marginVertical: 24,
  },
  priceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  priceInputWrap: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    height: 46,
  },
  pricePrefix: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginRight: 8,
  },
  priceInput: {
    flex: 1,
    fontSize: 15,
    fontFamily: 'Inter_500Medium',
    height: '100%',
  },
  priceDash: {
    fontSize: 16,
  },
  errorText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    marginTop: 8,
  },
  footer: {
    flexDirection: 'row',
    gap: 12,
    padding: 24,
    paddingTop: 12,
    paddingBottom: 36,
  },
  resetButton: {
    flex: 1,
    height: 54,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  resetButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  applyButton: {
    flex: 2,
    height: 54,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
  },
  applyButtonText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
});

export default FilterModal;
