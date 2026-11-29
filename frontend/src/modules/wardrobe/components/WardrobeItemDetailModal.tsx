import React, { useEffect, useState } from 'react';
import {
  View,
  Text,
  StyleSheet,
  Modal,
  TouchableOpacity,
  Image,
  ScrollView,
  Platform,
  Alert,
  ActivityIndicator,
  KeyboardAvoidingView,
} from 'react-native';
import { X, Trash2, Pencil } from 'lucide-react-native';
import useTheme from '../../../hooks/useTheme';
import { getErrorMessage } from '../../../utils/errorHandler';
import { wardrobeService, WardrobeItem } from '../services/wardrobeService';
import WardrobeItemForm, {
  WardrobeFormValues,
  validateWardrobeForm,
  wardrobeFieldsFromForm,
  wardrobeFormFromItem,
} from './WardrobeItemForm';

interface WardrobeItemDetailModalProps {
  visible: boolean;
  item: WardrobeItem;
  categories: string[];
  onClose: () => void;
  onUpdated: (item: WardrobeItem) => void;
  onDeleted: (id: string) => void;
}

export default function WardrobeItemDetailModal({ visible, item, categories, onClose, onUpdated, onDeleted }: WardrobeItemDetailModalProps) {
  const { colors } = useTheme();
  const [isEditing, setIsEditing] = useState(false);
  const [values, setValues] = useState<WardrobeFormValues>(() => wardrobeFormFromItem(item));
  const [isSaving, setIsSaving] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const isBusy = isSaving || isDeleting;

  useEffect(() => {
    if (!visible) setIsEditing(false);
  }, [visible]);

  const startEditing = () => {
    setValues(wardrobeFormFromItem(item));
    setIsEditing(true);
  };

  const handleClose = () => {
    if (isBusy) return;
    if (isEditing) {
      setIsEditing(false);
      return;
    }
    onClose();
  };

  const handleSave = async () => {
    // Categories may be unavailable; an item's existing category is always valid
    const allowed = categories.length > 0 ? categories : [item.category];
    const invalid = validateWardrobeForm(values, allowed, false);
    if (invalid) {
      Alert.alert('Missing details', invalid);
      return;
    }

    setIsSaving(true);
    try {
      const updated = await wardrobeService.updateWardrobeItem(item.id, wardrobeFieldsFromForm(values), values.imageUri || undefined);
      onUpdated(updated);
      setIsEditing(false);
    } catch (error) {
      Alert.alert("Couldn't save changes", getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const confirmDelete = () => {
    Alert.alert('Delete item?', 'This item will be removed from your wardrobe.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          setIsDeleting(true);
          try {
            await wardrobeService.deleteWardrobeItem(item.id);
            onDeleted(item.id);
          } catch (error) {
            Alert.alert("Couldn't delete item", getErrorMessage(error));
          } finally {
            setIsDeleting(false);
          }
        },
      },
    ]);
  };

  const detailRow = (labelText: string, value?: string, isLast = false) =>
    value ? (
      <View style={[styles.detailRow, { borderBottomColor: colors.border }, isLast && { borderBottomWidth: 0 }]}>
        <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{labelText}</Text>
        <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text>
      </View>
    ) : null;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="pageSheet"
      onRequestClose={handleClose}
    >
      <KeyboardAvoidingView
        style={[styles.container, { backgroundColor: colors.background }]}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <View style={styles.header}>
          <Text style={[styles.title, { color: colors.text }]}>{isEditing ? 'Edit Item' : 'Item Details'}</Text>
          <TouchableOpacity onPress={handleClose} disabled={isBusy} hitSlop={10}>
            <X color={colors.text} size={24} />
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {isEditing ? (
            <WardrobeItemForm
              values={values}
              onChange={(patch) => setValues(prev => ({ ...prev, ...patch }))}
              categories={categories.length > 0 ? categories : [item.category]}
              currentImageUrl={item.imageUrl}
              disabled={isSaving}
            />
          ) : (
            <>
              <View style={styles.imageSection}>
                <Image source={{ uri: item.imageUrl }} style={[styles.imagePreview, { backgroundColor: colors.surface }]} resizeMode="cover" />
              </View>

              {!!item.name && <Text style={[styles.itemName, { color: colors.text }]}>{item.name}</Text>}

              <View style={[styles.detailsCard, { backgroundColor: colors.surface }]}>
                {detailRow('Category', item.category, !item.color && !item.brand)}
                {detailRow('Color', item.color, !item.brand)}
                {detailRow('Brand', item.brand, true)}
              </View>

              {!!item.notes && (
                <View style={[styles.detailsCard, { backgroundColor: colors.surface }]}>
                  <Text style={[styles.detailLabel, { color: colors.textSecondary, marginBottom: 8 }]}>Notes</Text>
                  <Text style={[styles.notesText, { color: colors.text }]}>{item.notes}</Text>
                </View>
              )}
            </>
          )}
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          {isEditing ? (
            <>
              <TouchableOpacity
                style={[styles.footerBtn, { borderWidth: 1, borderColor: colors.text, opacity: isSaving ? 0.5 : 1 }]}
                onPress={() => setIsEditing(false)}
                disabled={isSaving}
              >
                <Text style={[styles.footerBtnText, { color: colors.text }]}>Cancel</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.footerBtn, { backgroundColor: colors.text, opacity: isSaving ? 0.7 : 1 }]}
                onPress={handleSave}
                disabled={isSaving}
              >
                {isSaving
                  ? <ActivityIndicator color={colors.background} />
                  : <Text style={[styles.footerBtnText, { color: colors.background }]}>Save Changes</Text>}
              </TouchableOpacity>
            </>
          ) : (
            <>
              <TouchableOpacity
                style={[styles.footerBtn, styles.rowBtn, { borderWidth: 1, borderColor: colors.error, opacity: isBusy ? 0.5 : 1 }]}
                onPress={confirmDelete}
                disabled={isBusy}
              >
                {isDeleting ? (
                  <ActivityIndicator color={colors.error} />
                ) : (
                  <>
                    <Trash2 size={18} color={colors.error} />
                    <Text style={[styles.footerBtnText, { color: colors.error, marginLeft: 8 }]}>Delete</Text>
                  </>
                )}
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.footerBtn, styles.rowBtn, { backgroundColor: colors.text, opacity: isBusy ? 0.5 : 1 }]}
                onPress={startEditing}
                disabled={isBusy}
              >
                <Pencil size={18} color={colors.background} />
                <Text style={[styles.footerBtnText, { color: colors.background, marginLeft: 8 }]}>Edit</Text>
              </TouchableOpacity>
            </>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    padding: 20,
    paddingTop: Platform.OS === 'ios' ? 20 : 40,
  },
  title: {
    fontSize: 20,
    fontWeight: '700',
  },
  scrollContent: {
    padding: 20,
    paddingBottom: 40,
  },
  imageSection: {
    alignItems: 'center',
    marginBottom: 20,
  },
  imagePreview: {
    width: '100%',
    aspectRatio: 4 / 5,
    borderRadius: 16,
  },
  itemName: {
    fontSize: 20,
    fontWeight: '700',
    marginBottom: 16,
  },
  detailsCard: {
    borderRadius: 16,
    padding: 16,
    marginBottom: 16,
  },
  detailRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: 12,
    borderBottomWidth: 1,
  },
  detailLabel: {
    fontSize: 15,
  },
  detailValue: {
    fontSize: 16,
    fontWeight: '500',
    flexShrink: 1,
    textAlign: 'right',
    marginLeft: 16,
  },
  notesText: {
    fontSize: 16,
    lineHeight: 22,
  },
  footer: {
    flexDirection: 'row',
    padding: 20,
    borderTopWidth: 1,
    paddingBottom: Platform.OS === 'ios' ? 40 : 20,
  },
  footerBtn: {
    flex: 1,
    paddingVertical: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 8,
  },
  rowBtn: {
    flexDirection: 'row',
  },
  footerBtnText: {
    fontWeight: '600',
    fontSize: 16,
  },
});
