import React from 'react';
import { View, Text, StyleSheet, TouchableOpacity, Image, TextInput, ScrollView, Alert, Linking } from 'react-native';
import { X, Camera, Image as ImageIcon } from 'lucide-react-native';
import * as ImagePicker from 'expo-image-picker';
import useTheme from '../../../hooks/useTheme';
import { getErrorMessage } from '../../../utils/errorHandler';
import { WardrobeItem, WardrobeItemFields } from '../services/wardrobeService';

/** Field limits enforced by the wardrobe API */
const LIMITS = { name: 80, color: 40, brand: 60, notes: 300 };

export interface WardrobeFormValues {
  name: string;
  category: string;
  color: string;
  brand: string;
  notes: string;
  /** A newly picked photo; when editing, null keeps the current photo */
  imageUri: string | null;
}

export const emptyWardrobeForm = (category = ''): WardrobeFormValues => ({
  name: '',
  category,
  color: '',
  brand: '',
  notes: '',
  imageUri: null,
});

export const wardrobeFormFromItem = (item: WardrobeItem): WardrobeFormValues => ({
  name: item.name || '',
  category: item.category,
  color: item.color || '',
  brand: item.brand || '',
  notes: item.notes || '',
  imageUri: null,
});

/** Returns a message for the first invalid field, or null when the form can be saved */
export const validateWardrobeForm = (values: WardrobeFormValues, categories: string[], requireImage: boolean): string | null => {
  if (!values.category || !categories.includes(values.category)) return 'Choose a category for this item.';
  if (!values.color.trim()) return 'Enter the colour of the item.';
  if (requireImage && !values.imageUri) return 'Add a photo of the item.';
  return null;
};

/** Empty strings are sent on purpose so that clearing an optional field on edit removes it */
export const wardrobeFieldsFromForm = (values: WardrobeFormValues): WardrobeItemFields => ({
  name: values.name.trim(),
  category: values.category,
  color: values.color.trim(),
  brand: values.brand.trim(),
  notes: values.notes.trim(),
});

interface WardrobeItemFormProps {
  values: WardrobeFormValues;
  onChange: (patch: Partial<WardrobeFormValues>) => void;
  categories: string[];
  /** The saved photo when editing an item */
  currentImageUrl?: string;
  disabled?: boolean;
}

export default function WardrobeItemForm({ values, onChange, categories, currentImageUrl, disabled }: WardrobeItemFormProps) {
  const { colors } = useTheme();
  const previewUri = values.imageUri || currentImageUrl || null;
  const inputStyle = [styles.input, { backgroundColor: colors.inputBackground, color: colors.inputText, borderColor: colors.border }];

  const pickImage = async (source: 'camera' | 'gallery') => {
    try {
      const permission = source === 'camera'
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        const message = source === 'camera'
          ? 'Allow camera access to take a photo of your item.'
          : 'Allow photo library access to choose a photo of your item.';
        Alert.alert(
          'Permission needed',
          message,
          permission.canAskAgain
            ? [{ text: 'OK' }]
            : [{ text: 'Cancel', style: 'cancel' }, { text: 'Open Settings', onPress: () => Linking.openSettings() }]
        );
        return;
      }

      const options: ImagePicker.ImagePickerOptions = { mediaTypes: ['images'], allowsEditing: true, aspect: [4, 5], quality: 0.8 };
      const result = source === 'camera'
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);

      const uri = !result.canceled ? result.assets?.[0]?.uri : undefined;
      if (uri) onChange({ imageUri: uri });
    } catch (error) {
      Alert.alert(source === 'camera' ? "Couldn't open the camera" : "Couldn't open your photos", getErrorMessage(error));
    }
  };

  const label = (text: string, required: boolean) => (
    <View style={styles.labelRow}>
      <Text style={[styles.label, { color: colors.text }]}>
        {text}
        {required && <Text style={{ color: colors.error }}> *</Text>}
      </Text>
      {!required && <Text style={[styles.optionalText, { color: colors.textSecondary }]}>optional</Text>}
    </View>
  );

  return (
    <View>
      <View style={styles.formGroup}>
        {label('Picture', true)}
        {previewUri ? (
          <View>
            <View style={[styles.imagePreviewContainer, { backgroundColor: colors.surface }]}>
              <Image source={{ uri: previewUri }} style={styles.imagePreview} />
              {values.imageUri && (
                <TouchableOpacity
                  style={styles.clearImageBtn}
                  onPress={() => onChange({ imageUri: null })}
                  disabled={disabled}
                  accessibilityLabel={currentImageUrl ? 'Keep the current photo' : 'Remove photo'}
                >
                  <X color="#fff" size={16} />
                </TouchableOpacity>
              )}
            </View>
            <View style={styles.changePhotoRow}>
              <TouchableOpacity
                style={[styles.smallImageBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                onPress={() => pickImage('camera')}
                disabled={disabled}
              >
                <Camera color={colors.text} size={18} />
                <Text style={[styles.smallImageBtnText, { color: colors.text }]}>Retake</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.smallImageBtn, { borderColor: colors.border, backgroundColor: colors.surface }]}
                onPress={() => pickImage('gallery')}
                disabled={disabled}
              >
                <ImageIcon color={colors.text} size={18} />
                <Text style={[styles.smallImageBtnText, { color: colors.text }]}>Gallery</Text>
              </TouchableOpacity>
            </View>
          </View>
        ) : (
          <View style={[styles.imagePlaceholder, { backgroundColor: colors.surface, borderColor: colors.border }]}>
            <TouchableOpacity
              style={[styles.imageBtn, { backgroundColor: colors.text }]}
              onPress={() => pickImage('camera')}
              disabled={disabled}
            >
              <Camera color={colors.background} size={22} />
              <Text style={[styles.imageBtnText, { color: colors.background }]}>Take Photo</Text>
            </TouchableOpacity>
            <TouchableOpacity
              style={[styles.imageBtn, { backgroundColor: colors.background, borderWidth: 1, borderColor: colors.border, marginTop: 12 }]}
              onPress={() => pickImage('gallery')}
              disabled={disabled}
            >
              <ImageIcon color={colors.text} size={22} />
              <Text style={[styles.imageBtnText, { color: colors.text }]}>Choose from Gallery</Text>
            </TouchableOpacity>
          </View>
        )}
      </View>

      <View style={styles.formGroup}>
        {label('Category', true)}
        <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="handled">
          {categories.map(cat => {
            const selected = values.category === cat;
            return (
              <TouchableOpacity
                key={cat}
                style={[
                  styles.categoryPill,
                  { backgroundColor: selected ? colors.text : colors.surface, borderColor: selected ? colors.text : colors.border },
                ]}
                onPress={() => onChange({ category: cat })}
                disabled={disabled}
              >
                <Text style={{ color: selected ? colors.background : colors.text, fontWeight: '500' }}>{cat}</Text>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      </View>

      <View style={styles.formGroup}>
        {label('Color', true)}
        <TextInput
          style={inputStyle}
          value={values.color}
          onChangeText={(color) => onChange({ color })}
          placeholder="e.g. Black, Navy Blue"
          placeholderTextColor={colors.inputPlaceholder}
          maxLength={LIMITS.color}
          editable={!disabled}
        />
      </View>

      <View style={styles.formGroup}>
        {label('Name', false)}
        <TextInput
          style={inputStyle}
          value={values.name}
          onChangeText={(name) => onChange({ name })}
          placeholder="e.g. Linen summer shirt"
          placeholderTextColor={colors.inputPlaceholder}
          maxLength={LIMITS.name}
          editable={!disabled}
        />
      </View>

      <View style={styles.formGroup}>
        {label('Brand', false)}
        <TextInput
          style={inputStyle}
          value={values.brand}
          onChangeText={(brand) => onChange({ brand })}
          placeholder="e.g. Nike, Zara"
          placeholderTextColor={colors.inputPlaceholder}
          maxLength={LIMITS.brand}
          editable={!disabled}
        />
      </View>

      <View style={styles.formGroup}>
        {label('Notes', false)}
        <TextInput
          style={[inputStyle, styles.textArea]}
          value={values.notes}
          onChangeText={(notes) => onChange({ notes })}
          placeholder="Fit, fabric, occasions..."
          placeholderTextColor={colors.inputPlaceholder}
          multiline
          numberOfLines={3}
          maxLength={LIMITS.notes}
          editable={!disabled}
        />
        <Text style={[styles.counter, { color: colors.textTertiary }]}>{`${values.notes.length}/${LIMITS.notes}`}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  formGroup: {
    marginBottom: 20,
  },
  labelRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: 8,
  },
  label: {
    fontSize: 15,
    fontWeight: '600',
  },
  optionalText: {
    fontSize: 12,
    marginLeft: 6,
    fontWeight: '400',
  },
  input: {
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 16,
    paddingVertical: 14,
    fontSize: 16,
  },
  textArea: {
    height: 100,
    textAlignVertical: 'top',
  },
  counter: {
    fontSize: 12,
    textAlign: 'right',
    marginTop: 4,
  },
  categoryPill: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 20,
    borderWidth: 1,
    marginRight: 10,
  },
  imagePreviewContainer: {
    position: 'relative',
    width: '100%',
    aspectRatio: 4 / 5,
    borderRadius: 16,
    overflow: 'hidden',
  },
  imagePreview: {
    width: '100%',
    height: '100%',
  },
  clearImageBtn: {
    position: 'absolute',
    top: 10,
    right: 10,
    backgroundColor: 'rgba(0,0,0,0.6)',
    width: 30,
    height: 30,
    borderRadius: 15,
    alignItems: 'center',
    justifyContent: 'center',
  },
  changePhotoRow: {
    flexDirection: 'row',
    gap: 12,
    marginTop: 12,
  },
  smallImageBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 10,
    borderRadius: 12,
    borderWidth: 1,
  },
  smallImageBtnText: {
    fontSize: 14,
    fontWeight: '600',
    marginLeft: 8,
  },
  imagePlaceholder: {
    width: '100%',
    padding: 32,
    borderRadius: 16,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  imageBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: 12,
    paddingHorizontal: 24,
    borderRadius: 12,
    width: '100%',
  },
  imageBtnText: {
    fontSize: 16,
    fontWeight: '600',
    marginLeft: 8,
  },
});
