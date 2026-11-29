import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Search, SlidersHorizontal } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import useTheme from '../../../hooks/useTheme';

interface SearchBarProps {
  onFilterPress?: () => void;
  /** Shows a dot on the filter button when filters are applied */
  filterActive?: boolean;
}

export const SearchBar: React.FC<SearchBarProps> = ({ onFilterPress, filterActive = false }) => {
  const { colors, isDark } = useTheme();
  const router = useRouter();

  return (
    <View style={styles.container}>
      <TouchableOpacity
        activeOpacity={0.9}
        onPress={() => router.push('/search')}
        style={[
          styles.inputContainer,
          {
            backgroundColor: isDark ? '#1C1C1E' : '#F5F5F5',
            borderColor: isDark ? '#2C2C2E' : '#E5E5E5',
          },
        ]}
        accessibilityRole="search"
      >
        <Search size={20} color={colors.textSecondary} style={styles.icon} />
        <Text style={[styles.placeholder, { color: colors.textSecondary }]}>Search for clothes...</Text>
      </TouchableOpacity>

      {onFilterPress && (
        <TouchableOpacity
          activeOpacity={0.7}
          onPress={onFilterPress}
          style={[styles.filterButton, { backgroundColor: colors.text }]}
          accessibilityLabel={filterActive ? 'Filters (applied)' : 'Filters'}
        >
          <SlidersHorizontal size={20} color={colors.background} />
          {filterActive && (
            <View style={[styles.activeDot, { backgroundColor: colors.accent, borderColor: colors.text }]} />
          )}
        </TouchableOpacity>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 20,
    gap: 12,
  },
  inputContainer: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    height: 54,
    borderRadius: 12,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  icon: {
    marginRight: 10,
  },
  placeholder: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  filterButton: {
    width: 54,
    height: 54,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  activeDot: {
    position: 'absolute',
    top: 12,
    right: 12,
    width: 10,
    height: 10,
    borderRadius: 5,
    borderWidth: 2,
  },
});

export default SearchBar;
