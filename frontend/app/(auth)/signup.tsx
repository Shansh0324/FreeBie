import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Dimensions,
  ScrollView,
} from 'react-native';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';

import { signupSchema, SignupInput } from '../../src/modules/auth/schemas/auth.schemas';
import useSignup from '../../src/modules/auth/hooks/useSignup';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CONTENT_WIDTH_PERCENT = 0.9;
const CONTENT_WIDTH = SCREEN_WIDTH * CONTENT_WIDTH_PERCENT;

export default function SignupScreen() {
  const router = useRouter();
  const { signup, isLoading } = useSignup();
  
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);

  const {
    control,
    handleSubmit,
    formState: { isValid },
  } = useForm<SignupInput>({
    resolver: zodResolver(signupSchema),
    mode: 'onChange',
    defaultValues: {
      name: '',
      email: '',
      password: '',
      terms: true,
    },
  });

  const onSubmit = async (data: SignupInput) => {
    setErrorMessage(null);
    setFieldErrors({});

    const result = await signup(data);

    if (result.success) {
      router.push({ pathname: '/(auth)/verify-email', params: { email: data.email } });
      return;
    }

    if (result.fieldErrors) {
      setFieldErrors(result.fieldErrors);
    }
    setErrorMessage(result.error || 'Registration failed. Please try again.');
  };

  const getFieldError = (field: string, formError?: string) =>
    fieldErrors[field] || formError;

  return (
    <>
      <ScrollView 
        style={{ flex: 1, backgroundColor: '#FFFFFF' }} 
        contentContainerStyle={{ flexGrow: 1 }} 
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <View style={styles.page}>
          <View style={styles.content}>
            <View style={styles.headerBlock}>
              <Text style={styles.title}>Create an account</Text>
              <Text style={styles.subtitle}>Let's create your account.</Text>
            </View>

            {errorMessage ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <View style={styles.formContainer}>
              <View style={styles.inputGroup}>
                <Text style={styles.label}>Full Name</Text>
                <Controller
                  control={control}
                  name="name"
                  render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
                    <View>
                      <View
                        style={[
                          styles.textInputContainer,
                          getFieldError('name', error?.message) ? styles.textInputError : null,
                        ]}
                      >
                        <TextInput
                          onBlur={onBlur}
                          onChangeText={onChange}
                          value={value}
                          placeholder="Enter your full name"
                          placeholderTextColor="#A3A3A3"
                          style={styles.textInput}
                          autoCapitalize="words"
                          autoComplete="name"
                        />
                      </View>
                      {getFieldError('name', error?.message) ? (
                        <Text style={styles.errorLabel}>
                          {getFieldError('name', error?.message)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Email</Text>
                <Controller
                  control={control}
                  name="email"
                  render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
                    <View>
                      <View
                        style={[
                          styles.textInputContainer,
                          getFieldError('email', error?.message) ? styles.textInputError : null,
                        ]}
                      >
                        <TextInput
                          onBlur={onBlur}
                          onChangeText={onChange}
                          value={value}
                          placeholder="Enter your email address"
                          placeholderTextColor="#A3A3A3"
                          keyboardType="email-address"
                          style={styles.textInput}
                          autoCapitalize="none"
                          autoComplete="email"
                        />
                      </View>
                      {getFieldError('email', error?.message) ? (
                        <Text style={styles.errorLabel}>
                          {getFieldError('email', error?.message)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                />
              </View>

              <View style={styles.inputGroup}>
                <Text style={styles.label}>Password</Text>
                <Controller
                  control={control}
                  name="password"
                  render={({ field: { onChange, onBlur, value }, fieldState: { error } }) => (
                    <View>
                      <View
                        style={[
                          styles.textInputContainer,
                          getFieldError('password', error?.message) ? styles.textInputError : null,
                        ]}
                      >
                        <TextInput
                          onBlur={onBlur}
                          onChangeText={onChange}
                          value={value}
                          placeholder="Enter your password"
                          placeholderTextColor="#A3A3A3"
                          secureTextEntry={!isPasswordVisible}
                          style={styles.textInput}
                          autoCapitalize="none"
                          autoComplete="password"
                        />
                        <TouchableOpacity
                          onPress={() => setIsPasswordVisible((v) => !v)}
                          activeOpacity={0.7}
                          style={styles.eyeIcon}
                        >
                          {isPasswordVisible ? (
                            <EyeOff size={20} color="#A3A3A3" />
                          ) : (
                            <Eye size={20} color="#A3A3A3" />
                          )}
                        </TouchableOpacity>
                      </View>
                      {getFieldError('password', error?.message) ? (
                        <Text style={styles.errorLabel}>
                          {getFieldError('password', error?.message)}
                        </Text>
                      ) : null}
                    </View>
                  )}
                />
              </View>

              <TouchableOpacity
                onPress={handleSubmit(onSubmit)}
                disabled={isLoading || !isValid}
                activeOpacity={0.85}
                style={[
                  styles.submitButton,
                  isValid && !isLoading ? styles.submitButtonActive : styles.submitButtonDisabled,
                ]}
              >
                {isLoading ? (
                  <Text style={styles.submitButtonText}>Creating Account...</Text>
                ) : (
                  <Text style={styles.submitButtonText}>Create Account</Text>
                )}
              </TouchableOpacity>

              {/* Flexible spacer to push footer down */}
              <View style={{ flex: 1, minHeight: 20 }} />

              <View style={styles.footerContainer}>
                <Text style={styles.footerText}>
                  Already have an account?{' '}
                  <Text
                    onPress={() => router.push('/(auth)/login')}
                    style={styles.joinLink}
                  >
                    Login
                  </Text>
                </Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Global Loading Overlay */}
      {isLoading && (
        <View style={[StyleSheet.absoluteFill, {
          backgroundColor: 'rgba(0, 0, 0, 0.4)',
          justifyContent: 'center',
          alignItems: 'center',
          zIndex: 9999,
          elevation: 9999,
        }]}>
          <View style={{
            backgroundColor: '#FFFFFF',
            borderRadius: 16,
            padding: 24,
            alignItems: 'center',
            shadowColor: '#000000',
            shadowOffset: { width: 0, height: 4 },
            shadowOpacity: 0.1,
            shadowRadius: 12,
            elevation: 8,
          }}>
            <ActivityIndicator size="large" color="#000000" />
            <Text style={{
              marginTop: 16,
              fontFamily: 'Inter_500Medium',
              fontSize: 14,
              color: '#000000',
            }}>
              Please wait...
            </Text>
          </View>
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  page: {
    flex: 1,
    backgroundColor: '#FFFFFF',
    alignItems: 'center',
    paddingTop: 82,
    paddingBottom: 40,
  },
  content: {
    width: CONTENT_WIDTH,
    maxWidth: CONTENT_WIDTH,
    alignSelf: 'center',
    flex: 1,
  },
  headerBlock: {
    marginBottom: 28,
    width: '100%',
  },
  title: {
    fontFamily: 'Inter_600Medium',
    fontSize: 28,
    color: '#000000',
    letterSpacing: -1,
  },
  subtitle: {
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: '#A3A3A3',
    marginTop: 8,
  },
  errorContainer: {
    backgroundColor: '#FEF2F2',
    borderColor: '#FECACA',
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginBottom: 16,
    width: '100%',
  },
  errorText: {
    fontSize: 12,
    color: '#DC2626',
    textAlign: 'center',
    fontFamily: 'Inter_500Medium',
  },
  formContainer: {
    width: '100%',
    flex: 1,
  },
  inputGroup: {
    marginBottom: 20,
    width: '100%',
  },
  label: {
    fontFamily: 'Inter_600SemiBold',
    fontSize: 14,
    color: '#000000',
    marginBottom: 8,
  },
  textInputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    borderWidth: 1,
    borderColor: '#E5E5EA',
    borderRadius: 12,
    backgroundColor: '#FFFFFF',
    height: 52,
    paddingHorizontal: 16,
    width: '100%',
  },
  textInputError: {
    borderColor: '#EF4444',
  },
  textInput: {
    flex: 1,
    fontFamily: 'Inter_400Regular',
    fontSize: 15,
    color: '#000000',
    height: '100%',
  },
  eyeIcon: {
    marginLeft: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  errorLabel: {
    fontFamily: 'Inter_500Medium',
    fontSize: 12,
    color: '#EF4444',
    marginTop: 4,
  },
  submitButton: {
    width: '100%',
    height: 52,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 32,
    marginTop: 10,
  },
  submitButtonActive: {
    backgroundColor: '#181A1A',
  },
  submitButtonDisabled: {
    backgroundColor: '#E5E5EA',
  },
  submitButtonText: {
    fontFamily: 'Inter_500Medium',
    fontSize: 16,
    color: '#FFFFFF',
  },
  footerContainer: {
    width: '100%',
    alignItems: 'center',
    marginTop: 20,
    paddingBottom: 10,
  },
  footerText: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#A3A3A3',
  },
  joinLink: {
    fontFamily: 'Inter_600SemiBold',
    color: '#000000',
  },
});
