import React from 'react';
import { ScrollView, Text, TouchableOpacity, StyleSheet, View, ActivityIndicator } from 'react-native';
import { Feather } from '@expo/vector-icons';
import { useQuery } from '@tanstack/react-query';
import useTheme from '../../../hooks/useTheme';
import productService from '../../../api/services/product.service';

interface CategorySliderProps {
  /** Selected colour name, or undefined for all colours */
  selectedColor?: string;
  onSelectColor: (color: string | undefined) => void;
}

export const useProductCategories = () =>
  useQuery({
    queryKey: ['products', 'categories'],
    queryFn: async () => (await productService.getCategories()).data ?? [],
    staleTime: 1000 * 60 * 10,
  });

export const useProductColors = () =>
  useQuery({
    queryKey: ['products', 'colors'],
    queryFn: async () => (await productService.getColors()).data ?? [],
    staleTime: 1000 * 60 * 10,
  });

/**
 * Home screen filter chips: "All" plus every colour the catalogue currently has.
 */
export const CategorySlider: React.FC<CategorySliderProps> = ({ selectedColor, onSelectColor }) => {
  const { colors, isDark } = useTheme();
  const { data: productColors = [], isPending, isError, refetch, isFetching } = useProductColors();

  const chips: { key: string; label: string; value: string | undefined }[] = [
    { key: '__all__', label: 'All', value: undefined },
    ...productColors.map((c) => ({ key: c.name.toLowerCase(), label: c.name, value: c.name })),
  ];

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.container}>
      {chips.map(({ key, label, value }) => {
        const isSelected = (selectedColor?.toLowerCase() ?? undefined) === value?.toLowerCase();
        return (
          <TouchableOpacity
            key={key}
            activeOpacity={0.7}
            onPress={() => onSelectColor(value)}
            style={[
              styles.chip,
              {
                backgroundColor: isSelected ? colors.text : 'transparent',
                borderColor: isSelected ? colors.text : isDark ? '#2C2C2E' : '#E5E5E5',
              },
            ]}
            accessibilityRole="button"
            accessibilityState={{ selected: isSelected }}
          >
            <Text
              style={[
                styles.chipText,
                {
                  color: isSelected ? colors.textInverse : colors.textSecondary,
                  fontFamily: isSelected ? 'Inter_600SemiBold' : 'Inter_400Regular',
                },
              ]}
            >
              {label}
            </Text>
          </TouchableOpacity>
        );
      })}

      {isPending && (
        <View style={styles.statusChip}>
          <ActivityIndicator size="small" color={colors.textSecondary} />
        </View>
      )}

      {isError && !isPending && (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={() => refetch()}
          disabled={isFetching}
          style={[styles.chip, styles.retryChip, { borderColor: isDark ? '#2C2C2E' : '#E5E5E5' }]}
          accessibilityLabel="Retry loading colours"
        >
          {isFetching ? (
            <ActivityIndicator size="small" color={colors.textSecondary} />
          ) : (
            <>
              <Feather name="refresh-cw" size={14} color={colors.textSecondary} />
              <Text style={[styles.chipText, { color: colors.textSecondary, fontFamily: 'Inter_400Regular' }]}>
                Colours
              </Text>
            </>
          )}
        </TouchableOpacity>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: 12,
    gap: 12,
  },
  chip: {
    paddingHorizontal: 20,
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  chipText: {
    fontSize: 14,
    textTransform: 'capitalize',
  },
  statusChip: {
    paddingHorizontal: 12,
    justifyContent: 'center',
  },
  retryChip: {
    flexDirection: 'row',
    gap: 6,
  },
});

export default CategorySlider;
