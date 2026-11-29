import React, { useCallback, useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Alert, Image as RNImage } from 'react-native';
import { Image } from 'expo-image';
import { Package, Contact, Bell, HelpCircle, LogOut, ChevronRight, Shirt, Ruler, PersonStanding } from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import useTheme from '../../src/hooks/useTheme';
import useAuth from '../../src/hooks/useAuth';
import useLogout from '../../src/modules/auth/hooks/useLogout';
import Header from '../../src/components/shared/Header';
import userService from '../../src/api/services/user.service';
import { useNotificationStore } from '../../src/store/useNotificationStore';
import { getInitials } from '../../src/utils/formatters';

export default function ProfileScreen() {
  const { colors } = useTheme();
  const router = useRouter();
  const { user, updateProfile } = useAuth();
  const { logout } = useLogout();
  const unreadCount = useNotificationStore((s) => s.unreadCount);
  const refreshUnreadCount = useNotificationStore((s) => s.refreshUnreadCount);
  const [photoFailed, setPhotoFailed] = useState(false);
  const [isLoggingOut, setIsLoggingOut] = useState(false);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      refreshUnreadCount();
      userService
        .getProfile()
        .then((res) => {
          if (isActive && res.success && res.data) {
            updateProfile(res.data);
            setPhotoFailed(false);
          }
        })
        .catch(() => {
          // The cached user is still shown; the next visit retries
        });
      return () => {
        isActive = false;
      };
    }, [refreshUnreadCount])
  );

  const handleLogoutPress = () => {
    if (isLoggingOut) return;
    Alert.alert('Log out', 'Do you want to log out of FreeBie on this device?', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Log out',
        style: 'destructive',
        onPress: async () => {
          setIsLoggingOut(true);
          try {
            await logout();
          } finally {
            setIsLoggingOut(false);
          }
        },
      },
    ]);
  };

  const photoUri = user?.profileImageUrl || user?.avatar || '';
  const showPhoto = !!photoUri && !photoFailed;

  const SectionSeparator = () => (
    <View style={[styles.sectionSeparator, { backgroundColor: colors.border }]} />
  );

  const ItemSeparator = () => (
    <View style={styles.itemSeparatorContainer}>
      <View style={[styles.itemSeparator, { backgroundColor: colors.border }]} />
    </View>
  );

  const ListItem = ({
    icon: Icon,
    title,
    onPress,
    isDestructive = false,
    badge,
    disabled = false,
  }: {
    icon: React.ComponentType<any>;
    title: string;
    onPress: () => void;
    isDestructive?: boolean;
    badge?: number;
    disabled?: boolean;
  }) => (
    <TouchableOpacity
      style={[styles.listItem, disabled ? styles.disabled : null]}
      onPress={onPress}
      activeOpacity={0.7}
      disabled={disabled}
    >
      <View style={styles.listItemLeft}>
        <Icon size={24} color={isDestructive ? colors.error : colors.text} strokeWidth={2} />
        <Text className="font-sans" style={[styles.listItemText, { color: isDestructive ? colors.error : colors.text }]}>
          {title}
        </Text>
      </View>
      <View style={styles.listItemRight}>
        {!!badge && badge > 0 && (
          <View style={[styles.countBadge, { backgroundColor: colors.text }]}>
            <Text style={[styles.countBadgeText, { color: colors.background }]}>
              {badge > 99 ? '99+' : badge}
            </Text>
          </View>
        )}
        {!isDestructive && <ChevronRight size={20} color={colors.textSecondary} strokeWidth={2} />}
      </View>
    </TouchableOpacity>
  );

  const AddressIcon = () => (
    <RNImage
      source={require('../../assets/home.png')}
      style={{ width: 24, height: 24, tintColor: colors.text }}
      resizeMode="contain"
    />
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Account" showBell={true} />

      <ScrollView showsVerticalScrollIndicator={false}>
        <TouchableOpacity
          style={styles.profileBlock}
          activeOpacity={0.7}
          onPress={() => router.push('/account/details')}
        >
          <View style={[styles.photo, { backgroundColor: colors.surface, borderColor: colors.border }]}>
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
          </View>
          <View style={styles.profileText}>
            <Text style={[styles.profileName, { color: colors.text }]} numberOfLines={1}>
              {user?.name || 'Your account'}
            </Text>
            {!!user?.email && (
              <Text style={[styles.profileEmail, { color: colors.textSecondary }]} numberOfLines={1}>
                {user.email}
              </Text>
            )}
          </View>
          <ChevronRight size={20} color={colors.textSecondary} strokeWidth={2} />
        </TouchableOpacity>

        <SectionSeparator />

        <ListItem icon={Package} title="My Orders" onPress={() => router.push('/orders')} />
        <ItemSeparator />
        <ListItem icon={Shirt} title="My Wardrobe" onPress={() => router.push('/wardrobe')} />
        <ItemSeparator />
        <ListItem icon={Ruler} title="My Measurements" onPress={() => router.push('/measurement-details')} />
        <ItemSeparator />
        <ListItem icon={PersonStanding} title="3D Avatar" onPress={() => router.push('/avatar-viewer')} />

        <SectionSeparator />

        <ListItem icon={Contact} title="My Details" onPress={() => router.push('/account/details')} />
        <ItemSeparator />
        <ListItem icon={AddressIcon} title="Address Book" onPress={() => router.push('/addresses')} />
        <ItemSeparator />
        <ListItem
          icon={Bell}
          title="Notifications"
          badge={unreadCount}
          onPress={() => router.push('/notifications')}
        />

        <SectionSeparator />

        <ListItem icon={HelpCircle} title="Help & FAQs" onPress={() => router.push('/help')} />

        <SectionSeparator />

        <ListItem
          icon={LogOut}
          title={isLoggingOut ? 'Logging out...' : 'Logout'}
          onPress={handleLogoutPress}
          isDestructive={true}
          disabled={isLoggingOut}
        />

        <SectionSeparator />
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  profileBlock: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 8,
    paddingBottom: 20,
  },
  photo: {
    width: 64,
    height: 64,
    borderRadius: 32,
    borderWidth: 1,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  photoImage: {
    width: '100%',
    height: '100%',
  },
  initials: {
    fontSize: 22,
    fontFamily: 'Inter_600SemiBold',
  },
  profileText: {
    flex: 1,
    marginLeft: 16,
    marginRight: 8,
  },
  profileName: {
    fontSize: 18,
    fontFamily: 'Inter_600SemiBold',
  },
  profileEmail: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    marginTop: 2,
  },
  sectionSeparator: {
    height: 4,
    width: '100%',
    opacity: 0.15,
  },
  itemSeparatorContainer: {
    paddingLeft: 60,
  },
  itemSeparator: {
    height: 1,
    width: '100%',
    opacity: 0.3,
  },
  listItem: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 18,
    paddingHorizontal: 20,
    backgroundColor: 'transparent',
  },
  disabled: {
    opacity: 0.5,
  },
  listItemLeft: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  listItemRight: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  listItemText: {
    fontSize: 16,
    marginLeft: 16,
  },
  countBadge: {
    minWidth: 22,
    height: 22,
    borderRadius: 11,
    paddingHorizontal: 6,
    alignItems: 'center',
    justifyContent: 'center',
  },
  countBadgeText: {
    fontSize: 11,
    fontFamily: 'Inter_700Bold',
  },
});
