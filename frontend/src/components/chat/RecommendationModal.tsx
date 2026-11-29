import React from 'react';
import { View, Text, StyleSheet, FlatList, Image, TouchableOpacity, Linking, Modal, Dimensions, SafeAreaView, Alert } from 'react-native';
import { ExternalLink, X } from 'lucide-react-native';
import useTheme from '../../hooks/useTheme';

const { height } = Dimensions.get('window');

interface ProductRecommendation {
  title: string;
  source: string;
  price?: string;
  link: string;
  thumbnail?: string;
}

interface Props {
  recommendations: ProductRecommendation[] | null;
  onClose: () => void;
}

export default function RecommendationModal({ recommendations, onClose }: Props) {
  const { colors } = useTheme();
  if (!recommendations) return null;

  const handlePress = (url: string, title: string) => {
    const safeUrl = url || `https://www.google.com/search?tbm=shop&q=${encodeURIComponent(title)}`;
    Linking.openURL(safeUrl).catch(() => Alert.alert("Couldn't open link", 'Please try again later.'));
  };

  const renderItem = ({ item }: { item: ProductRecommendation }) => (
    <TouchableOpacity 
      style={[styles.card, { backgroundColor: colors.surfaceElevated, borderColor: colors.border }]} 
      onPress={() => handlePress(item.link, item.title)}
      activeOpacity={0.8}
    >
      <View style={[styles.imageContainer, { backgroundColor: colors.surface }]}>
        {item.thumbnail ? (
          <Image source={{ uri: item.thumbnail }} style={styles.image} resizeMode="cover" />
        ) : (
          <View style={styles.placeholderImage}>
            <ExternalLink size={24} color={colors.textTertiary} />
          </View>
        )}
      </View>
      <View style={styles.contentContainer}>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{item.title}</Text>
        <Text style={[styles.source, { color: colors.textSecondary }]} numberOfLines={1}>{item.source}</Text>
        {!!item.price && <Text style={[styles.price, { color: colors.text }]}>{item.price}</Text>}
      </View>
    </TouchableOpacity>
  );

  return (
    <Modal
      visible={!!recommendations}
      animationType="slide"
      transparent={true}
      onRequestClose={onClose}
    >
      <View style={styles.modalOverlay}>
        <View style={[styles.modalContent, { backgroundColor: colors.background }]}>
          <View style={styles.modalHeader}>
            <View>
              <Text style={[styles.modalTitle, { color: colors.text }]}>Recommended for you</Text>
              <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]}>Based on your chat</Text>
            </View>
            <TouchableOpacity onPress={onClose} style={[styles.closeButton, { backgroundColor: colors.surface }]}>
              <X size={24} color={colors.text} />
            </TouchableOpacity>
          </View>

          <FlatList
            data={recommendations}
            keyExtractor={(item, index) => index.toString()}
            renderItem={renderItem}
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.listContent}
            snapToInterval={220} // width + margin
            decelerationRate="fast"
          />
          
          <SafeAreaView />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0, 0, 0, 0.4)',
    justifyContent: 'flex-end',
  },
  modalContent: {
    backgroundColor: '#fff',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    paddingTop: 20,
    paddingBottom: 20,
    minHeight: height * 0.55,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    marginBottom: 20,
  },
  modalTitle: {
    fontSize: 20,
    fontWeight: '700',
    color: '#000',
    fontFamily: 'Inter_700Bold',
  },
  modalSubtitle: {
    fontSize: 14,
    color: '#666',
    marginTop: 4,
    fontFamily: 'Inter_400Regular',
  },
  closeButton: {
    padding: 8,
    backgroundColor: '#f5f5f5',
    borderRadius: 20,
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 20,
  },
  card: {
    width: 210,
    height: 320,
    backgroundColor: '#fff',
    borderRadius: 16,
    marginRight: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: '#eee',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.05,
    shadowRadius: 8,
    elevation: 3,
  },
  imageContainer: {
    width: '100%',
    height: 220,
    backgroundColor: '#f9f9f9',
  },
  image: {
    width: '100%',
    height: '100%',
  },
  placeholderImage: {
    width: '100%',
    height: '100%',
    alignItems: 'center',
    justifyContent: 'center',
  },
  contentContainer: {
    padding: 12,
  },
  title: {
    fontSize: 13,
    fontWeight: '600',
    color: '#111',
    marginBottom: 4,
    lineHeight: 18,
    fontFamily: 'Inter_600SemiBold',
  },
  source: {
    fontSize: 11,
    color: '#666',
    marginBottom: 4,
    fontFamily: 'Inter_400Regular',
  },
  price: {
    fontSize: 14,
    fontWeight: '700',
    color: '#0066FF',
    fontFamily: 'Inter_700Bold',
  }
});
