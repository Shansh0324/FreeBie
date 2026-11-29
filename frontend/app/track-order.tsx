import React from 'react';
import { Redirect, useLocalSearchParams } from 'expo-router';

/**
 * Tracking lives on the order details screen. This route stays so older links
 * (e.g. /track-order?orderId=...) keep working.
 */
export default function TrackOrderRedirect() {
  const { orderId } = useLocalSearchParams<{ orderId?: string }>();
  return <Redirect href={orderId ? `/orders/${orderId}` : '/orders'} />;
}
