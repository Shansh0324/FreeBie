import React, { useState } from 'react';
import {
  View,
  Text,
  TouchableOpacity,
  TextInput,
  StyleSheet,
  ActivityIndicator,
  Alert,
  Dimensions,
  ScrollView,
} from 'react-native';
import { useForm, Controller } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useRouter } from 'expo-router';
import { Eye, EyeOff } from 'lucide-react-native';

import { loginSchema, LoginInput } from '../../src/modules/auth/schemas/auth.schemas';
import useLogin from '../../src/modules/auth/hooks/useLogin';
import SuccessModal from '../../src/components/ui/SuccessModal';
import ErrorModal from '../../src/components/ui/ErrorModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const CONTENT_WIDTH_PERCENT = 0.9;
const CONTENT_WIDTH = SCREEN_WIDTH * CONTENT_WIDTH_PERCENT;

export default function LoginScreen() {
  const router = useRouter();
  const { login, commitLogin, isLoading } = useLogin();

  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [isPasswordVisible, setIsPasswordVisible] = useState(false);
  const [showSuccessModal, setShowSuccessModal] = useState(false);
  const [showErrorModal, setShowErrorModal] = useState(false);
  const [errorModalMessage, setErrorModalMessage] = useState('');
  const [loginUserName, setLoginUserName] = useState('');
  const [authData, setAuthData] = useState<{ user: any; tokens: any } | null>(null);

  const {
    control,
    handleSubmit,
    formState: { isValid },
  } = useForm<LoginInput>({
    resolver: zodResolver(loginSchema),
    mode: 'onChange',
    defaultValues: {
      email: '',
      password: '',
    },
  });

  const onSubmit = async (data: LoginInput) => {
    setErrorMessage(null);
    setFieldErrors({});
    const result = await login(data);

    if (result.success) {
      setLoginUserName(result.user?.name || 'User');
      setAuthData({ user: result.user, tokens: result.tokens });
      setShowSuccessModal(true);
      return;
    }

    if (!result.success) {
      if (result.error?.includes('verify') || result.error?.includes('verified')) {
        Alert.alert(
          'Email Verification Required',
          'Your account is registered but email verification is pending. Let\'s verify it.',
          [
            {
              text: 'Verify Now',
              onPress: () => router.push({ pathname: '/(auth)/verify-email', params: { email: data.email } }),
            },
          ]
        );
      } else {
        // Show error modal for incorrect password or other errors
        setErrorModalMessage(result.error || 'Incorrect email or password. Please try again.');
        setShowErrorModal(true);
      }
    }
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
              <Text style={styles.title}>Login to your account</Text>
              <Text style={styles.subtitle}>It's great to see you again.</Text>
            </View>

            {errorMessage ? (
              <View style={styles.errorContainer}>
                <Text style={styles.errorText}>{errorMessage}</Text>
              </View>
            ) : null}

            <View style={styles.formContainer}>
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

              <View style={styles.forgotPasswordBlock}>
                <Text style={styles.forgotPasswordNormal}>
                  Forgot your password?{' '}
                  <Text
                    style={styles.forgotPasswordLink}
                    onPress={() => router.push('/(auth)/forgot-password')}
                  >
                    Reset your password
                  </Text>
                </Text>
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
                  <Text style={styles.submitButtonText}>Logging In...</Text>
                ) : (
                  <Text style={styles.submitButtonText}>Login</Text>
                )}
              </TouchableOpacity>

              {/* Flexible spacer to push footer down */}
              <View style={{ flex: 1, minHeight: 20 }} />

              <View style={styles.footerContainer}>
                <Text style={styles.footerText}>
                  Don't have an account?{' '}
                  <Text
                    onPress={() => router.push('/(auth)/signup')}
                    style={styles.joinLink}
                  >
                    Join
                  </Text>
                </Text>
              </View>
            </View>
          </View>
        </View>
      </ScrollView>

      {/* Success Modal */}
      <SuccessModal
        visible={showSuccessModal}
        title="Login Successful!"
        message={`Welcome back, ${loginUserName}! You're all set to explore.`}
        buttonText="Continue"
        onButtonPress={() => {
          setShowSuccessModal(false);
          if (authData) {
            commitLogin(authData.user, authData.tokens);
          }
        }}
      />
      {/* Error Modal */}
      <ErrorModal
        visible={showErrorModal}
        title="Login Failed"
        message={errorModalMessage}
        buttonText="Try Again"
        onButtonPress={() => setShowErrorModal(false)}
      />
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
  forgotPasswordBlock: {
    marginBottom: 24,
    alignItems: 'flex-start',
  },
  forgotPasswordNormal: {
    fontFamily: 'Inter_400Regular',
    fontSize: 14,
    color: '#A3A3A3',
  },
  forgotPasswordLink: {
    fontFamily: 'Inter_500Medium',
    color: '#000000',
    textDecorationLine: 'underline',
  },
  submitButton: {
    width: '100%',
    height: 52,
    borderRadius: 8,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 32,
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
