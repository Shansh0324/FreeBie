import React, { useState, useEffect, useMemo } from 'react';
import {
  View,
  Text,
  TextInput,
  TouchableOpacity,
  FlatList,
  StyleSheet,
  SafeAreaView,
  Platform,
  RefreshControl,
} from 'react-native';
import { StatusBar } from 'expo-status-bar';
import { Search, X, MessageSquare, AlertCircle } from 'lucide-react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import { isToday, isYesterday, parseISO, format } from 'date-fns';

import client from '../src/api/axios/client';
import { ENDPOINTS } from '../src/api/endpoints';
import useTheme from '../src/hooks/useTheme';
import EmptyState from '../src/components/ui/EmptyState';
import { getErrorMessage } from '../src/utils/errorHandler';

type ConversationSummary = {
  _id: string;
  title: string;
  last_message_at?: string;
  createdAt?: string;
};

function formatChatDate(dateString?: string) {
  if (!dateString) return '';
  try {
    const date = parseISO(dateString);
    if (isToday(date)) return 'Today';
    if (isYesterday(date)) return 'Yesterday';
    return format(date, 'MMM d');
  } catch {
    return '';
  }
}

export default function SearchChatsScreen() {
  const router = useRouter();
  const { colors, isDark } = useTheme();
  const [searchText, setSearchText] = useState('');
  const [debouncedSearchText, setDebouncedSearchText] = useState('');

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedSearchText(searchText.trim());
    }, 400);
    return () => clearTimeout(handler);
  }, [searchText]);

  const {
    data: conversations = [],
    isLoading,
    isError,
    error,
    refetch,
    isRefetching,
  } = useQuery({
    queryKey: ['conversations', 'search', debouncedSearchText],
    queryFn: async (): Promise<ConversationSummary[]> => {
      const res = await client.get(ENDPOINTS.CHAT.CONVERSATIONS({ limit: 50, search: debouncedSearchText || undefined }));
      return res.data?.data ?? [];
    },
  });

  const errorMessage = useMemo(() => (error ? getErrorMessage(error) : ''), [error]);

  const openConversation = (id: string) => {
    // requestId makes the chat screen reload even if this conversation was opened before
    router.dismissTo({ pathname: '/chat', params: { conversationId: id, requestId: String(Date.now()) } });
  };

  const renderItem = ({ item }: { item: ConversationSummary }) => (
    <TouchableOpacity style={styles.chatItem} onPress={() => openConversation(item._id)} activeOpacity={0.7}>
      <Text style={[styles.chatTitle, { color: colors.text }]} numberOfLines={1}>{item.title}</Text>
      <Text style={[styles.chatDate, { color: colors.textSecondary }]}>{formatChatDate(item.last_message_at || item.createdAt)}</Text>
    </TouchableOpacity>
  );

  const renderBody = () => {
    if (isLoading) {
      return (
        <View style={styles.skeletonContainer}>
          {[1, 2, 3, 4, 5, 6].map(i => <View key={i} style={[styles.skeletonBar, { backgroundColor: colors.skeleton }]} />)}
        </View>
      );
    }

    if (isError && conversations.length === 0) {
      return (
        <View style={styles.errorContainer}>
          <AlertCircle size={40} color={colors.error} />
          <Text style={[styles.errorTitle, { color: colors.text }]}>Couldn't load your chats</Text>
          <Text style={[styles.errorMessage, { color: colors.textSecondary }]}>{errorMessage}</Text>
          <TouchableOpacity style={[styles.retryButton, { backgroundColor: colors.text }]} onPress={() => refetch()}>
            <Text style={[styles.retryText, { color: colors.background }]}>Try again</Text>
          </TouchableOpacity>
        </View>
      );
    }

    return (
      <FlatList
        data={conversations}
        keyExtractor={item => item._id}
        renderItem={renderItem}
        contentContainerStyle={[styles.listContent, conversations.length === 0 && { flexGrow: 1 }]}
        showsVerticalScrollIndicator={false}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
        refreshControl={
          <RefreshControl refreshing={isRefetching} onRefresh={refetch} tintColor={colors.text} colors={[colors.text]} />
        }
        ListEmptyComponent={
          debouncedSearchText ? (
            <EmptyState
              icon={<Search size={56} color={colors.textTertiary} />}
              title="No matching chats"
              description={`No chat titles match "${debouncedSearchText}".`}
            />
          ) : (
            <EmptyState
              icon={<MessageSquare size={56} color={colors.textTertiary} />}
              title="No chats yet"
              description="Your conversations with Tailo will appear here."
            />
          )
        }
      />
    );
  };

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <StatusBar style={isDark ? 'light' : 'dark'} />
      <View style={styles.header}>
        <View style={{ width: 40 }} />
        <Text style={[styles.headerTitle, { color: colors.text }]}>Search chats</Text>
        <TouchableOpacity onPress={() => router.back()} style={styles.closeBtn}>
          <X size={24} color={colors.text} strokeWidth={1.5} />
        </TouchableOpacity>
      </View>

      <View style={[styles.searchContainer, { backgroundColor: colors.inputBackground, borderColor: colors.border }]}>
        <Search size={22} color={colors.text} strokeWidth={2} />
        <TextInput
          style={[styles.searchInput, { color: colors.inputText }]}
          placeholder="Search for chats"
          placeholderTextColor={colors.inputPlaceholder}
          value={searchText}
          onChangeText={setSearchText}
          autoFocus
          returnKeyType="search"
          maxLength={100}
          selectionColor={colors.text}
        />
        {searchText.length > 0 && (
          <TouchableOpacity onPress={() => setSearchText('')} hitSlop={10}>
            <X size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>

      <View style={styles.listContainer}>
        {!debouncedSearchText && conversations.length > 0 && (
          <Text style={[styles.recentLabel, { color: colors.textSecondary }]}>Recent</Text>
        )}
        {renderBody()}
      </View>
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  safeArea: {
    flex: 1,
    paddingTop: Platform.OS === 'android' ? 24 : 0,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  closeBtn: {
    width: 40,
    height: 40,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerTitle: {
    fontSize: 22,
    fontWeight: '500',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderRadius: 40,
    minHeight: 56,
    marginHorizontal: 16,
    paddingHorizontal: 16,
    borderWidth: 1,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    fontSize: 16,
    marginLeft: 12,
    fontFamily: 'Inter_400Regular',
  },
  listContainer: {
    flex: 1,
    paddingTop: 16,
  },
  recentLabel: {
    fontSize: 15,
    paddingHorizontal: 20,
    marginBottom: 8,
  },
  listContent: {
    paddingBottom: 20,
  },
  chatItem: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 16,
    paddingHorizontal: 20,
  },
  chatTitle: {
    flex: 1,
    fontSize: 16,
    marginRight: 16,
  },
  chatDate: {
    fontSize: 14,
  },
  skeletonContainer: {
    paddingHorizontal: 20,
    paddingTop: 8,
  },
  skeletonBar: {
    height: 48,
    borderRadius: 8,
    marginBottom: 16,
  },
  errorContainer: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  errorTitle: {
    fontSize: 18,
    fontFamily: 'Inter_700Bold',
    marginTop: 16,
    marginBottom: 8,
    textAlign: 'center',
  },
  errorMessage: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginBottom: 24,
  },
  retryButton: {
    paddingHorizontal: 28,
    paddingVertical: 12,
    borderRadius: 24,
  },
  retryText: {
    fontSize: 15,
    fontFamily: 'Inter_600SemiBold',
  },
});
