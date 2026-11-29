import React, { useState } from 'react';
import { View, Text, ScrollView, StyleSheet, TouchableOpacity, Linking, Alert, LayoutAnimation, Platform, UIManager } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import Header from '../src/components/shared/Header';
import useTheme from '../src/hooks/useTheme';
import { SUPPORT_EMAIL } from '../src/config/api';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

interface FaqItem {
  question: string;
  answer: string;
}

interface FaqSection {
  title: string;
  items: FaqItem[];
}

const FAQ: FaqSection[] = [
  {
    title: 'Orders',
    items: [
      {
        question: 'How do I place an order?',
        answer:
          'Add items to your cart, open the cart and tap checkout. Choose a delivery address (or add one), check the summary and place the order. Delivery is free and there is no online payment step.',
      },
      {
        question: 'Can I cancel an order?',
        answer:
          'Yes, while the order is Placed or Packed. Open My Orders, select the order and tap Cancel order on the order details screen. Once an order has shipped it can no longer be cancelled. Cancelled items go back into stock.',
      },
      {
        question: 'How do I track my order?',
        answer:
          'Open My Orders and select the order. The order details screen shows each status as it happens: Placed, Packed, Shipped, Out for delivery and Delivered. You also get a notification when the status changes.',
      },
      {
        question: 'How do I change my delivery address?',
        answer:
          'Go to Account > Address Book to add, edit or delete addresses and choose your default. At checkout you can pick any saved address. The address on an order that is already placed can\'t be changed.',
      },
    ],
  },
  {
    title: 'Virtual try-on',
    items: [
      {
        question: 'How does virtual try-on work?',
        answer:
          'Open a product and go to its try-on page. Upload a clear, front-facing photo of your upper body in good light, then tap Generate Try On. The result shows you wearing that item.',
      },
      {
        question: 'Why does it take so long?',
        answer:
          'Try-ons run on free AI servers that are shared with other people, so a result can take a few minutes. You can minimize the loading screen and keep using the app. You get a notification when your try-on is ready.',
      },
    ],
  },
  {
    title: 'Style tools',
    items: [
      {
        question: 'How do I find out my skin tone?',
        answer:
          'Open the chat, tap the + button and send a clear selfie taken in natural light. The assistant tells you your skin tone and undertone and which colours suit them.',
      },
      {
        question: 'How do I get my body measurements?',
        answer:
          'In the chat, open the side menu and tap Measurement to start a scan. Follow the on-screen steps to take the photos. Your measurements and recommended sizes are saved to your profile.',
      },
      {
        question: 'What is My Wardrobe?',
        answer:
          'A place to keep photos of clothes you already own. Go to Account > My Wardrobe and add a photo of each item.',
      },
    ],
  },
  {
    title: 'Account',
    items: [
      {
        question: 'How do I change my name, photo or password?',
        answer:
          'Go to Account > My Details. Changing your password logs you out on all devices, so you\'ll need to log in again with the new password.',
      },
      {
        question: 'How do I delete my account?',
        answer:
          'Go to Account > My Details and tap Delete account at the bottom. This removes your profile, cart, wishlist, addresses, wardrobe and chats, and can\'t be undone.',
      },
    ],
  },
];

export default function HelpScreen() {
  const { colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [openKey, setOpenKey] = useState<string | null>(null);

  const toggle = (key: string) => {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setOpenKey((current) => (current === key ? null : key));
  };

  const contactSupport = async () => {
    const url = `mailto:${SUPPORT_EMAIL}?subject=${encodeURIComponent('FreeBie support')}`;
    try {
      await Linking.openURL(url);
    } catch {
      Alert.alert('No email app found', `Write to us at ${SUPPORT_EMAIL}.`);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <Header title="Help & FAQs" />

      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 32 }]}
        showsVerticalScrollIndicator={false}
      >
        {FAQ.map((section) => (
          <View key={section.title} style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>{section.title}</Text>
            <View style={[styles.card, { borderColor: colors.border }]}>
              {section.items.map((item, index) => {
                const key = `${section.title}-${index}`;
                const isOpen = openKey === key;
                return (
                  <View
                    key={key}
                    style={index > 0 ? [styles.itemDivider, { borderTopColor: colors.border }] : null}
                  >
                    <TouchableOpacity
                      onPress={() => toggle(key)}
                      activeOpacity={0.7}
                      style={styles.question}
                      accessibilityRole="button"
                      accessibilityState={{ expanded: isOpen }}
                    >
                      <Text style={[styles.questionText, { color: colors.text }]}>{item.question}</Text>
                      <Ionicons name={isOpen ? 'chevron-up' : 'chevron-down'} size={18} color={colors.textSecondary} />
                    </TouchableOpacity>
                    {isOpen && (
                      <Text style={[styles.answer, { color: colors.textSecondary }]}>{item.answer}</Text>
                    )}
                  </View>
                );
              })}
            </View>
          </View>
        ))}

        {!!SUPPORT_EMAIL && (
          <View style={styles.section}>
            <Text style={[styles.sectionTitle, { color: colors.textSecondary }]}>Still need help?</Text>
            <TouchableOpacity
              onPress={contactSupport}
              activeOpacity={0.7}
              style={[styles.card, styles.contactRow, { borderColor: colors.border }]}
            >
              <Ionicons name="mail-outline" size={22} color={colors.text} />
              <View style={styles.contactText}>
                <Text style={[styles.questionText, { color: colors.text }]}>Contact support</Text>
                <Text style={[styles.contactEmail, { color: colors.textSecondary }]}>{SUPPORT_EMAIL}</Text>
              </View>
              <Ionicons name="chevron-forward" size={18} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 8 },
  section: { marginBottom: 24 },
  sectionTitle: {
    fontSize: 13,
    fontFamily: 'Inter_600SemiBold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  card: { borderWidth: 1, borderRadius: 12, overflow: 'hidden' },
  itemDivider: { borderTopWidth: StyleSheet.hairlineWidth },
  question: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 16,
    paddingVertical: 16,
    gap: 12,
  },
  questionText: { flex: 1, fontSize: 15, fontFamily: 'Inter_500Medium' },
  answer: {
    fontSize: 14,
    fontFamily: 'Inter_400Regular',
    lineHeight: 21,
    paddingHorizontal: 16,
    paddingBottom: 16,
    marginTop: -4,
  },
  contactRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingVertical: 16, gap: 14 },
  contactText: { flex: 1 },
  contactEmail: { fontSize: 13, fontFamily: 'Inter_400Regular', marginTop: 2 },
});
