import React, { useEffect, useMemo, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Pressable,
  TextInput,
  ActivityIndicator,
  Alert,
  Modal,
  KeyboardAvoidingView,
  Platform,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import useTheme from '../../../hooks/useTheme';
import { IProductAPI } from '../../../types/product.types';
import { useAuthStore } from '../../../store/useAuthStore';
import productService from '../../../api/services/product.service';
import { getErrorMessage } from '../../../utils/errorHandler';
import { formatDate } from '../../../utils/formatters';

const INITIAL_VISIBLE = 3;
const MIN_COMMENT = 3;
const MAX_COMMENT = 1000;

interface ProductReviewsProps {
  product: IProductAPI;
  onReviewAdded?: (updatedProduct: IProductAPI) => void;
  /** Open the review form as soon as the section mounts */
  openOnLoad?: boolean;
}

export const ProductReviews: React.FC<ProductReviewsProps> = ({ product, onReviewAdded, openOnLoad }) => {
  const { colors } = useTheme();
  const isAuthenticated = useAuthStore((s) => s.isAuthenticated);
  const userId = useAuthStore((s) => s.user?.id);

  const [modalVisible, setModalVisible] = useState(false);
  const [rating, setRating] = useState(0);
  const [comment, setComment] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [showAll, setShowAll] = useState(false);

  const comments = useMemo(
    () =>
      [...(product.comments ?? [])].sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
      ),
    [product.comments]
  );
  const totalComments = comments.length;
  const alreadyReviewed = !!userId && comments.some((c) => c.userId === userId);
  const visibleComments = showAll ? comments : comments.slice(0, INITIAL_VISIBLE);

  const dist = useMemo(() => {
    const counts = { 5: 0, 4: 0, 3: 0, 2: 0, 1: 0 };
    comments.forEach((c) => {
      const r = Math.round(c.rating);
      if (r >= 1 && r <= 5) counts[r as keyof typeof counts]++;
    });
    return counts;
  }, [comments]);

  const openForm = () => {
    if (!isAuthenticated) {
      Alert.alert('Login Required', 'Please log in to write a review.');
      return;
    }
    if (alreadyReviewed) {
      Alert.alert('Already reviewed', 'You have already reviewed this product.');
      return;
    }
    setSubmitError(null);
    setModalVisible(true);
  };

  useEffect(() => {
    if (openOnLoad && isAuthenticated && !alreadyReviewed) {
      setModalVisible(true);
    }
    // Only on first mount: a refetch shouldn't reopen the form
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const trimmed = comment.trim();
  const commentTooShort = trimmed.length < MIN_COMMENT;
  const canSubmit = rating >= 1 && !commentTooShort && !isSubmitting;

  const handleSubmit = async () => {
    if (!canSubmit) {
      setSubmitError(rating < 1 ? 'Choose a star rating.' : `Write at least ${MIN_COMMENT} characters.`);
      return;
    }
    setIsSubmitting(true);
    setSubmitError(null);
    try {
      const response = await productService.addReview(product.slug, rating, trimmed);
      setModalVisible(false);
      setComment('');
      setRating(0);
      onReviewAdded?.(response.data);
    } catch (error) {
      setSubmitError(getErrorMessage(error));
    } finally {
      setIsSubmitting(false);
    }
  };

  const renderStars = (count: number, size = 16) => (
    <View style={styles.starsRow}>
      {[1, 2, 3, 4, 5].map((idx) => (
        <Ionicons key={idx} name="star" size={size} color={idx <= count ? '#FFB020' : colors.border} />
      ))}
    </View>
  );

  return (
    <View style={styles.container}>
      {/* Overview */}
      <View style={styles.overviewContainer}>
        <View style={styles.ratingLeft}>
          <Text style={[styles.bigRating, { color: colors.text }]}>{(product.rating ?? 0).toFixed(1)}</Text>
          <View>
            {renderStars(Math.round(product.rating ?? 0), 18)}
            <Text style={[styles.totalRatings, { color: colors.textSecondary }]}>
              {product.totalReviews ?? 0} {product.totalReviews === 1 ? 'Rating' : 'Ratings'}
            </Text>
          </View>
        </View>

        <View style={styles.barsContainer}>
          {[5, 4, 3, 2, 1].map((star) => {
            const count = dist[star as keyof typeof dist];
            const percent = totalComments > 0 ? (count / totalComments) * 100 : 0;
            return (
              <View key={star} style={styles.barRow}>
                {renderStars(star, 12)}
                <View style={[styles.progressTrack, { backgroundColor: colors.border }]}>
                  <View style={[styles.progressFill, { backgroundColor: colors.text, width: `${percent}%` }]} />
                </View>
              </View>
            );
          })}
        </View>
      </View>

      <View style={[styles.divider, { backgroundColor: colors.border }]} />

      {/* List header */}
      <View style={styles.reviewsHeader}>
        <Text style={[styles.reviewsCount, { color: colors.text }]}>
          {totalComments} {totalComments === 1 ? 'Review' : 'Reviews'}
        </Text>

        {alreadyReviewed ? (
          <Text style={[styles.reviewedText, { color: colors.textSecondary }]}>You reviewed this</Text>
        ) : (
          <Pressable style={[styles.addReviewBtn, { backgroundColor: colors.text }]} onPress={openForm}>
            <Text style={[styles.addReviewText, { color: colors.background }]}>Write a Review</Text>
          </Pressable>
        )}
      </View>

      {totalComments === 0 && (
        <Text style={[styles.emptyText, { color: colors.textSecondary }]}>No reviews yet.</Text>
      )}

      {/* Comments */}
      <View>
        {visibleComments.map((c, idx) => (
          <View key={c.commentId || `${c.username}-${c.createdAt}`} style={styles.commentItem}>
            <View style={styles.commentTopRow}>
              {renderStars(c.rating, 14)}
              {c.verifiedPurchase && (
                <View style={[styles.verifiedBadge, { backgroundColor: colors.successLight }]}>
                  <Ionicons name="checkmark-circle" size={12} color={colors.success} />
                  <Text style={[styles.verifiedText, { color: colors.success }]}>Verified purchase</Text>
                </View>
              )}
            </View>
            <Text style={[styles.commentText, { color: colors.textSecondary }]}>{c.comment}</Text>
            <View style={styles.commentMeta}>
              <Text style={[styles.commentAuthor, { color: colors.text }]}>{c.username}</Text>
              <Text style={[styles.commentDate, { color: colors.textSecondary }]}>
                {' • '}
                {formatDate(c.createdAt)}
              </Text>
            </View>
            {idx < visibleComments.length - 1 && (
              <View style={[styles.commentDivider, { backgroundColor: colors.border }]} />
            )}
          </View>
        ))}
      </View>

      {totalComments > INITIAL_VISIBLE && (
        <Pressable onPress={() => setShowAll((v) => !v)} style={[styles.showAllBtn, { borderColor: colors.border }]}>
          <Text style={[styles.showAllText, { color: colors.text }]}>
            {showAll ? 'Show less' : `Show all ${totalComments} reviews`}
          </Text>
        </Pressable>
      )}

      {/* Review form */}
      <Modal
        visible={modalVisible}
        animationType="slide"
        transparent
        onRequestClose={() => !isSubmitting && setModalVisible(false)}
      >
        <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} style={styles.modalOverlay}>
          <View style={[styles.modalContent, { backgroundColor: colors.background }]}>
            <Text style={[styles.modalTitle, { color: colors.text }]}>Write a Review</Text>
            <Text style={[styles.modalSubtitle, { color: colors.textSecondary }]} numberOfLines={1}>
              {product.title}
            </Text>

            <View style={styles.ratingSelect}>
              {[1, 2, 3, 4, 5].map((idx) => (
                <Pressable
                  key={idx}
                  onPress={() => setRating(idx)}
                  hitSlop={4}
                  accessibilityLabel={`${idx} star${idx > 1 ? 's' : ''}`}
                >
                  <Ionicons name={idx <= rating ? 'star' : 'star-outline'} size={32} color="#FFB020" />
                </Pressable>
              ))}
            </View>

            <TextInput
              style={[
                styles.textInput,
                { color: colors.inputText, borderColor: colors.border, backgroundColor: colors.inputBackground },
              ]}
              placeholder="What do you think about this product?"
              placeholderTextColor={colors.inputPlaceholder}
              multiline
              maxLength={MAX_COMMENT}
              value={comment}
              editable={!isSubmitting}
              onChangeText={(text) => {
                setComment(text);
                if (submitError) setSubmitError(null);
              }}
            />
            <Text style={[styles.counter, { color: colors.textTertiary }]}>
              {comment.length}/{MAX_COMMENT}
            </Text>

            {!!submitError && <Text style={[styles.submitError, { color: colors.error }]}>{submitError}</Text>}

            <View style={styles.modalActions}>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: colors.border }]}
                onPress={() => setModalVisible(false)}
                disabled={isSubmitting}
              >
                <Text style={[styles.modalBtnText, { color: colors.text }]}>Cancel</Text>
              </Pressable>
              <Pressable
                style={[styles.modalBtn, { backgroundColor: canSubmit || isSubmitting ? colors.text : colors.textTertiary }]}
                onPress={handleSubmit}
                disabled={isSubmitting}
              >
                {isSubmitting ? (
                  <ActivityIndicator color={colors.background} />
                ) : (
                  <Text style={[styles.modalBtnText, { color: colors.background }]}>Submit</Text>
                )}
              </Pressable>
            </View>
          </View>
        </KeyboardAvoidingView>
      </Modal>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 24,
    paddingVertical: 16,
  },
  starsRow: {
    flexDirection: 'row',
    gap: 2,
  },
  overviewContainer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  ratingLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  bigRating: {
    fontSize: 48,
    fontFamily: 'Inter_700Bold',
  },
  totalRatings: {
    fontSize: 12,
    fontFamily: 'Inter_400Regular',
    marginTop: 4,
  },
  barsContainer: {
    flex: 1,
    marginLeft: 24,
    gap: 4,
  },
  barRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    gap: 8,
  },
  progressTrack: {
    flex: 1,
    height: 4,
    borderRadius: 2,
    overflow: 'hidden',
    maxWidth: 100,
  },
  progressFill: {
    height: '100%',
    borderRadius: 2,
  },
  divider: {
    height: 1,
    width: '100%',
    marginBottom: 24,
  },
  reviewsHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 24,
  },
  reviewsCount: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
  reviewedText: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
  },
  addReviewBtn: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
  },
  addReviewText: {
    fontSize: 14,
    fontFamily: 'Inter_500Medium',
  },
  emptyText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    marginBottom: 16,
  },
  commentItem: {
    marginBottom: 16,
  },
  commentTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  verifiedBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 3,
    borderRadius: 6,
  },
  verifiedText: {
    fontSize: 11,
    fontFamily: 'Inter_600SemiBold',
  },
  commentText: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    lineHeight: 22,
    marginVertical: 12,
  },
  commentMeta: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  commentAuthor: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
  },
  commentDate: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
  },
  commentDivider: {
    height: 1,
    width: '100%',
    marginTop: 16,
  },
  showAllBtn: {
    borderWidth: 1,
    borderRadius: 12,
    height: 46,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  showAllText: {
    fontSize: 14,
    fontFamily: 'Inter_600SemiBold',
  },
  modalOverlay: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.5)',
    justifyContent: 'center',
    padding: 24,
  },
  modalContent: {
    borderRadius: 16,
    padding: 24,
  },
  modalTitle: {
    fontSize: 20,
    fontFamily: 'Inter_700Bold',
    textAlign: 'center',
  },
  modalSubtitle: {
    fontSize: 13,
    fontFamily: 'Inter_400Regular',
    textAlign: 'center',
    marginTop: 4,
    marginBottom: 16,
  },
  ratingSelect: {
    flexDirection: 'row',
    justifyContent: 'center',
    gap: 8,
    marginBottom: 24,
  },
  textInput: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    height: 120,
    textAlignVertical: 'top',
    fontFamily: 'Inter_400Regular',
  },
  counter: {
    fontSize: 11,
    fontFamily: 'Inter_400Regular',
    textAlign: 'right',
    marginTop: 4,
  },
  submitError: {
    fontSize: 13,
    fontFamily: 'Inter_500Medium',
    marginTop: 8,
  },
  modalActions: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 20,
  },
  modalBtn: {
    flex: 1,
    height: 48,
    justifyContent: 'center',
    alignItems: 'center',
    borderRadius: 24,
  },
  modalBtnText: {
    fontSize: 16,
    fontFamily: 'Inter_600SemiBold',
  },
});
