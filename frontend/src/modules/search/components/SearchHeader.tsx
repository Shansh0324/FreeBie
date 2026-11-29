import React, { forwardRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { Search } from 'lucide-react-native';
import useTheme from '../../../hooks/useTheme';
import { NotificationBell } from '../../../components/shared/Header';

interface SearchHeaderProps {
  searchQuery: string;
  setSearchQuery: (query: string) => void;
  onBackPress: () => void;
  onSubmit: () => void;
}

export const SearchHeader = forwardRef<TextInput, SearchHeaderProps>(
  ({ searchQuery, setSearchQuery, onBackPress, onSubmit }, ref) => {
    const { colors } = useTheme();

    return (
      <View style={styles.headerWrapper}>
        <View style={styles.headerTop}>
          <TouchableOpacity onPress={onBackPress} style={styles.iconButton}>
            <Image source={require('../../../../assets/arrow.png')} style={{ width: 26, height: 26, tintColor: colors.text }} />
          </TouchableOpacity>
          <Text style={[styles.headerTitle, { color: colors.text }]}>Search</Text>
          <NotificationBell style={styles.iconButton} />
        </View>
        
        <View style={[styles.searchBar, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
          <Search size={20} color={colors.textSecondary} style={{ marginRight: 8 }} />
          <TextInput
            ref={ref}
            value={searchQuery}
            onChangeText={setSearchQuery}
            onSubmitEditing={onSubmit}
            placeholder="Search for clothes..."
            placeholderTextColor={colors.inputPlaceholder}
            style={[styles.input, { color: colors.inputText }]}
            returnKeyType="search"
            autoFocus
          />
        </View>
      </View>
    );
  }
);

const styles = StyleSheet.create({
  headerWrapper: {
    paddingHorizontal: 24,
    paddingTop: 22,
    paddingBottom: 10,
  },
  headerTop: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 20,
  },
  headerTitle: {
    fontSize: 24,
    fontFamily: 'Inter_600SemiBold',
  },
  iconButton: {
    padding: 4,
  },
  searchBar: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 48,
    borderRadius: 8,
    paddingHorizontal: 16,
    borderWidth: 1,
  },
  input: {
    flex: 1,
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    height: '100%',
  },
});

export default SearchHeader;
