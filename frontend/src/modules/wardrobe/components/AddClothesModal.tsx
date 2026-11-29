import React, { useEffect, useState } from 'react';
import { View, Text, StyleSheet, Modal, TouchableOpacity, ScrollView, ActivityIndicator, Alert, KeyboardAvoidingView, Platform } from 'react-native';
import { X } from 'lucide-react-native';
import useTheme from '../../../hooks/useTheme';
import { getErrorMessage } from '../../../utils/errorHandler';
import { wardrobeService, WardrobeItem } from '../services/wardrobeService';
import WardrobeItemForm, {
  WardrobeFormValues,
  emptyWardrobeForm,
  validateWardrobeForm,
  wardrobeFieldsFromForm,
} from './WardrobeItemForm';

interface AddClothesModalProps {
  visible: boolean;
  categories: string[];
  /** Preselected category, e.g. the active filter */
  initialCategory?: string;
  onClose: () => void;
  onCreated: (item: WardrobeItem) => void;
}

export default function AddClothesModal({ visible, categories, initialCategory, onClose, onCreated }: AddClothesModalProps) {
  const { colors } = useTheme();
  const [values, setValues] = useState<WardrobeFormValues>(emptyWardrobeForm());
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    if (visible) {
      setValues(emptyWardrobeForm(initialCategory && categories.includes(initialCategory) ? initialCategory : ''));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible]);

  const handleClose = () => {
    if (isSaving) return;
    onClose();
  };

  const handleSave = async () => {
    const invalid = validateWardrobeForm(values, categories, true);
    if (invalid) {
      Alert.alert('Missing details', invalid);
      return;
    }

    setIsSaving(true);
    try {
      const item = await wardrobeService.createWardrobeItem(wardrobeFieldsFromForm(values), values.imageUri!);
      onCreated(item);
      onClose();
    } catch (error) {
      Alert.alert("Couldn't add item", getErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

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
          <Text style={[styles.title, { color: colors.text }]}>Add Clothing Item</Text>
          <TouchableOpacity onPress={handleClose} disabled={isSaving} hitSlop={10}>
            <X color={colors.text} size={24} />
          </TouchableOpacity>
        </View>

        <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          <WardrobeItemForm
            values={values}
            onChange={(patch) => setValues(prev => ({ ...prev, ...patch }))}
            categories={categories}
            disabled={isSaving}
          />
        </ScrollView>

        <View style={[styles.footer, { borderTopColor: colors.border, backgroundColor: colors.background }]}>
          <TouchableOpacity
            style={[styles.footerBtn, { borderWidth: 1, borderColor: colors.text, opacity: isSaving ? 0.5 : 1 }]}
            onPress={handleClose}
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
              : <Text style={[styles.footerBtnText, { color: colors.background }]}>Save Item</Text>}
          </TouchableOpacity>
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
  footerBtnText: {
    fontWeight: '600',
    fontSize: 16,
  },
});
