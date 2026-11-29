/**
 * Moves an order to its next fulfilment status (there is no admin panel yet).
 *
 *   npm run order:status -- <orderNumber> <status> [note]
 *   status: packed | shipped | out_for_delivery | delivered | cancelled
 *
 * Uses the same rules as PATCH /orders/:id/status: only valid transitions are allowed,
 * cancelling returns stock, and the customer gets a notification.
 */
import { connectDatabase, disconnectDatabase } from '../config/database';
import { Order, ORDER_STATUSES, OrderStatus } from '../models/Order';
import { orderService } from '../modules/order/order.service';

const run = async () => {
  const [orderNumber, status, ...noteParts] = process.argv.slice(2);
  if (!orderNumber || !status || !ORDER_STATUSES.includes(status as OrderStatus)) {
    console.error(`Usage: npm run order:status -- <orderNumber> <${ORDER_STATUSES.join('|')}> [note]`);
    process.exit(1);
  }

  await connectDatabase();
  try {
    const order = await Order.findOne({ orderNumber: orderNumber.toUpperCase() }, '_id status').lean();
    if (!order) throw new Error(`Order ${orderNumber} not found.`);

    const updated = await orderService.updateStatus(order._id.toString(), status as OrderStatus, noteParts.join(' '));
    console.log(`Order ${updated.orderNumber}: ${order.status} -> ${updated.status}`);
  } finally {
    await disconnectDatabase();
  }
};

run().catch((error) => {
  console.error(error?.message || error);
  process.exit(1);
});
