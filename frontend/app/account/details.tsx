import React, { useState } from 'react';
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
  TextInputProps,
} from 'react-native';
import { Image } from 'expo-image';
import { Ionicons } from '@expo/vector-icons';
import * as ImagePicker from 'expo-image-picker';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../../src/components/shared/Header';
import useTheme from '../../src/hooks/useTheme';
import useAuth from '../../src/hooks/useAuth';
import useLogout from '../../src/modules/auth/hooks/useLogout';
import { useAuthStore } from '../../src/store/useAuthStore';
import userService from '../../src/api/services/user.service';
import { getErrorMessage } from '../../src/utils/errorHandler';
import { getInitials } from '../../src/utils/formatters';

/** Mirrors the backend password rules so most mistakes are caught before the request */
const validateNewPassword = (password: string): string | null => {
  if (password.length < 8) return 'Use at least 8 characters.';
  if (!/[a-z]/.test(password)) return 'Add a lowercase letter.';
  if (!/[A-Z]/.test(password)) return 'Add an uppercase letter.';
  if (!/[0-9]/.test(password)) return 'Add a number.';
  if (!/[^A-Za-z0-9]/.test(password)) return 'Add a special character, like ! or @.';
  return null;
};

type PasswordField = 'current' | 'next' | 'confirm';

export default function AccountDetailsScreen() {
  const { colors, isDark } = useTheme();
  const insets = useSafeAreaInsets();
  const { user, updateProfile } = useAuth();
  const { logout } = useLogout();

  // Name
  const [name, setName] = useState(user?.name || '');
  const [nameError, setNameError] = useState<string | null>(null);
  const [isSavingName, setIsSavingName] = useState(false);

  // Photo
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);
  const [photoFailed, setPhotoFailed] = useState(false);

  // Password
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [passwordErrors, setPasswordErrors] = useState<Partial<Record<PasswordField, string>>>({});
  const [visiblePasswords, setVisiblePasswords] = useState<Record<PasswordField, boolean>>({
    current: false,
    next: false,
    confirm: false,
  });
  const [isChangingPassword, setIsChangingPassword] = useState(false);

  // Delete
  const [isDeleting, setIsDeleting] = useState(false);

  const trimmedName = name.trim();
  const nameChanged = !!user && trimmedName !== user.name;
  const photoUri = user?.profileImageUrl || user?.avatar || '';
  const showPhoto = !!photoUri && !photoFailed;
  const isBusy = isSavingName || isUploadingPhoto || isChangingPassword || isDeleting;

  const handleSaveName = async () => {
    if (isSavingName || !user) return;
    if (trimmedName.length < 2) {
      setNameError('Name must be at least 2 characters.');
      return;
    }
    if (trimmedName.length > 60) {
      setNameError('Name must be 60 characters or fewer.');
      return;
    }
    setNameError(null);
    setIsSavingName(true);
    try {
      const res = await userService.updateProfile({ name: trimmedName });
      updateProfile(res.data ? { ...user, ...res.data } : { ...user, name: trimmedName });
      setName(res.data?.name || trimmedName);
      Alert.alert('Saved', 'Your name has been updated.');
    } catch (error) {
      setNameError(getErrorMessage(error));
    } finally {
      setIsSavingName(false);
    }
  };

  const pickAndUploadPhoto = async (useCamera: boolean) => {
    try {
      const permission = useCamera
        ? await ImagePicker.requestCameraPermissionsAsync()
        : await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        Alert.alert(
          'Permission needed',
          `Allow FreeBie to use your ${useCamera ? 'camera' : 'photos'} in your phone settings to change your photo.`
        );
        return;
      }

      const options: ImagePicker.ImagePickerOptions = {
        mediaTypes: ['images'],
        allowsEditing: true,
        aspect: [1, 1],
        quality: 0.8,
      };
      const result = useCamera
        ? await ImagePicker.launchCameraAsync(options)
        : await ImagePicker.launchImageLibraryAsync(options);
      if (result.canceled || !result.assets?.length) return;

      setIsUploadingPhoto(true);
      const res = await userService.uploadProfileImage(result.assets[0].uri);
      // Read the latest user: the render-time `user` can be stale after the awaits above
      const current = useAuthStore.getState().user;
      if (current && res.data?.profileImageUrl) {
        updateProfile({ ...current, profileImageUrl: res.data.profileImageUrl });
        setPhotoFailed(false);
      }
    } catch (error) {
      Alert.alert('Could not update photo', getErrorMessage(error));
    } finally {
      setIsUploadingPhoto(false);
    }
  };

  const handleChangePhoto = () => {
    if (isUploadingPhoto) return;
    Alert.alert('Profile photo', undefined, [
      { text: 'Take photo', onPress: () => pickAndUploadPhoto(true) },
      { text: 'Choose from gallery', onPress: () => pickAndUploadPhoto(false) },
      { text: 'Cancel', style: 'cancel' },
    ]);
  };

  const handleChangePassword = async () => {
    if (isChangingPassword) return;
    const errors: Partial<Record<PasswordField, string>> = {};
    if (!currentPassword) errors.current = 'Enter your current password.';
    const ruleError = validateNewPassword(newPassword);
    if (!newPassword) errors.next = 'Enter a new password.';
    else if (ruleError) errors.next = ruleError;
    else if (newPassword === currentPassword) errors.next = 'Choose a password different from your current one.';
    if (!confirmPassword) errors.confirm = 'Re-enter the new password.';
    else if (confirmPassword !== newPassword) errors.confirm = 'Passwords do not match.';
    setPasswordErrors(errors);
    if (Object.keys(errors).length > 0) return;

    setIsChangingPassword(true);
    try {
      await userService.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      Alert.alert(
        'Password changed',
        'You have been signed out on all devices. Log in again with your new password.'
      );
      await logout();
    } catch (error) {
      const message = getErrorMessage(error);
      if (/current password/i.test(message)) {
        setPasswordErrors({ current: message });
      } else {
        setPasswordErrors({ next: message });
      }
    } finally {
      setIsChangingPassword(false);
    }
  };

  const deleteAccount = async () => {
    setIsDeleting(true);
    try {
      await userService.deleteAccount();
      Alert.alert('Account deleted', 'Your FreeBie account has been deleted.');
      await logout();
    } catch (error) {
      Alert.alert('Could not delete account', getErrorMessage(error));
    } finally {
      setIsDeleting(false);
    }
  };

  const handleDeleteAccount = () => {
    if (isDeleting) return;
    Alert.alert(
      'Delete account?',
      'This removes your profile, cart, wishlist, saved addresses, wardrobe, try-on photos and chats. Order records are kept for accounting.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Continue',
          style: 'destructive',
          onPress: () =>
            Alert.alert(
              'This cannot be undone',
              'Your account will be deleted permanently and you will be logged out.',
              [
                { text: 'Keep account', style: 'cancel' },
                { text: 'Delete account', style: 'destructive', onPress: deleteAccount },
              ]
            ),
        },
      ]
    );
  };

  const inputContainerStyle = (hasError: boolean) => [
    styles.inputContainer,
    {
      borderColor: hasError ? colors.error : colors.border,
      backgroundColor: colors.background,
    },
  ];

  const renderPasswordInput = (
    field: PasswordField,
    label: string,
    value: string,
    onChange: (text: string) => void,
    extra?: TextInputProps
  ) => (
    <View style={styles.fieldGroup}>
      <Text style={[styles.label, { color: colors.text }]}>{label}</Text>
      <View style={inputContainerStyle(!!passwordErrors[field])}>
        <TextInput
          value={value}
          onChangeText={(text) => {
            onChange(text);
            if (passwordErrors[field]) setPasswordErrors((prev) => ({ ...prev, [field]: undefined }));
          }}
          secureTextEntry={!visiblePasswords[field]}
          autoCapitalize="none"
          autoCorrect={false}
          editable={!isChangingPassword}
          placeholderTextColor={colors.textTertiary}
          style={[styles.input, { color: colors.text }]}
          {...extra}
        />
        <TouchableOpacity
          onPress={() => setVisiblePasswords((prev) => ({ ...prev, [field]: !prev[field] }))}
          style={styles.eyeButton}
          hitSlop={8}
          accessibilityLabel={visiblePasswords[field] ? 'Hide password' : 'Show password'}
        >
          <Ionicons
            name={visiblePasswords[field] ? 'eye-off-outline' : 'eye-outline'}
            size={20}
            color={colors.textTertiary}
          />
        </TouchableOpacity>
      </View>
      {!!passwordErrors[field] && (
        <Text style={[styles.errorText, { color: colors.error }]}>{passwordErrors[field]}</Text>
      )}
    </View>
  );

  const primaryButtonStyle = (enabled: boolean) => [
    styles.primaryButton,
    { backgroundColor: enabled ? colors.text : isDark ? '#2A2A2A' : '#E5E5EA' },
  ];
  const primaryButtonTextColor = (enabled: boolean) => (enabled ? colors.background : colors.textTertiary);

  const canSaveName = nameChanged && !isSavingName;
  const canChangePassword = !isChangingPassword && !!currentPassword && !!newPassword && !!confirmPassword;

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="My Details" />

      <KeyboardAvoidingView
        style={styles.flex}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView
          contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 40 }]}
          keyboardShouldPersistTaps="handled"
          showsVerticalScrollIndicator={false}
        >
          {/* Photo */}
          <View style={styles.photoSection}>
            <TouchableOpacity
              onPress={handleChangePhoto}
              activeOpacity={0.8}
              disabled={isUploadingPhoto}
              style={[styles.photo, { backgroundColor: colors.surface, borderColor: colors.border }]}
              accessibilityLabel="Change profile photo"
            >
              {showPhoto ? (
                <Image
                  source={{ uri: photoUri }}
                  style={styles.photoImage}
                  contentFit="cover"
                  transition={200}
                  onError={() => setPhotoFailed(true)}
                />
              ) : (
                <Text style={[styles.initials, { color: colors.text }]}>
                  {getInitials(user?.name || '') || '?'}
                </Text>
              )}
              {isUploadingPhoto && (
                <View style={styles.photoOverlay}>
                  <ActivityIndicator color="#FFFFFF" />
                </View>
              )}
            </TouchableOpacity>
            <TouchableOpacity onPress={handleChangePhoto} disabled={isUploadingPhoto} hitSlop={8}>
              <Text style={[styles.linkText, { color: colors.text }, isUploadingPhoto ? styles.dimmed : null]}>
                {isUploadingPhoto ? 'Uploading...' : 'Change photo'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Name & email */}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Profile</Text>
          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Name</Text>
            <View style={inputContainerStyle(!!nameError)}>
              <TextInput
                value={name}
                onChangeText={(text) => {
                  setName(text);
                  if (nameError) setNameError(null);
                }}
                placeholder="Your name"
                placeholderTextColor={colors.textTertiary}
                autoCapitalize="words"
                autoComplete="name"
                maxLength={60}
                editable={!isSavingName}
                returnKeyType="done"
                onSubmitEditing={canSaveName ? handleSaveName : undefined}
                style={[styles.input, { color: colors.text }]}
              />
            </View>
            {!!nameError && <Text style={[styles.errorText, { color: colors.error }]}>{nameError}</Text>}
          </View>

          <View style={styles.fieldGroup}>
            <Text style={[styles.label, { color: colors.text }]}>Email</Text>
            <View style={[styles.inputContainer, { borderColor: colors.border, backgroundColor: colors.surface }]}>
              <Text style={[styles.readOnlyText, { color: colors.textSecondary }]} numberOfLines={1}>
                {user?.email || ''}
              </Text>
            </View>
            <Text style={[styles.hintText, { color: colors.textSecondary }]}>Email can't be changed.</Text>
          </View>

          <TouchableOpacity
            onPress={handleSaveName}
            disabled={!canSaveName}
            activeOpacity={0.85}
            style={primaryButtonStyle(canSaveName)}
          >
            {isSavingName ? (
              <ActivityIndicator color={colors.background} />
            ) : (
              <Text style={[styles.primaryButtonText, { color: primaryButtonTextColor(canSaveName) }]}>
                Save name
              </Text>
            )}
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Password */}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Change password</Text>
          <Text style={[styles.sectionNote, { color: colors.textSecondary }]}>
            At least 8 characters with an uppercase letter, a lowercase letter, a number and a special character.
            You'll be logged out on all devices after the change.
          </Text>

          {renderPasswordInput('current', 'Current password', currentPassword, setCurrentPassword, {
            placeholder: 'Current password',
            autoComplete: 'current-password',
            textContentType: 'password',
          })}
          {renderPasswordInput('next', 'New password', newPassword, setNewPassword, {
            placeholder: 'New password',
            autoComplete: 'new-password',
            textContentType: 'newPassword',
          })}
          {renderPasswordInput('confirm', 'Confirm new password', confirmPassword, setConfirmPassword, {
            placeholder: 'Re-enter new password',
            autoComplete: 'new-password',
            textContentType: 'newPassword',
          })}

          <TouchableOpacity
            onPress={handleChangePassword}
            disabled={!canChangePassword}
            activeOpacity={0.85}
            style={primaryButtonStyle(canChangePassword)}
          >
            {isChangingPassword ? (
              <ActivityIndicator color={colors.background} />
            ) : (
              <Text style={[styles.primaryButtonText, { color: primaryButtonTextColor(canChangePassword) }]}>
                Update password
              </Text>
            )}
          </TouchableOpacity>

          <View style={[styles.divider, { backgroundColor: colors.border }]} />

          {/* Delete */}
          <Text style={[styles.sectionTitle, { color: colors.text }]}>Delete account</Text>
          <Text style={[styles.sectionNote, { color: colors.textSecondary }]}>
            Permanently removes your account, cart, wishlist, addresses, wardrobe and chats.
          </Text>
          <TouchableOpacity
            onPress={handleDeleteAccount}
            disabled={isDeleting || isBusy}
            activeOpacity={0.85}
            style={[styles.deleteButton, { borderColor: colors.error }, isDeleting || isBusy ? styles.dimmed : null]}
          >
            {isDeleting ? (
              <ActivityIndicator color={colors.error} />
            ) : (
              <Text style={[styles.deleteButtonText, { color: colors.error }]}>Delete account</Text>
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
  content: { paddingHorizontal: 20, paddingTop: 8 },
  photoSection: { alignItems: 'center', marginBottom: 28 },
  photo: {
    width: 96,
    height: 96,
    borderRadius: 48,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 12,
  },
  photoImage: { width: '100%', height: '100%' },
  photoOverlay: {
    ...StyleSheet.absoluteFill,
    backgroundColor: 'rgba(0,0,0,0.45)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: { fontSize: 32, fontFamily: 'Inter_600SemiBold' },
  linkText: { fontSize: 15, fontFamily: 'Inter_600SemiBold', textDecorationLine: 'underline' },
  sectionTitle: { fontSize: 18, fontFamily: 'Inter_600SemiBold', marginBottom: 8 },
  sectionNote: { fontSize: 13, fontFamily: 'Inter_400Regular', lineHeight: 19, marginBottom: 16 },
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
  input: { flex: 1, height: '100%', fontSize: 15, fontFamily: 'Inter_400Regular' },
  readOnlyText: { flex: 1, fontSize: 15, fontFamily: 'Inter_400Regular' },
  eyeButton: { marginLeft: 10 },
  errorText: { fontSize: 12, fontFamily: 'Inter_500Medium', marginTop: 6 },
  hintText: { fontSize: 12, fontFamily: 'Inter_400Regular', marginTop: 6 },
  primaryButton: {
    height: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 4,
  },
  primaryButtonText: { fontSize: 16, fontFamily: 'Inter_500Medium' },
  divider: { height: 1, marginVertical: 28, opacity: 0.6 },
  deleteButton: {
    height: 52,
    borderRadius: 12,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  deleteButtonText: { fontSize: 16, fontFamily: 'Inter_500Medium' },
  dimmed: { opacity: 0.5 },
});
