import {
  addDoc,
  collection,
  doc,
  getDoc,
  getDocs,
  orderBy,
  query,
  runTransaction,
  updateDoc,
  where,
} from 'firebase/firestore';
import {
  dispatchCustomerStaffAlertPush,
  dispatchStaffOneSignalPush,
} from '@/lib/notifications';
import { formatLocalPhone } from '@/lib/phoneAuth';
import { firebaseAuth, firestoreDb } from '@/services/firebase/app';
import {
  mapOrder,
  type FirestoreOrderDoc,
  type FirestoreProductDoc,
} from '@/services/firebase/mappers';
import { useAuthStore } from '@/store/authStore';
import type { DeliveryTimeSlot, Order, OrderItem, OrderStatus, PaymentMethod } from '@/types/domain';

export interface CreateOrderItemInput {
  productId: string;
  weightOptionId?: string | null;
  quantity: number;
}

export interface CreateOrderPayload {
  addressId?: string;
  addressSnapshot: string;
  customerArea: string;
  customerLatitude?: number | null;
  customerLongitude?: number | null;
  vehicleId?: string | null;
  deliverySlot: DeliveryTimeSlot;
  paymentMethod: PaymentMethod;
  couponCode?: string | null;
  notes?: string | null;
  items: CreateOrderItemInput[];
}

export async function fetchOrders(
  params: { customerId?: string; status?: string } = {},
): Promise<Order[]> {
  const user = useAuthStore.getState().user;
  const uid = user?.id ?? firebaseAuth.currentUser?.uid;
  const isStaff = user?.role === 'admin' || user?.role === 'sub_admin';

  const snap = isStaff && !params.customerId
    ? await getDocs(query(collection(firestoreDb, 'orders'), orderBy('placedAt', 'desc')))
    : await getDocs(
        query(
          collection(firestoreDb, 'orders'),
          where('userId', '==', params.customerId ?? uid ?? ''),
          orderBy('placedAt', 'desc'),
        ),
      );

  let orders = snap.docs.map((d) => mapOrder(d.id, d.data() as FirestoreOrderDoc));

  if (isStaff) {
    const enrichCustomerIds = Array.from(
      new Set(
        orders
          .filter(
            (o) =>
              o.customerId &&
              (!o.customerPhone || (o.customerLatitude == null && o.customerLongitude == null)),
          )
          .map((o) => o.customerId),
      ),
    );
    if (enrichCustomerIds.length > 0) {
      const userInfos = await Promise.all(
        enrichCustomerIds.map(async (customerId) => {
          const [uSnap, addrSnap] = await Promise.all([
            getDoc(doc(firestoreDb, 'users', customerId)).catch(() => null),
            getDocs(collection(firestoreDb, 'users', customerId, 'addresses')).catch(() => null),
          ]);
          const uData = uSnap?.exists()
            ? (uSnap.data() as {
                phone?: string | null;
                latitude?: number | null;
                longitude?: number | null;
              })
            : null;
          const addrs = addrSnap?.docs.map((d) => d.data() as {
            isDefault?: boolean;
            latitude?: number | null;
            longitude?: number | null;
          }) ?? [];
          const primaryAddr = addrs.find((a) => a.isDefault) ?? addrs[0];
          return {
            customerId,
            phone: formatLocalPhone(uData?.phone) || undefined,
            latitude: primaryAddr?.latitude ?? uData?.latitude ?? null,
            longitude: primaryAddr?.longitude ?? uData?.longitude ?? null,
          };
        }),
      );
      const infoByUserId = new Map(userInfos.map((info) => [info.customerId, info]));
      orders = orders.map((o) => {
        const info = infoByUserId.get(o.customerId);
        if (!info) return o;
        return {
          ...o,
          customerPhone: o.customerPhone ?? info.phone,
          customerLatitude: o.customerLatitude ?? info.latitude,
          customerLongitude: o.customerLongitude ?? info.longitude,
        };
      });
    }
  }

  if (params.status && params.status !== 'all') {
    orders = orders.filter((o) => o.status === params.status);
  }
  return orders;
}

export async function createOrder(payload: CreateOrderPayload): Promise<Order> {
  const authUser = useAuthStore.getState().user;
  const uid = firebaseAuth.currentUser?.uid ?? authUser?.id;
  const customerName = authUser?.name ?? 'عميل طازج';
  const customerPhone = formatLocalPhone(authUser?.phone) || null;
  if (!uid) throw new Error('يرجى تسجيل الدخول أولاً');
  if (payload.items.length === 0) throw new Error('السلة فارغة');

  // Pre-fetch settings, areas and coupon info
  const [settingsSnap, areasSnap, couponsSnap] = await Promise.all([
    getDocs(collection(firestoreDb, 'appSettings')),
    getDocs(collection(firestoreDb, 'areas')),
    payload.couponCode
      ? getDocs(
          query(
            collection(firestoreDb, 'coupons'),
            where('code', '==', payload.couponCode.trim()),
          ),
        )
      : Promise.resolve(null),
  ]);

  const cleanCustomerArea = payload.customerArea.trim();
  const matchedAreaDoc = areasSnap.docs
    .map(
      (d) =>
        d.data() as {
          name?: string;
          minItemsCount?: number;
          minOrderTotal?: number;
          isActive?: boolean;
          deletedAt?: string | null;
        },
    )
    .find(
      (a) =>
        !a.deletedAt &&
        a.isActive !== false &&
        (a.name ?? '').trim() === cleanCustomerArea,
    );
  const minAreaItemsCount = Math.max(0, Math.floor(Number(matchedAreaDoc?.minItemsCount ?? 0) || 0));
  const minAreaOrderTotal = Math.max(0, Number(matchedAreaDoc?.minOrderTotal ?? 0) || 0);

  if (minAreaItemsCount > 0 && payload.items.length < minAreaItemsCount) {
    throw new Error(
      `الحد الأدنى لعدد الأصناف لمنطقة ${cleanCustomerArea} هو ${minAreaItemsCount} صنف`,
    );
  }

  const settingsMap = new Map<string, string>();
  settingsSnap.docs.forEach((d) => {
    const s = d.data() as { key?: string; value?: string };
    if (s.key) settingsMap.set(s.key, s.value ?? '');
  });
  const baseDeliveryFee = Number(settingsMap.get('delivery_fee') ?? '20') || 20;
  const freeThreshold = Number(settingsMap.get('free_delivery_threshold') ?? '450') || 0;

  const couponDoc = couponsSnap?.docs.find((d) => {
    const c = d.data() as { isActive?: boolean; deletedAt?: string | null };
    return c.isActive !== false && !c.deletedAt;
  });

  const now = new Date().toISOString();
  const orderRef = doc(collection(firestoreDb, 'orders'));
  const counterRef = doc(firestoreDb, 'appMeta', 'orderCounter');

  const createdOrderData = await runTransaction(firestoreDb, async (tx) => {
    const counterSnap = await tx.get(counterRef);
    const prevNumber = counterSnap.exists()
      ? ((counterSnap.data() as { lastNumber?: number }).lastNumber ?? 0)
      : 0;
    const orderNumber = prevNumber + 1;
    const code = `ORD-${orderNumber}`;

    let subtotal = 0;
    const resolvedItems: NonNullable<FirestoreOrderDoc['items']> = [];

    for (const item of payload.items) {
      const prodSnap = await tx.get(doc(firestoreDb, 'products', item.productId));
      if (!prodSnap.exists()) {
        throw new Error('أحد المنتجات المختارة غير متوفر');
      }
      const p = prodSnap.data() as FirestoreProductDoc;
      if (p.deletedAt || p.isActive === false) {
        throw new Error(`المنتج "${p.name}" غير متاح حالياً`);
      }

      const matchedWeight = item.weightOptionId
        ? p.weights?.find((w) => w.id === item.weightOptionId)
        : undefined;
      const unitPrice = matchedWeight
        ? (matchedWeight.salePrice ?? matchedWeight.price)
        : (p.salePrice ?? p.price);
      const unitLabel = matchedWeight?.label ?? p.unit ?? 'عبوة';
      const lineTotal = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += lineTotal;

      resolvedItems.push({
        productId: item.productId,
        name: p.name,
        unitLabel,
        unitPrice,
        quantity: item.quantity,
        lineTotal,
        imageKey: p.imageUrl ?? 'local://logo',
      });
    }

    subtotal = Number(subtotal.toFixed(2));
    const deliveryFee = freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseDeliveryFee;

    let discount = 0;
    if (couponDoc) {
      const c = couponDoc.data() as {
        type: 'percentage' | 'fixed';
        value: number;
        minOrder: number;
        maxDiscount?: number | null;
        usageLimit?: number | null;
        usedCount?: number;
        expiresAt?: string | null;
      };
      const notExpired = !c.expiresAt || new Date(c.expiresAt).getTime() > Date.now();
      const underLimit = !c.usageLimit || (c.usedCount ?? 0) < c.usageLimit;
      if (notExpired && underLimit && subtotal >= c.minOrder) {
        const rawDisc = c.type === 'percentage' ? (subtotal * c.value) / 100 : c.value;
        const capped = c.maxDiscount ? Math.min(rawDisc, c.maxDiscount) : rawDisc;
        discount = Number(Math.min(capped, subtotal).toFixed(2));
        tx.update(doc(firestoreDb, 'coupons', couponDoc.id), {
          usedCount: (c.usedCount ?? 0) + 1,
        });
      }
    }

    const total = Number(Math.max(0, subtotal + deliveryFee - discount).toFixed(2));
    if (minAreaOrderTotal > 0 && total < minAreaOrderTotal) {
      throw new Error(
        `الحد الأدنى لإجمالي الفاتورة لمنطقة ${cleanCustomerArea} هو ${minAreaOrderTotal} ج.م`,
      );
    }

    tx.set(counterRef, { lastNumber: orderNumber }, { merge: true });

    const docPayload: FirestoreOrderDoc = {
      orderNumber,
      code,
      userId: uid,
      customerNameSnapshot: customerName,
      customerPhoneSnapshot: customerPhone,
      customerAreaSnapshot: payload.customerArea,
      addressSnapshot: payload.addressSnapshot,
      customerLatitude: payload.customerLatitude ?? authUser?.latitude ?? null,
      customerLongitude: payload.customerLongitude ?? authUser?.longitude ?? null,
      subtotal,
      deliveryFee,
      freeDeliveryThreshold: freeThreshold,
      discount,
      total,
      promoCode: discount > 0 ? (payload.couponCode ?? null) : null,
      deliverySlot: payload.deliverySlot,
      paymentMethod: payload.paymentMethod,
      paymentStatus: payload.paymentMethod === 'cod' ? 'cod' : 'paid',
      status: 'pending',
      etaMinutes: 25,
      placedAt: now,
      deliveredAt: null,
      items: resolvedItems,
      statusHistory: [
        {
          id: `hist-${Date.now()}`,
          fromStatus: null,
          toStatus: 'pending',
          note: 'تم استلام الطلب',
          changedByName: customerName,
          createdAt: now,
        },
      ],
    };

    tx.set(orderRef, { ...docPayload, createdAt: now, updatedAt: now });
    return docPayload;
  });

  const formattedTotal = new Intl.NumberFormat('ar-EG', {
    numberingSystem: 'latn',
    maximumFractionDigits: 2,
  }).format(createdOrderData.total);

  // Create confirmation notification for customer + real-time alert for staff
  await Promise.all([
    addDoc(collection(firestoreDb, 'notifications'), {
      userId: uid,
      targetRole: null,
      title: 'تم استلام طلبك بنجاح',
      body: `تم استلام طلبك رقم ${createdOrderData.code} بنجاح وجارٍ مراجعته الآن.`,
      type: 'order_update',
      dataPayload: JSON.stringify({ orderId: orderRef.id, status: 'pending' }),
      isRead: false,
      createdAt: now,
    }).catch(() => undefined),
    addDoc(collection(firestoreDb, 'notifications'), {
      userId: null,
      targetRole: 'staff',
      title: 'طلب جديد وارد',
      body: `وصل طلب جديد برقم ${createdOrderData.code} من ${customerName} بقيمة ${formattedTotal} ج.م.`,
      type: 'admin_alert',
      dataPayload: JSON.stringify({ orderId: orderRef.id, kind: 'new_order' }),
      isRead: false,
      createdAt: now,
    }).catch(() => undefined),
    dispatchCustomerStaffAlertPush({
      kind: 'new_order',
      orderId: orderRef.id,
    }),
  ]);

  return mapOrder(orderRef.id, createdOrderData);
}

export async function updateOrderStatus(orderId: string, status: OrderStatus): Promise<Order> {
  const orderRef = doc(firestoreDb, 'orders', orderId);
  const snap = await getDoc(orderRef);
  if (!snap.exists()) throw new Error('الطلب غير موجود');

  const current = snap.data() as FirestoreOrderDoc;
  const now = new Date().toISOString();
  const actorName = useAuthStore.getState().user?.name ?? 'الإدارة';

  const paymentStatus =
    status === 'delivered'
      ? 'paid'
      : status === 'cancelled' && current.paymentStatus === 'paid'
        ? 'refunded'
        : current.paymentStatus ?? 'cod';

  const nextHistory = [
    ...(current.statusHistory ?? []),
    {
      id: `hist-${Date.now()}`,
      fromStatus: current.status,
      toStatus: status,
      note: `تحديث الحالة إلى ${status}`,
      changedByName: actorName,
      createdAt: now,
    },
  ];

  await updateDoc(orderRef, {
    status,
    paymentStatus,
    deliveredAt: status === 'delivered' ? now : (current.deliveredAt ?? null),
    statusHistory: nextHistory,
    updatedAt: now,
  });

  if (current.userId) {
    const title = 'تحديث حالة الطلب';
    const body = `تم تحديث حالة طلبك رقم ${current.code}.`;
    await addDoc(collection(firestoreDb, 'notifications'), {
      userId: current.userId,
      targetRole: null,
      title,
      body,
      type: 'order_update',
      dataPayload: JSON.stringify({ orderId, status }),
      isRead: false,
      createdAt: now,
    }).catch(() => undefined);

    void dispatchStaffOneSignalPush({
      title,
      body,
      externalIds: [current.userId],
      data: { orderId, status },
    });
  }

  return mapOrder(orderId, {
    ...current,
    status,
    paymentStatus,
    deliveredAt: status === 'delivered' ? now : (current.deliveredAt ?? null),
    statusHistory: nextHistory,
  });
}

export async function staffUpdateOrderItems(
  orderId: string,
  items: OrderItem[],
): Promise<Order> {
  const sanitized = items
    .filter((i) => i.productId && i.quantity > 0)
    .map((i) => ({
      productId: i.productId,
      name: i.name,
      unitLabel: i.unitLabel || 'عبوة',
      unitPrice: Number(i.unitPrice) || 0,
      quantity: Math.max(1, Math.floor(i.quantity)),
      lineTotal: Number(
        ((Number(i.unitPrice) || 0) * Math.max(1, Math.floor(i.quantity))).toFixed(2),
      ),
      imageKey: i.imageKey || 'local://logo',
    }));
  if (sanitized.length === 0) {
    throw new Error('يجب أن يحتوي الطلب على منتج واحد على الأقل');
  }

  const orderRef = doc(firestoreDb, 'orders', orderId);
  const [snap, settingsSnap] = await Promise.all([
    getDoc(orderRef),
    getDocs(collection(firestoreDb, 'appSettings')),
  ]);
  if (!snap.exists()) throw new Error('الطلب غير موجود');

  const current = snap.data() as FirestoreOrderDoc;
  const settingsMap = new Map<string, string>();
  settingsSnap.docs.forEach((d) => {
    const s = d.data() as { key?: string; value?: string };
    if (s.key) settingsMap.set(s.key, s.value ?? '');
  });

  const baseDeliveryFee = Number(settingsMap.get('delivery_fee') ?? '20') || 20;
  const freeThreshold =
    current.freeDeliveryThreshold ??
    (Number(settingsMap.get('free_delivery_threshold') ?? '450') || 0);
  const subtotal = Number(sanitized.reduce((sum, i) => sum + i.lineTotal, 0).toFixed(2));
  const deliveryFee = freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseDeliveryFee;
  const discount = Number(Math.min(current.discount ?? 0, subtotal).toFixed(2));
  const total = Number(Math.max(0, subtotal + deliveryFee - discount).toFixed(2));
  const now = new Date().toISOString();
  const actorName = useAuthStore.getState().user?.name ?? 'الإدارة';

  const nextHistory = [
    ...(current.statusHistory ?? []),
    {
      id: `hist-${Date.now()}`,
      fromStatus: current.status,
      toStatus: current.status,
      note: 'تم تعديل أصناف/كميات الطلب بواسطة الإدارة',
      changedByName: actorName,
      createdAt: now,
    },
  ];

  await updateDoc(orderRef, {
    items: sanitized,
    subtotal,
    deliveryFee,
    freeDeliveryThreshold: freeThreshold,
    discount,
    total,
    statusHistory: nextHistory,
    updatedAt: now,
  });

  const formattedTotal = new Intl.NumberFormat('ar-EG', {
    numberingSystem: 'latn',
    maximumFractionDigits: 2,
  }).format(total);

  if (current.userId) {
    const title = 'تم تعديل طلبك';
    const body = `تم تعديل الأصناف أو الكميات في طلبك رقم ${current.code} ليصبح الإجمالي ${formattedTotal} ج.م.`;
    await addDoc(collection(firestoreDb, 'notifications'), {
      userId: current.userId,
      targetRole: null,
      title,
      body,
      type: 'order_update',
      dataPayload: JSON.stringify({ orderId, status: current.status, kind: 'order_edited' }),
      isRead: false,
      createdAt: now,
    }).catch(() => undefined);

    void dispatchStaffOneSignalPush({
      title,
      body,
      externalIds: [current.userId],
      data: { orderId, status: current.status, kind: 'order_edited' },
    });
  }

  return mapOrder(orderId, {
    ...current,
    items: sanitized,
    subtotal,
    deliveryFee,
    freeDeliveryThreshold: freeThreshold,
    discount,
    total,
    statusHistory: nextHistory,
  });
}

export async function customerUpdateOrderItems(
  orderId: string,
  items: { productId: string; quantity: number }[],
): Promise<Order> {
  const authUser = useAuthStore.getState().user;
  const uid = firebaseAuth.currentUser?.uid ?? authUser?.id;
  if (!uid) throw new Error('يرجى تسجيل الدخول أولاً');

  const cleanedInputs = items
    .filter((i) => i.productId && i.quantity > 0)
    .map((i) => ({ productId: i.productId, quantity: Math.max(1, Math.floor(i.quantity)) }));
  if (cleanedInputs.length === 0) {
    throw new Error('يجب أن يحتوي الطلب على منتج واحد على الأقل');
  }

  const [settingsSnap, areasSnap] = await Promise.all([
    getDocs(collection(firestoreDb, 'appSettings')),
    getDocs(collection(firestoreDb, 'areas')),
  ]);

  const settingsMap = new Map<string, string>();
  settingsSnap.docs.forEach((d) => {
    const s = d.data() as { key?: string; value?: string };
    if (s.key) settingsMap.set(s.key, s.value ?? '');
  });
  const baseDeliveryFee = Number(settingsMap.get('delivery_fee') ?? '20') || 20;
  const defaultFreeThreshold = Number(settingsMap.get('free_delivery_threshold') ?? '450') || 0;

  const orderRef = doc(firestoreDb, 'orders', orderId);
  const now = new Date().toISOString();

  const updatedDoc = await runTransaction(firestoreDb, async (tx) => {
    const orderSnap = await tx.get(orderRef);
    if (!orderSnap.exists()) throw new Error('الطلب غير موجود');

    const current = orderSnap.data() as FirestoreOrderDoc;
    if (current.userId !== uid) {
      throw new Error('غير مصرح بتعديل هذا الطلب');
    }
    if (current.status !== 'pending' && current.status !== 'processing') {
      throw new Error('لا يمكن تعديل الطلب بعد خروجه للتوصيل أو تسليمه');
    }

    const cleanArea = (current.customerAreaSnapshot ?? '').trim();
    const matchedArea = areasSnap.docs
      .map(
        (d) =>
          d.data() as {
            name?: string;
            minItemsCount?: number;
            minOrderTotal?: number;
            isActive?: boolean;
            deletedAt?: string | null;
          },
      )
      .find((a) => !a.deletedAt && a.isActive !== false && (a.name ?? '').trim() === cleanArea);
    const minItems = Math.max(0, Math.floor(Number(matchedArea?.minItemsCount ?? 0) || 0));
    const minTotal = Math.max(0, Number(matchedArea?.minOrderTotal ?? 0) || 0);

    if (minItems > 0 && cleanedInputs.length < minItems) {
      throw new Error(`الحد الأدنى لعدد الأصناف لمنطقة ${cleanArea} هو ${minItems} صنف`);
    }

    let subtotal = 0;
    const resolvedItems: NonNullable<FirestoreOrderDoc['items']> = [];
    for (const item of cleanedInputs) {
      const prodSnap = await tx.get(doc(firestoreDb, 'products', item.productId));
      if (!prodSnap.exists()) {
        throw new Error('أحد المنتجات المختارة غير متوفر');
      }
      const p = prodSnap.data() as FirestoreProductDoc;
      if (p.deletedAt || p.isActive === false) {
        throw new Error(`المنتج "${p.name}" غير متاح حالياً`);
      }
      const unitPrice = p.salePrice ?? p.price;
      const lineTotal = Number((unitPrice * item.quantity).toFixed(2));
      subtotal += lineTotal;
      resolvedItems.push({
        productId: item.productId,
        name: p.name,
        unitLabel: p.unit ?? 'عبوة',
        unitPrice,
        quantity: item.quantity,
        lineTotal,
        imageKey: p.imageUrl ?? 'local://logo',
      });
    }

    subtotal = Number(subtotal.toFixed(2));
    const freeThreshold = current.freeDeliveryThreshold ?? defaultFreeThreshold;
    const deliveryFee = freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseDeliveryFee;
    const discount = Number(Math.min(current.discount ?? 0, subtotal).toFixed(2));
    const total = Number(Math.max(0, subtotal + deliveryFee - discount).toFixed(2));

    if (minTotal > 0 && total < minTotal) {
      throw new Error(`الحد الأدنى لإجمالي الفاتورة لمنطقة ${cleanArea} هو ${minTotal} ج.م`);
    }

    const customerName = authUser?.name ?? current.customerNameSnapshot ?? 'عميل طازج';
    const nextHistory = [
      ...(current.statusHistory ?? []),
      {
        id: `hist-${Date.now()}`,
        fromStatus: current.status,
        toStatus: 'pending' as OrderStatus,
        note: 'قام العميل بتعديل الطلب (بانتظار مراجعة وتأكيد الإدارة)',
        changedByName: customerName,
        createdAt: now,
      },
    ];

    tx.update(orderRef, {
      items: resolvedItems,
      subtotal,
      deliveryFee,
      freeDeliveryThreshold: freeThreshold,
      discount,
      total,
      status: 'pending',
      statusHistory: nextHistory,
      updatedAt: now,
    });

    return {
      ...current,
      customerNameSnapshot: customerName,
      items: resolvedItems,
      subtotal,
      deliveryFee,
      freeDeliveryThreshold: freeThreshold,
      discount,
      total,
      status: 'pending' as OrderStatus,
      statusHistory: nextHistory,
    };
  });

  const formattedTotal = new Intl.NumberFormat('ar-EG', {
    numberingSystem: 'latn',
    maximumFractionDigits: 2,
  }).format(updatedDoc.total);

  await Promise.all([
    addDoc(collection(firestoreDb, 'notifications'), {
      userId: null,
      targetRole: 'staff',
      title: 'تم تعديل طلب من العميل',
      body: `قام العميل "${updatedDoc.customerNameSnapshot}" بتعديل الطلب رقم ${updatedDoc.code} بقيمة ${formattedTotal} ج.م (بانتظار التأكيد).`,
      type: 'admin_alert',
      dataPayload: JSON.stringify({ orderId, kind: 'order_edited' }),
      isRead: false,
      createdAt: now,
    }).catch(() => undefined),
    dispatchCustomerStaffAlertPush({
      kind: 'order_edited',
      orderId,
    }),
  ]);

  return mapOrder(orderId, updatedDoc);
}
