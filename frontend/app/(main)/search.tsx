import React, { useState, useRef } from 'react';
import { View, Text, TextInput, TouchableOpacity, FlatList, StyleSheet, ActivityIndicator } from 'react-native';
import { XCircle } from 'lucide-react-native';
import { useRouter } from 'expo-router';

import ScreenWrapper from '../../src/components/layouts/ScreenWrapper';
import useTheme from '../../src/hooks/useTheme';
import { useSearchProducts } from '../../src/hooks/useSearchProducts';
import useDebounce from '../../src/hooks/useDebounce';
import SearchResultItem from '../../src/modules/search/components/SearchResultItem';
import SearchHeader from '../../src/modules/search/components/SearchHeader';
import EmptyState from '../../src/components/ui/EmptyState';
import { useSearchStore } from '../../src/store/useSearchStore';

export default function SearchScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const inputRef = useRef<TextInput>(null);

  const { recentSearches, addSearch, removeSearch, clearSearches } = useSearchStore();

  const [searchQuery, setSearchQuery] = useState('');
  const debouncedQuery = useDebounce(searchQuery, 400);

  const {
    products: results,
    isLoading: isSearching,
    error,
    refetch,
    hasNextPage,
    fetchNextPage,
    isFetchingNextPage,
    isFetchNextPageError,
    totalResults,
  } = useSearchProducts(debouncedQuery);

  const loadMore = () => {
    if (hasNextPage && !isFetchingNextPage && !isFetchNextPageError) {
      fetchNextPage();
    }
  };

  const renderFooter = () => {
    if (isFetchingNextPage) {
      return (
        <View style={styles.footer}>
          <ActivityIndicator size="small" color={colors.text} />
        </View>
      );
    }
    if (isFetchNextPageError) {
      return (
        <TouchableOpacity style={styles.footer} onPress={() => fetchNextPage()}>
          <Text style={[styles.footerText, { color: colors.textSecondary }]}>
            Couldn't load more results. Tap to retry.
          </Text>
        </TouchableOpacity>
      );
    }
    return null;
  };



  const renderContent = () => {
    // Show spinner when query changed but debounce hasn't resolved, or when search is actually in progress
    const activeSearch = isSearching || (searchQuery.trim() !== debouncedQuery.trim() && searchQuery.trim().length > 0);

    if (activeSearch) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color="#000000" />
          <Text style={[styles.loadingText, { color: colors.textSecondary }]}>
            Searching...
          </Text>
        </View>
      );
    }

    if (error && results.length === 0) {
      return (
        <EmptyState
          title="Search Failed"
          description={error instanceof Error ? error.message : "An error occurred"}
          actionTitle="Try Again"
          onActionPress={() => refetch()}
        />
      );
    }

    if (debouncedQuery.trim() && results.length === 0) {
      return (
        <EmptyState
          title="No results found"
          description={`We couldn't find anything matching "${debouncedQuery}"`}
        />
      );
    }

    if (!searchQuery.trim()) {
      return (
        <View style={styles.recentSearchesContainer}>
          <View style={styles.recentHeader}>
            <Text style={[styles.recentTitle, { color: colors.text }]}>Recent Searches</Text>
            {recentSearches.length > 0 && (
              <TouchableOpacity onPress={clearSearches}>
                <Text style={styles.clearAllText}>Clear all</Text>
              </TouchableOpacity>
            )}
          </View>
          {recentSearches.length === 0 ? (
            <Text style={[styles.recentEmpty, { color: colors.textSecondary }]}>
              No recent searches
            </Text>
          ) : (
            recentSearches.map((item, index) => (
              <TouchableOpacity 
                key={index} 
                style={[
                  styles.recentItem, 
                  { 
                    borderBottomWidth: index === recentSearches.length - 1 ? 0 : 1, 
                    borderBottomColor: colors.border 
                  }
                ]}
                onPress={() => {
                  setSearchQuery(item);
                  addSearch(item);
                }}
              >
                <Text style={[styles.recentItemText, { color: colors.textSecondary }]}>{item}</Text>
                <TouchableOpacity onPress={() => removeSearch(item)}>
                  <XCircle size={18} color={colors.textSecondary} strokeWidth={1.5} />
                </TouchableOpacity>
              </TouchableOpacity>
            ))
          )}
        </View>
      );
    }

    return (
      <FlatList
        data={results}
        keyExtractor={(item) => item.productId}
        renderItem={({ item }) => <SearchResultItem product={item as any} />}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        onEndReached={loadMore}
        onEndReachedThreshold={0.5}
        ListHeaderComponent={
          totalResults > 0 ? (
            <Text style={[styles.resultCount, { color: colors.textSecondary }]}>
              {totalResults} {totalResults === 1 ? 'result' : 'results'}
            </Text>
          ) : null
        }
        ListFooterComponent={renderFooter}
      />
    );
  };

  return (
    <ScreenWrapper scrollable={false}>
      <SearchHeader
        ref={inputRef}
        searchQuery={searchQuery}
        setSearchQuery={setSearchQuery}
        onBackPress={() => router.back()}
        onSubmit={() => addSearch(searchQuery)}
      />
      {renderContent()}
    </ScreenWrapper>
  );
}

const styles = StyleSheet.create({
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: 12,
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
  },
  recentSearchesContainer: {
    paddingHorizontal: 24,
    paddingTop: 12,
  },
  recentHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 16,
  },
  recentTitle: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  clearAllText: {
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
    textDecorationLine: 'underline',
    color: '#888',
  },
  recentItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    borderBottomWidth: 1,
  },
  recentItemText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
  },
  recentEmpty: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    marginTop: 8,
  },
  listContent: {
    paddingTop: 16,
    paddingBottom: 24,
  },
  resultCount: {
    marginHorizontal: 24,
    fontSize: 12,
    fontFamily: 'Inter_500Medium',
  },
  footer: {
    paddingVertical: 20,
    alignItems: 'center',
  },
  footerText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
});
