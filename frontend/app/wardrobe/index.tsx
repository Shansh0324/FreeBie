import React, { useMemo, useState, useEffect } from 'react';
import {
  View,
  Text,
  StyleSheet,
  FlatList,
  TouchableOpacity,
  Image,
  ActivityIndicator,
  Alert,
  ScrollView,
  RefreshControl,
} from 'react-native';
import { Plus, Trash2, Shirt, AlertCircle } from 'lucide-react-native';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import useTheme from '@/hooks/useTheme';
import Header from '@/components/shared/Header';
import EmptyState from '@/components/ui/EmptyState';
import { getErrorMessage } from '@/utils/errorHandler';
import { wardrobeService, WardrobeItem } from '@/modules/wardrobe/services/wardrobeService';
import AddClothesModal from '@/modules/wardrobe/components/AddClothesModal';
import WardrobeItemDetailModal from '@/modules/wardrobe/components/WardrobeItemDetailModal';

const ALL = 'All';
const ITEMS_KEY = ['wardrobe', 'items'];
const CATEGORIES_KEY = ['wardrobe', 'categories'];

export default function WardrobeScreen() {
  const { colors } = useTheme();
  const queryClient = useQueryClient();
  const [selectedCategory, setSelectedCategory] = useState(ALL);
  const [isAddModalVisible, setIsAddModalVisible] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [deletingIds, setDeletingIds] = useState<string[]>([]);
  const [isPullRefreshing, setIsPullRefreshing] = useState(false);

  const itemsQuery = useQuery({
    queryKey: ITEMS_KEY,
    queryFn: () => wardrobeService.getWardrobeItems(),
  });

  const categoriesQuery = useQuery({
    queryKey: CATEGORIES_KEY,
    queryFn: () => wardrobeService.getCategories(),
    staleTime: Infinity,
  });

  const items = itemsQuery.data ?? [];
  const categories = categoriesQuery.data ?? [];
  const itemsError = useMemo(() => (itemsQuery.error ? getErrorMessage(itemsQuery.error) : ''), [itemsQuery.error]);

  // Only offer filters for categories that are actually in the wardrobe, in the server's order
  const filterOptions = useMemo(() => {
    const used = new Set(items.map(item => item.category));
    const ordered = categories.filter(cat => used.has(cat));
    const extra = [...used].filter(cat => !categories.includes(cat));
    return [ALL, ...ordered, ...extra];
  }, [items, categories]);

  useEffect(() => {
    if (selectedCategory !== ALL && !filterOptions.includes(selectedCategory)) {
      setSelectedCategory(ALL);
    }
  }, [filterOptions, selectedCategory]);

  const filteredItems = selectedCategory === ALL ? items : items.filter(item => item.category === selectedCategory);
  const selectedItem = selectedId ? items.find(item => item.id === selectedId) ?? null : null;

  const setItems = (updater: (prev: WardrobeItem[]) => WardrobeItem[]) => {
    queryClient.setQueryData<WardrobeItem[]>(ITEMS_KEY, (prev) => updater(prev ?? []));
  };

  const onRefresh = async () => {
    setIsPullRefreshing(true);
    try {
      await Promise.all([
        itemsQuery.refetch(),
        categoriesQuery.isError || !categoriesQuery.data ? categoriesQuery.refetch() : Promise.resolve(),
      ]);
    } finally {
      setIsPullRefreshing(false);
    }
  };

  const openAddModal = async () => {
    if (categories.length > 0) {
      setIsAddModalVisible(true);
      return;
    }
    // Categories come from the server; they are needed to add an item
    const result = await categoriesQuery.refetch();
    if (result.data && result.data.length > 0) {
      setIsAddModalVisible(true);
    } else {
      Alert.alert("Couldn't load categories", result.error ? getErrorMessage(result.error) : 'Please try again.');
    }
  };

  const confirmDelete = (item: WardrobeItem) => {
    Alert.alert('Delete item?', 'This item will be removed from your wardrobe.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setDeletingIds(prev => [...prev, item.id]);
          try {
            await wardrobeService.deleteWardrobeItem(item.id);
            setItems(prev => prev.filter(i => i.id !== item.id));
          } catch (error) {
            Alert.alert("Couldn't delete item", getErrorMessage(error));
          } finally {
            setDeletingIds(prev => prev.filter(id => id !== item.id));
          }
        },
      },
    ]);
  };

  const renderItem = ({ item }: { item: WardrobeItem }) => {
    const isDeleting = deletingIds.includes(item.id);
    const subtitle = [item.name ? item.category : null, item.brand, item.color].filter(Boolean).join(' • ');
    return (
      <TouchableOpacity
        style={[styles.itemCard, { backgroundColor: colors.surface, borderColor: colors.border, opacity: isDeleting ? 0.5 : 1 }]}
        onPress={() => setSelectedId(item.id)}
        activeOpacity={0.8}
        disabled={isDeleting}
      >
        <Image source={{ uri: item.imageUrl }} style={[styles.itemImage, { backgroundColor: colors.skeleton }]} />
        <View style={styles.itemInfo}>
          <Text style={[styles.itemTitle, { color: colors.text }]} numberOfLines={1}>{item.name || item.category}</Text>
          {!!subtitle && (
            <Text style={[styles.itemSubtext, { color: colors.textSecondary }]} numberOfLines={1}>{subtitle}</Text>
          )}
        </View>
        <TouchableOpacity
          style={[styles.deleteButton, { backgroundColor: colors.background }]}
          onPress={() => confirmDelete(item)}
          disabled={isDeleting}
          hitSlop={6}
          accessibilityLabel="Delete item"
        >
          {isDeleting ? <ActivityIndicator size="small" color={colors.error} /> : <Trash2 size={18} color={colors.error} />}
        </TouchableOpacity>
      </TouchableOpacity>
    );
  };

  const renderContent = () => {
    if (itemsQuery.isLoading) {
      return (
        <View style={styles.centerContainer}>
          <ActivityIndicator size="large" color={colors.text} />
        </View>
      );
    }

    if (itemsQuery.isError && !itemsQuery.data) {
      return (
        <View style={styles.centerContainer}>
          <AlertCircle size={44} color={colors.error} />
          <Text style={[styles.emptyTitle, { color: colors.text, marginTop: 16 }]}>Couldn't load your wardrobe</Text>
          <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>{itemsError}</Text>
          <TouchableOpacity
            style={[styles.solidButton, { backgroundColor: colors.text }]}
            onPress={() => itemsQuery.refetch()}
            disabled={itemsQuery.isFetching}
          >
            {itemsQuery.isFetching
              ? <ActivityIndicator color={colors.background} />
              : <Text style={[styles.solidButtonText, { color: colors.background }]}>Try again</Text>}
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <FlatList
        data={filteredItems}
        keyExtractor={(item) => item.id}
        renderItem={renderItem}
        numColumns={2}
        contentContainerStyle={[styles.listContainer, filteredItems.length === 0 && { flexGrow: 1 }]}
        columnWrapperStyle={filteredItems.length > 0 ? styles.row : undefined}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isPullRefreshing} onRefresh={onRefresh} tintColor={colors.text} colors={[colors.text]} />
        }
        ListEmptyComponent={
          items.length === 0 ? (
            <View style={styles.centerContainer}>
              <EmptyState
                icon={<Shirt size={56} color={colors.textTertiary} />}
                title="Your wardrobe is empty"
                description="Add photos of your clothes so Tailo can style outfits around what you own."
              />
              <TouchableOpacity
                style={[styles.outlineButton, { borderColor: colors.text, marginBottom: 40 }]}
                onPress={openAddModal}
                disabled={categoriesQuery.isFetching}
              >
                <Plus size={20} color={colors.text} />
                <Text style={[styles.outlineButtonText, { color: colors.text }]}>Add First Item</Text>
              </TouchableOpacity>
            </View>
          ) : (
            <View style={styles.centerContainer}>
              <Text style={[styles.emptySubtitle, { color: colors.textSecondary }]}>No items in this category.</Text>
            </View>
          )
        }
      />
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="My Wardrobe" />
      <View style={[styles.headerSeparator, { backgroundColor: colors.border }]} />

      {items.length > 0 && (
        <View style={styles.categoriesContainer}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.categoriesScroll}>
            {filterOptions.map(cat => {
              const selected = selectedCategory === cat;
              const count = cat === ALL ? items.length : items.filter(i => i.category === cat).length;
              return (
                <TouchableOpacity
                  key={cat}
                  style={[
                    styles.categoryPill,
                    { backgroundColor: selected ? colors.text : colors.surface, borderColor: selected ? colors.text : colors.border },
                  ]}
                  onPress={() => setSelectedCategory(cat)}
                >
                  <Text style={{ color: selected ? colors.background : colors.text, fontWeight: '500' }}>
                    {`${cat} (${count})`}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>
      )}

      {renderContent()}

      {items.length > 0 && (
        <TouchableOpacity
          style={[styles.fab, { backgroundColor: colors.text }]}
          onPress={openAddModal}
          activeOpacity={0.8}
          disabled={categoriesQuery.isFetching && categories.length === 0}
          accessibilityLabel="Add clothing item"
        >
          <Plus size={24} color={colors.background} />
        </TouchableOpacity>
      )}

      <AddClothesModal
        visible={isAddModalVisible}
        categories={categories}
        initialCategory={selectedCategory !== ALL ? selectedCategory : undefined}
        onClose={() => setIsAddModalVisible(false)}
        onCreated={(item) => setItems(prev => [item, ...prev.filter(i => i.id !== item.id)])}
      />

      {selectedItem && (
        <WardrobeItemDetailModal
          visible={!!selectedItem}
          item={selectedItem}
          categories={categories}
          onClose={() => setSelectedId(null)}
          onUpdated={(updated) => setItems(prev => prev.map(i => (i.id === updated.id ? updated : i)))}
          onDeleted={(id) => {
            setSelectedId(null);
            setItems(prev => prev.filter(i => i.id !== id));
          }}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  centerContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 20,
  },
  listContainer: {
    padding: 16,
    paddingBottom: 100, // space for FAB
  },
  row: {
    justifyContent: 'space-between',
    marginBottom: 16,
  },
  itemCard: {
    width: '48%',
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
  },
  itemImage: {
    width: '100%',
    aspectRatio: 4 / 5,
  },
  itemInfo: {
    padding: 12,
  },
  itemTitle: {
    fontSize: 14,
    fontWeight: '600',
    marginBottom: 4,
  },
  itemSubtext: {
    fontSize: 12,
  },
  deleteButton: {
    position: 'absolute',
    top: 8,
    right: 8,
    width: 34,
    height: 34,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 17,
  },
  emptyTitle: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  emptySubtitle: {
    fontSize: 14,
    textAlign: 'center',
    marginBottom: 24,
    lineHeight: 20,
  },
  solidButton: {
    paddingVertical: 12,
    paddingHorizontal: 28,
    borderRadius: 24,
    minWidth: 140,
    alignItems: 'center',
  },
  solidButtonText: {
    fontWeight: '600',
    fontSize: 16,
  },
  outlineButton: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 24,
    borderWidth: 1,
  },
  outlineButtonText: {
    fontWeight: '600',
    fontSize: 16,
    marginLeft: 8,
  },
  fab: {
    position: 'absolute',
    bottom: 30,
    right: 24,
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.2,
    shadowRadius: 8,
    elevation: 6,
  },
  headerSeparator: {
    height: 1,
    width: '90%',
    alignSelf: 'center',
    marginBottom: 8,
  },
  categoriesContainer: {
    paddingVertical: 12,
  },
  categoriesScroll: {
    paddingHorizontal: 16,
  },
  categoryPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 10,
  },
});
