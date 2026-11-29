import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  View,
  Text,
  TextInput,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  ActivityIndicator,
  Alert,
  KeyboardAvoidingView,
  Platform,
  Switch,
  TextInputProps,
} from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../../src/components/shared/Header';
import EmptyState from '../../src/components/ui/EmptyState';
import useTheme from '../../src/hooks/useTheme';
import addressService from '../../src/api/services/address.service';
import { AddressInput, AddressLabel, IAddress } from '../../src/types/commerce.types';
import { classifyError, getErrorMessage } from '../../src/utils/errorHandler';

const LABELS: AddressLabel[] = ['Home', 'Work', 'Other'];

type FieldName = 'fullName' | 'phone' | 'postalCode' | 'line1' | 'line2' | 'landmark' | 'city' | 'state';
type FormValues = Record<FieldName, string>;
type FormErrors = Partial<Record<FieldName, string>>;

const EMPTY_FORM: FormValues = {
  fullName: '',
  phone: '',
  postalCode: '',
  line1: '',
  line2: '',
  landmark: '',
  city: '',
  state: '',
};

/** Reduces any stored or pasted number ("+91 98765 43210") to the 10-digit mobile number */
const toTenDigitPhone = (value: string) => {
  const digits = value.replace(/\D/g, '');
  if (digits.length > 10 && digits.startsWith('91')) return digits.slice(2, 12);
  return digits.slice(0, 10);
};

/** Same rules as the backend so most mistakes show up before saving */
const validate = (values: FormValues): FormErrors => {
  const errors: FormErrors = {};
  const v = (key: FieldName) => values[key].trim();

  if (v('fullName').length < 2) errors.fullName = 'Enter the full name.';
  else if (v('fullName').length > 80) errors.fullName = 'Name must be 80 characters or fewer.';

  if (!/^[6-9]\d{9}$/.test(v('phone'))) errors.phone = 'Enter a valid 10-digit mobile number.';

  if (!/^\d{6}$/.test(v('postalCode'))) errors.postalCode = 'Enter a valid 6-digit PIN code.';

  if (v('line1').length < 3) errors.line1 = 'Enter the house number and street.';
  else if (v('line1').length > 120) errors.line1 = 'Keep this under 120 characters.';

  if (v('line2').length > 120) errors.line2 = 'Keep this under 120 characters.';
  if (v('landmark').length > 80) errors.landmark = 'Keep this under 80 characters.';

  if (v('city').length < 2) errors.city = 'Enter the city.';
  else if (v('city').length > 60) errors.city = 'Keep this under 60 characters.';

  if (v('state').length < 2) errors.state = 'Enter the state.';
  else if (v('state').length > 60) errors.state = 'Keep this under 60 characters.';

  return errors;
};

const FIELD_ORDER: FieldName[] = ['fullName', 'phone', 'postalCode', 'line1', 'line2', 'landmark', 'city', 'state'];

export default function AddressFormScreen() {
  const { colors, isDark } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { id } = useLocalSearchParams<{ id?: string }>();
  const isEdit = !!id;

  const [values, setValues] = useState<FormValues>(EMPTY_FORM);
  const [label, setLabel] = useState<AddressLabel>('Home');
  const [isDefault, setIsDefault] = useState(false);
  const [wasDefault, setWasDefault] = useState(false);
  const [errors, setErrors] = useState<FormErrors>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [isSaving, setIsSaving] = useState(false);

  const [isLoading, setIsLoading] = useState(isEdit);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);

  const scrollRef = useRef<ScrollView>(null);
  const inputRefs = useRef<Partial<Record<FieldName, TextInput | null>>>({});
  const fieldOffsets = useRef<Partial<Record<FieldName, number>>>({});

  const loadAddress = useCallback(async () => {
    if (!id) return;
    setIsLoading(true);
    setLoadError(null);
    setNotFound(false);
    try {
      const list = await addressService.list();
      const address = list.find((a: IAddress) => a._id === id);
      if (!address) {
        setNotFound(true);
        return;
      }
      setValues({
        fullName: address.fullName || '',
        phone: toTenDigitPhone(address.phone || ''),
        postalCode: address.postalCode || '',
        line1: address.line1 || '',
        line2: address.line2 || '',
        landmark: address.landmark || '',
        city: address.city || '',
        state: address.state || '',
      });
      setLabel(address.label || 'Home');
      setIsDefault(address.isDefault);
      setWasDefault(address.isDefault);
    } catch (error) {
      setLoadError(getErrorMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, [id]);

  useEffect(() => {
    loadAddress();
  }, [loadAddress]);

  const setField = (field: FieldName, text: string) => {
    let next = text;
    if (field === 'phone') next = toTenDigitPhone(text);
    if (field === 'postalCode') next = text.replace(/\D/g, '').slice(0, 6);
    setValues((prev) => ({ ...prev, [field]: next }));
    if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    if (formError) setFormError(null);
  };

  const scrollToField = (field: FieldName) => {
    const y = fieldOffsets.current[field];
    if (y !== undefined) scrollRef.current?.scrollTo({ y: Math.max(0, y - 24), animated: true });
  };

  const focusNext = (field: FieldName) => {
    const nextField = FIELD_ORDER[FIELD_ORDER.indexOf(field) + 1];
    if (nextField) inputRefs.current[nextField]?.focus();
  };

  const handleSave = async () => {
    if (isSaving) return;
    const clientErrors = validate(values);
    setErrors(clientErrors);
    setFormError(null);
    const firstInvalid = FIELD_ORDER.find((f) => clientErrors[f]);
    if (firstInvalid) {
      scrollToField(firstInvalid);
      return;
    }

    const payload: AddressInput = {
      label,
      fullName: values.fullName.trim(),
      phone: values.phone.trim(),
      postalCode: values.postalCode.trim(),
      line1: values.line1.trim(),
      line2: values.line2.trim(),
      landmark: values.landmark.trim(),
      city: values.city.trim(),
      state: values.state.trim(),
      isDefault,
    };

    setIsSaving(true);
    try {
      if (isEdit && id) {
        await addressService.update(id, payload);
      } else {
        await addressService.create(payload);
      }
      router.back();
    } catch (error) {
      const classified = classifyError(error);
      const serverFieldErrors: FormErrors = {};
      Object.entries(classified.fieldErrors || {}).forEach(([key, message]) => {
        if ((FIELD_ORDER as string[]).includes(key)) serverFieldErrors[key as FieldName] = message;
      });
      if (Object.keys(serverFieldErrors).length > 0) {
        setErrors(serverFieldErrors);
        const first = FIELD_ORDER.find((f) => serverFieldErrors[f]);
        if (first) scrollToField(first);
      } else {
        setFormError(getErrorMessage(error));
        scrollRef.current?.scrollToEnd({ animated: true });
      }
    } finally {
      setIsSaving(false);
    }
  };

  const renderField = (
    field: FieldName,
    labelText: string,
    props: TextInputProps & { optional?: boolean; prefix?: string } = {}
  ) => {
    const { optional, prefix, ...inputProps } = props;
    const error = errors[field];
    const isLast = field === FIELD_ORDER[FIELD_ORDER.length - 1];
    return (
      <View
        style={styles.fieldGroup}
        onLayout={(e) => {
          // City and State sit inside a row; that row records their offset instead
          if (field !== 'city' && field !== 'state') fieldOffsets.current[field] = e.nativeEvent.layout.y;
        }}
      >
        <Text style={[styles.label, { color: colors.text }]}>
          {labelText}
          {optional ? <Text style={{ color: colors.textSecondary }}> (optional)</Text> : null}
        </Text>
        <View
          style={[
            styles.inputContainer,
            { borderColor: error ? colors.error : colors.border, backgroundColor: colors.background },
          ]}
        >
          {!!prefix && <Text style={[styles.prefix, { color: colors.textSecondary }]}>{prefix}</Text>}
          <TextInput
            ref={(ref) => {
              inputRefs.current[field] = ref;
            }}
            value={values[field]}
            onChangeText={(text) => setField(field, text)}
            placeholderTextColor={colors.textTertiary}
            editable={!isSaving}
            returnKeyType={isLast ? 'done' : 'next'}
            blurOnSubmit={isLast}
            onSubmitEditing={() => focusNext(field)}
            style={[styles.input, { color: colors.text }]}
            {...inputProps}
          />
        </View>
        {!!error && <Text style={[styles.errorText, { color: colors.error }]}>{error}</Text>}
      </View>
    );
  };

  const title = isEdit ? 'Edit Address' : 'New Address';

  if (isLoading || loadError || notFound) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <Header title={title} />
        {isLoading ? (
          <ActivityIndicator size="large" color={colors.text} style={styles.loader} />
        ) : notFound ? (
          <EmptyState
            icon={<Ionicons name="location-outline" size={64} color={colors.textTertiary} />}
            title="Address not found"
            description="It may have been deleted."
            actionTitle="Go back"
            onActionPress={() => router.back()}
          />
        ) : (
          <EmptyState
            icon={<Ionicons name="cloud-offline-outline" size={64} color={colors.textTertiary} />}
            title="Couldn't load address"
            description={loadError || ''}
            actionTitle="Try again"
            onActionPress={loadAddress}
          />
        )}
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title={title} />

      <KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
        <ScrollView
          ref={scrollRef}
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
          keyboardShouldPersistTaps="handled"
          keyboardDismissMode="interactive"
          showsVerticalScrollIndicator={false}
        >
          {renderField('fullName', 'Full name', {
            placeholder: 'Name of the person receiving the order',
            autoCapitalize: 'words',
            autoComplete: 'name',
            textContentType: 'name',
            maxLength: 80,
          })}
          {renderField('phone', 'Mobile number', {
            placeholder: '10-digit mobile number',
            keyboardType: 'number-pad',
            autoComplete: 'tel',
            textContentType: 'telephoneNumber',
            prefix: '+91',
            maxLength: 14,
          })}
          {renderField('postalCode', 'PIN code', {
            placeholder: '6-digit PIN code',
            keyboardType: 'number-pad',
            autoComplete: 'postal-code',
            textContentType: 'postalCode',
            maxLength: 6,
          })}
          {renderField('line1', 'House no., building, street', {
            placeholder: 'e.g. 12B, Lake View Apartments, MG Road',
            autoCapitalize: 'words',
            autoComplete: 'street-address',
            maxLength: 120,
          })}
          {renderField('line2', 'Area, locality', {
            optional: true,
            placeholder: 'Area or locality',
            autoCapitalize: 'words',
            maxLength: 120,
          })}
          {renderField('landmark', 'Landmark', {
            optional: true,
            placeholder: 'e.g. Opposite City Mall',
            autoCapitalize: 'words',
            maxLength: 80,
          })}
          <View
            style={styles.row}
            onLayout={(e) => {
              fieldOffsets.current.city = e.nativeEvent.layout.y;
              fieldOffsets.current.state = e.nativeEvent.layout.y;
            }}
          >
            <View style={styles.rowItem}>
              {renderField('city', 'City', {
                placeholder: 'City',
                autoCapitalize: 'words',
                textContentType: 'addressCity',
                maxLength: 60,
              })}
            </View>
            <View style={styles.rowItem}>
              {renderField('state', 'State', {
                placeholder: 'State',
                autoCapitalize: 'words',
                textContentType: 'addressState',
                maxLength: 60,
              })}
            </View>
          </View>

          <Text style={[styles.label, { color: colors.text }]}>Save as</Text>
          <View style={styles.chipRow}>
            {LABELS.map((option) => {
              const selected = option === label;
              return (
                <TouchableOpacity
                  key={option}
                  onPress={() => setLabel(option)}
                  disabled={isSaving}
                  activeOpacity={0.8}
                  style={[
                    styles.chip,
                    {
                      backgroundColor: selected ? colors.text : colors.background,
                      borderColor: selected ? colors.text : colors.border,
                    },
                  ]}
                  accessibilityRole="radio"
                  accessibilityState={{ selected }}
                >
                  <Ionicons
                    name={option === 'Home' ? 'home-outline' : option === 'Work' ? 'briefcase-outline' : 'location-outline'}
                    size={16}
                    color={selected ? colors.background : colors.text}
                  />
                  <Text style={[styles.chipText, { color: selected ? colors.background : colors.text }]}>{option}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          <View style={[styles.switchRow, { borderColor: colors.border }]}>
            <View style={styles.switchTextWrap}>
              <Text style={[styles.switchTitle, { color: colors.text }]}>Set as default</Text>
              <Text style={[styles.switchNote, { color: colors.textSecondary }]}>
                {wasDefault
                  ? 'This is your default address. Make another address the default to change it.'
                  : 'Used automatically at checkout.'}
              </Text>
            </View>
            <Switch
              value={isDefault}
              onValueChange={setIsDefault}
              disabled={isSaving || wasDefault}
              trackColor={{ false: isDark ? '#3A3A3A' : '#D4D4D8', true: colors.text }}
              thumbColor={Platform.OS === 'android' ? (isDefault ? colors.background : '#F4F4F5') : undefined}
              ios_backgroundColor={isDark ? '#3A3A3A' : '#D4D4D8'}
            />
          </View>

          {!!formError && (
            <View style={[styles.formError, { backgroundColor: colors.errorLight, borderColor: colors.error }]}>
              <Text style={[styles.formErrorText, { color: colors.error }]}>{formError}</Text>
            </View>
          )}

          <TouchableOpacity
            onPress={handleSave}
            disabled={isSaving}
            activeOpacity={0.85}
            style={[styles.saveButton, { backgroundColor: colors.text }, isSaving ? styles.dimmed : null]}
          >
            {isSaving ? (
              <ActivityIndicator color={colors.background} />
            ) : (
              <Text style={[styles.saveButtonText, { color: colors.background }]}>
                {isEdit ? 'Save changes' : 'Save address'}
              </Text>
            )}
          </TouchableOpacity>
        </ScrollView>
      </KeyboardAvoidingView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  flex: { flex: 1 },
  loader: { marginTop: 60 },
  content: { paddingHorizontal: 20, paddingTop: 8 },
  fieldGroup: { marginBottom: 16 },
  label: { fontSize: 14, fontFamily: 'Inter_600SemiBold', marginBottom: 8 },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    height: 52,
    paddingHorizontal: 16,
  },
  prefix: { fontSize: 15, fontFamily: 'Inter_500Medium', marginRight: 8 },
  input: { flex: 1, height: '100%', fontSize: 15, fontFamily: 'Inter_400Regular' },
  errorText: { fontSize: 12, fontFamily: 'Inter_500Medium', marginTop: 6 },
  row: { flexDirection: 'row', gap: 12 },
  rowItem: { flex: 1 },
  chipRow: { flexDirection: 'row', gap: 10, marginBottom: 20 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 16,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
  },
  chipText: { fontSize: 14, fontFamily: 'Inter_500Medium' },
  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderRadius: 12,
    padding: 16,
    marginBottom: 20,
  },
  switchTextWrap: { flex: 1, marginRight: 12 },
  switchTitle: { fontSize: 15, fontFamily: 'Inter_600SemiBold' },
  switchNote: { fontSize: 13, fontFamily: 'Inter_400Regular', marginTop: 2, lineHeight: 18 },
  formError: { borderWidth: 1, borderRadius: 12, padding: 12, marginBottom: 16 },
  formErrorText: { fontSize: 13, fontFamily: 'Inter_500Medium', textAlign: 'center' },
  saveButton: { height: 52, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  saveButtonText: { fontSize: 16, fontFamily: 'Inter_500Medium' },
  dimmed: { opacity: 0.6 },
});
