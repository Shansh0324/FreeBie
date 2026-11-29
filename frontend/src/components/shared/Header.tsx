import React, { useEffect } from 'react';
import { View, Text, Pressable, Image, StyleSheet, StyleProp, ViewStyle } from 'react-native';
import { useRouter } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Feather } from '@expo/vector-icons';
import useTheme from '../../hooks/useTheme';
import { useNotificationStore } from '../../store/useNotificationStore';

interface NotificationBellProps {
  style?: StyleProp<ViewStyle>;
  size?: number;
}

/** Bell icon that opens the notifications screen and shows the unread count */
export const NotificationBell: React.FC<NotificationBellProps> = ({ style, size = 24 }) => {
  const router = useRouter();
  const { colors } = useTheme();
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const refreshUnreadCount = useNotificationStore((s) => s.refreshUnreadCount);

  useEffect(() => {
    refreshUnreadCount();
  }, [refreshUnreadCount]);

  const label = unreadCount > 99 ? '99+' : String(unreadCount);

  return (
    <Pressable
      style={style}
      onPress={() => router.push('/notifications')}
      hitSlop={6}
      accessibilityRole="button"
      accessibilityLabel={unreadCount > 0 ? `Notifications, ${unreadCount} unread` : 'Notifications'}
    >
      <View>
        <Feather name="bell" size={size} color={colors.text} />
        {unreadCount > 0 && (
          <View
            style={[
              styles.badge,
              { backgroundColor: colors.text, borderColor: colors.background },
              label.length > 1 ? styles.badgeWide : null,
            ]}
          >
            <Text style={[styles.badgeText, { color: colors.background }]}>{label}</Text>
          </View>
        )}
      </View>
    </Pressable>
  );
};

interface HeaderProps {
  title: string;
  showBell?: boolean;
  onBackPress?: () => void;
}

export const Header: React.FC<HeaderProps> = ({ title, showBell = false, onBackPress }) => {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();

  return (
    <View style={[styles.header, { paddingTop: insets.top + 8, backgroundColor: colors.background }]}>
      <Pressable
        style={styles.headerButton}
        onPress={() => {
          if (onBackPress) {
            onBackPress();
          } else if (router.canGoBack()) {
            router.back();
          } else {
            router.replace('/');
          }
        }}
      >
        <Image source={require('../../../assets/arrow.png')} style={{ width: 24, height: 24, tintColor: colors.text }} resizeMode="contain" />
      </Pressable>

      <Text style={[styles.headerTitle, { color: colors.text }]}>{title}</Text>

      {showBell ? (
        <NotificationBell style={styles.headerButton} />
      ) : (
        <View style={styles.headerButton} />
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 10,
    paddingBottom: 10,
  },
  headerTitle: {
    fontSize: 25,
    fontFamily: 'Inter_600Medium',
  },
  headerButton: {
    width: 44,
    height: 44,
    justifyContent: 'center',
    alignItems: 'center',
  },
  badge: {
    position: 'absolute',
    top: -5,
    right: -7,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeWide: {
    paddingHorizontal: 4,
  },
  badgeText: {
    fontSize: 9,
    fontFamily: 'Inter_700Bold',
    lineHeight: 11,
  },
});

export default Header;
