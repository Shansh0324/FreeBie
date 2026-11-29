import React, { useCallback, useRef, useState } from 'react';
import {
  View,
  Text,
  FlatList,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  RefreshControl,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../../src/components/shared/Header';
import EmptyState from '../../src/components/ui/EmptyState';
import useTheme from '../../src/hooks/useTheme';
import addressService from '../../src/api/services/address.service';
import { IAddress } from '../../src/types/commerce.types';
import { getErrorMessage } from '../../src/utils/errorHandler';

const MAX_ADDRESSES = 10;

const sortAddresses = (list: IAddress[]) =>
  [...list].sort((a, b) => Number(b.isDefault) - Number(a.isDefault));

const formatAddress = (a: Pick<IAddress, 'line1' | 'line2' | 'landmark' | 'city' | 'state' | 'postalCode'>) =>
  [a.line1, a.line2, a.landmark ? `Near ${a.landmark}` : '', `${a.city}, ${a.state} ${a.postalCode}`]
    .filter(Boolean)
    .join(', ');

export default function AddressesScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();

  const [addresses, setAddresses] = useState<IAddress[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);
  const hasLoadedRef = useRef(false);

  const load = useCallback(async (mode: 'initial' | 'refresh' | 'silent') => {
    if (mode === 'initial') setIsLoading(true);
    if (mode === 'refresh') setIsRefreshing(true);
    try {
      const list = await addressService.list();
      setAddresses(sortAddresses(list));
      setError(null);
      hasLoadedRef.current = true;
    } catch (err) {
      const message = getErrorMessage(err);
      // Keep showing the list we have; only replace the screen with an error on first load
      if (!hasLoadedRef.current) setError(message);
      else if (mode === 'refresh') Alert.alert('Could not refresh', message);
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      load(hasLoadedRef.current ? 'silent' : 'initial');
    }, [load])
  );

  const handleSetDefault = async (address: IAddress) => {
    if (busyId || address.isDefault) return;
    setBusyId(address._id);
    try {
      await addressService.setDefault(address._id);
      setAddresses((prev) =>
        sortAddresses(prev.map((a) => ({ ...a, isDefault: a._id === address._id })))
      );
    } catch (err) {
      Alert.alert('Could not set default', getErrorMessage(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleDelete = (address: IAddress) => {
    if (busyId) return;
    Alert.alert(
      'Delete address?',
      address.isDefault
        ? `${address.label} address for ${address.fullName} is your default. Another address will become the default.`
        : `${address.label} address for ${address.fullName} will be removed.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setBusyId(address._id);
            try {
              await addressService.remove(address._id);
              // The server may promote another address to default, so reload the list
              await load('silent');
            } catch (err) {
              Alert.alert('Could not delete address', getErrorMessage(err));
            } finally {
              setBusyId(null);
            }
          },
        },
      ]
    );
  };

  const handleAdd = () => {
    if (addresses.length >= MAX_ADDRESSES) {
      Alert.alert('Address limit reached', `You can save up to ${MAX_ADDRESSES} addresses. Delete one to add another.`);
      return;
    }
    router.push('/addresses/form');
  };

  const renderItem = ({ item }: { item: IAddress }) => {
    const isBusy = busyId === item._id;
    return (
      <View
        style={[
          styles.card,
          { borderColor: item.isDefault ? colors.text : colors.border, backgroundColor: colors.background },
        ]}
      >
        <View style={styles.cardHeader}>
          <View style={styles.labelRow}>
            <View style={[styles.labelChip, { backgroundColor: colors.surface }]}>
              <Text style={[styles.labelChipText, { color: colors.text }]}>{item.label}</Text>
            </View>
            {item.isDefault && (
              <View style={[styles.labelChip, { backgroundColor: colors.text }]}>
                <Text style={[styles.labelChipText, { color: colors.background }]}>Default</Text>
              </View>
            )}
          </View>
          {isBusy && <ActivityIndicator size="small" color={colors.text} />}
        </View>

        <Text style={[styles.name, { color: colors.text }]}>{item.fullName}</Text>
        <Text style={[styles.phone, { color: colors.textSecondary }]}>{item.phone}</Text>
        <Text style={[styles.addressText, { color: colors.textSecondary }]}>{formatAddress(item)}</Text>

        <View style={[styles.actions, { borderTopColor: colors.border }]}>
          {!item.isDefault && (
            <TouchableOpacity
              onPress={() => handleSetDefault(item)}
              disabled={!!busyId}
              style={[styles.actionButton, busyId ? styles.dimmed : null]}
              hitSlop={6}
            >
              <Ionicons name="checkmark-circle-outline" size={18} color={colors.text} />
              <Text style={[styles.actionText, { color: colors.text }]}>Set as default</Text>
            </TouchableOpacity>
          )}
          <View style={styles.flex} />
          <TouchableOpacity
            onPress={() => router.push({ pathname: '/addresses/form', params: { id: item._id } })}
            disabled={!!busyId}
            style={[styles.actionButton, busyId ? styles.dimmed : null]}
            hitSlop={6}
          >
            <Ionicons name="create-outline" size={18} color={colors.text} />
            <Text style={[styles.actionText, { color: colors.text }]}>Edit</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => handleDelete(item)}
            disabled={!!busyId}
            style={[styles.actionButton, styles.actionButtonSpaced, busyId ? styles.dimmed : null]}
            hitSlop={6}
          >
            <Ionicons name="trash-outline" size={18} color={colors.error} />
            <Text style={[styles.actionText, { color: colors.error }]}>Delete</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const renderBody = () => {
    if (isLoading) {
      return <ActivityIndicator size="large" color={colors.text} style={styles.loader} />;
    }
    if (error) {
      return (
        <EmptyState
          icon={<Ionicons name="cloud-offline-outline" size={64} color={colors.textTertiary} />}
          title="Couldn't load addresses"
          description={error}
          actionTitle="Try again"
          onActionPress={() => load('initial')}
        />
      );
    }
    return (
      <FlatList
        data={addresses}
        keyExtractor={(item) => item._id}
        renderItem={renderItem}
        contentContainerStyle={[
          styles.listContent,
          addresses.length === 0 ? styles.listEmpty : null,
          { paddingBottom: insets.bottom + 110 },
        ]}
        showsVerticalScrollIndicator={false}
        refreshControl={
          <RefreshControl refreshing={isRefreshing} onRefresh={() => load('refresh')} tintColor={colors.text} />
        }
        ListHeaderComponent={
          addresses.length > 0 ? (
            <Text style={[styles.countText, { color: colors.textSecondary }]}>
              {addresses.length} of {MAX_ADDRESSES} addresses saved
            </Text>
          ) : null
        }
        ListEmptyComponent={
          <EmptyState
            icon={<Ionicons name="location-outline" size={64} color={colors.textTertiary} />}
            title="No saved addresses"
            description="Add a delivery address to use at checkout."
          />
        }
      />
    );
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Address Book" />
      {renderBody()}

      {!isLoading && !error && (
        <View
          style={[
            styles.footer,
            { paddingBottom: insets.bottom + 16, backgroundColor: colors.background, borderTopColor: colors.border },
          ]}
        >
          <TouchableOpacity
            onPress={handleAdd}
            activeOpacity={0.85}
            style={[styles.addButton, { backgroundColor: colors.text }]}
          >
            <Ionicons name="add" size={20} color={colors.background} />
            <Text style={[styles.addButtonText, { color: colors.background }]}>Add new address</Text>
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  loader: { marginTop: 60 },
  listContent: { paddingHorizontal: 20, paddingTop: 4 },
  listEmpty: { flexGrow: 1, justifyContent: 'center' },
  countText: { fontSize: 13, fontFamily: 'Inter_400Regular', marginBottom: 12 },
  card: { borderWidth: 1, borderRadius: 12, padding: 16, marginBottom: 14 },
  cardHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 },
  labelRow: { flexDirection: 'row', gap: 8 },
  labelChip: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 6 },
  labelChipText: { fontSize: 12, fontFamily: 'Inter_600SemiBold' },
  name: { fontSize: 16, fontFamily: 'Inter_600SemiBold' },
  phone: { fontSize: 14, fontFamily: 'Inter_400Regular', marginTop: 2 },
  addressText: { fontSize: 14, fontFamily: 'Inter_400Regular', lineHeight: 20, marginTop: 6 },
  actions: {
    flexDirection: 'row',
    alignItems: 'center',
    borderTopWidth: StyleSheet.hairlineWidth,
    marginTop: 14,
    paddingTop: 12,
  },
  actionButton: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  actionButtonSpaced: { marginLeft: 18 },
  actionText: { fontSize: 14, fontFamily: 'Inter_500Medium' },
  dimmed: { opacity: 0.5 },
  footer: {
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: 0,
    paddingHorizontal: 20,
    paddingTop: 12,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  addButton: {
    height: 52,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
  },
  addButtonText: { fontSize: 16, fontFamily: 'Inter_500Medium' },
});
