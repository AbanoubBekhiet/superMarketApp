import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { ArrowRight, Minus, Plus, ShoppingBag, ShoppingCart, Trash2, UserPlus, X } from 'lucide-react-native';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { STRINGS } from '@/constants/strings';
import { CustomerContactActions } from '@/features/admin/components/CustomerContactActions';
import type { CartOwnerMeta } from '@/features/cart/api/cartApi';
import { useActiveCarts, useStaffUpdateCustomerCart } from '@/features/cart/hooks/useActiveCarts';
import { useCustomerDirectory } from '@/features/customers/hooks/useCustomers';
import { useProducts } from '@/features/products/hooks/useProducts';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useResolvedGeoAddress } from '@/lib/geocoding';
import { getLocalImage } from '@/lib/images';
import { useUiStore } from '@/store/uiStore';
import { colors } from '@/theme/tokens';
import type { ActiveCart, CartItem, Product, User } from '@/types/domain';

function adjustProductInItems(items: CartItem[], product: Product, delta: number): CartItem[] {
  const existingIdx = items.findIndex(
    (item) => item.productId === product.id && !item.weightOptionId,
  );
  if (existingIdx >= 0) {
    const nextQty = items[existingIdx].quantity + delta;
    if (nextQty <= 0) {
      return items.filter((_, idx) => idx !== existingIdx);
    }
    return items.map((item, idx) =>
      idx === existingIdx ? { ...item, quantity: nextQty } : item,
    );
  }
  if (delta <= 0) return items;
  return [
    ...items,
    {
      productId: product.id,
      weightOptionId: null,
      name: product.name,
      imageKey: product.imageKey,
      unitLabel: product.unitLabel || 'عبوة',
      unitPrice: product.price,
      quantity: delta,
    },
  ];
}

function updateItemQuantity(
  items: CartItem[],
  productId: string,
  weightOptionId: string | null | undefined,
  delta: number,
): CartItem[] {
  return items
    .map((item) => {
      if (item.productId === productId && (item.weightOptionId ?? null) === (weightOptionId ?? null)) {
        return { ...item, quantity: item.quantity + delta };
      }
      return item;
    })
    .filter((item) => item.quantity > 0);
}

function removeItemFromList(
  items: CartItem[],
  productId: string,
  weightOptionId: string | null | undefined,
): CartItem[] {
  return items.filter(
    (item) =>
      !(item.productId === productId && (item.weightOptionId ?? null) === (weightOptionId ?? null)),
  );
}

const CustomerPickerRow = memo(function CustomerPickerRow({
  customer,
  isSelected,
  onSelect,
}: {
  customer: User;
  isSelected: boolean;
  onSelect: (customer: User) => void;
}) {
  return (
    <Pressable
      onPress={() => onSelect(customer)}
      className={`p-md rounded-md border flex-row items-center justify-between mb-xs ${
        isSelected ? 'bg-mint-surface border-primary' : 'bg-surface-card border-outline-subtle'
      }`}
    >
      <View className="flex-1 min-w-0">
        <Text className="font-title text-title-sm text-on-surface text-right" numberOfLines={1}>
          {customer.name}
        </Text>
        <Text className="font-body text-body-sm text-on-surface-subtle text-right">
          {customer.phone} • {customer.area}
        </Text>
      </View>
      {isSelected ? <Badge variant="mint" label="مختار" /> : null}
    </Pressable>
  );
});

const ProductPickerRow = memo(function ProductPickerRow({
  product,
  quantity,
  onAdjust,
}: {
  product: Product;
  quantity: number;
  onAdjust: (product: Product, delta: number) => void;
}) {
  return (
    <View className="py-sm px-xs flex-row items-center justify-between gap-sm border-b border-outline-subtle/60">
      <View className="flex-1 min-w-0">
        <Text className="font-title text-title-sm text-on-surface text-right" numberOfLines={1}>
          {product.name}
        </Text>
        <Text className="font-body text-body-sm text-primary text-right">
          {formatCurrency(product.price)} / {product.unitLabel}
        </Text>
      </View>
      {quantity > 0 ? (
        <View className="flex-row items-center gap-xs shrink-0">
          <Pressable
            onPress={() => onAdjust(product, -1)}
            hitSlop={6}
            className="w-8 h-8 rounded-md bg-surface border border-outline-subtle items-center justify-center"
          >
            <Minus size={14} color={colors.onSurface} />
          </Pressable>
          <Text
            className="font-title text-title-sm text-primary w-6 text-center"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatNumber(quantity)}
          </Text>
          <Pressable
            onPress={() => onAdjust(product, 1)}
            hitSlop={6}
            className="w-8 h-8 rounded-md bg-mint-surface border border-primary/40 items-center justify-center"
          >
            <Plus size={14} color={colors.primary} />
          </Pressable>
        </View>
      ) : (
        <Pressable
          onPress={() => onAdjust(product, 1)}
          hitSlop={6}
          className="px-md py-xs rounded-md bg-mint-surface border border-outline flex-row items-center gap-xs shrink-0 active:opacity-80"
        >
          <Plus size={14} color={colors.primary} />
          <Text className="font-label-bold text-label-sm text-primary">إضافة</Text>
        </Pressable>
      )}
    </View>
  );
});

function CartDetailsModal({
  cart,
  savingCart,
  onClose,
  onOpenAddProducts,
  onMutateItems,
}: {
  cart: ActiveCart;
  savingCart: boolean;
  onClose: () => void;
  onOpenAddProducts: (cart: ActiveCart) => void;
  onMutateItems: (cart: ActiveCart, nextItems: CartItem[]) => Promise<void>;
}) {
  const { address: resolvedCartAddress, coordsText: cartCoordsText } = useResolvedGeoAddress({
    latitude: cart.customerLatitude,
    longitude: cart.customerLongitude,
    fallback: cart.customerAddress || cart.customerArea,
  });

  return (
    <Modal visible transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1 bg-on-surface/40 justify-end">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={{ maxHeight: '85%' }}
          className="bg-surface-card rounded-t-xl p-lg gap-md border-t border-outline-subtle"
        >
          <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
            <Text className="font-headline text-title-lg text-on-surface">
              {STRINGS.admin.activeCartsDetailsTitle}
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.onSurfaceMuted} />
            </Pressable>
          </View>

          <View className="gap-xs">
            <Text className="font-title text-title-md text-on-surface text-right">
              {cart.customerName}
            </Text>
            <Text className="font-body text-body-sm text-on-surface-subtle text-right">
              {resolvedCartAddress}
            </Text>
            {cartCoordsText ? (
              <Text
                className="font-body text-body-sm text-primary text-right"
                style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}
              >
                {cartCoordsText}
              </Text>
            ) : null}
            <CustomerContactActions
              phone={cart.customerPhone}
              latitude={cart.customerLatitude}
              longitude={cart.customerLongitude}
              addressText={resolvedCartAddress}
            />
          </View>

          <Button variant="mint-outline" size="sm" onPress={() => onOpenAddProducts(cart)}>
            <Plus size={16} color={colors.primary} />
            <Text className="font-label-bold text-label-md text-primary">
              إضافة منتج للسلة
            </Text>
          </Button>

          <ScrollView style={{ flexShrink: 1 }} contentContainerClassName="gap-sm">
            {cart.items.map((it, idx) => (
              <View
                key={`${it.productId}-${it.weightOptionId ?? idx}`}
                className="p-md rounded-lg border border-outline-subtle bg-surface gap-sm"
              >
                <View className="flex-row items-center justify-between gap-sm">
                  <View className="flex-row items-center gap-sm flex-1 min-w-0">
                    <Image
                      source={getLocalImage(it.imageKey)}
                      contentFit="cover"
                      style={{ width: 44, height: 44, borderRadius: 10 }}
                      accessibilityLabel={it.name}
                    />
                    <View className="flex-1 min-w-0">
                      <Text
                        className="font-title text-title-sm text-on-surface text-right"
                        numberOfLines={1}
                      >
                        {it.name}
                      </Text>
                      <Text
                        className="font-body text-body-sm text-on-surface-subtle text-right"
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {formatNumber(it.quantity)} × {formatCurrency(it.unitPrice)}
                      </Text>
                    </View>
                  </View>
                  <Text
                    className="font-headline text-title-sm text-primary"
                    style={{ fontVariant: ['tabular-nums'] }}
                  >
                    {formatCurrency(it.unitPrice * it.quantity)}
                  </Text>
                </View>

                <View className="flex-row items-center justify-between pt-xs border-t border-outline-subtle/60">
                  <View className="flex-row items-center gap-xs">
                    <Pressable
                      disabled={savingCart}
                      onPress={() =>
                        void onMutateItems(
                          cart,
                          updateItemQuantity(cart.items, it.productId, it.weightOptionId, -1),
                        )
                      }
                      className="w-8 h-8 rounded-md bg-surface-card border border-outline-subtle items-center justify-center"
                    >
                      <Minus size={14} color={colors.onSurface} />
                    </Pressable>
                    <Text
                      className="font-title text-title-sm text-on-surface w-7 text-center"
                      style={{ fontVariant: ['tabular-nums'] }}
                    >
                      {formatNumber(it.quantity)}
                    </Text>
                    <Pressable
                      disabled={savingCart}
                      onPress={() =>
                        void onMutateItems(
                          cart,
                          updateItemQuantity(cart.items, it.productId, it.weightOptionId, 1),
                        )
                      }
                      className="w-8 h-8 rounded-md bg-surface-card border border-outline-subtle items-center justify-center"
                    >
                      <Plus size={14} color={colors.onSurface} />
                    </Pressable>
                  </View>

                  <Pressable
                    disabled={savingCart}
                    onPress={() =>
                      void onMutateItems(
                        cart,
                        removeItemFromList(cart.items, it.productId, it.weightOptionId),
                      )
                    }
                    hitSlop={8}
                    className="w-8 h-8 rounded-full bg-surface-card items-center justify-center"
                  >
                    <Trash2 size={16} color={colors.error} />
                  </Pressable>
                </View>
              </View>
            ))}
          </ScrollView>

          <View className="flex-row items-center justify-between pt-sm border-t border-outline-subtle">
            <Text className="font-title text-title-md text-on-surface">
              {STRINGS.cart.subtotal}
            </Text>
            <Text
              className="font-headline text-headline-md text-primary"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatCurrency(cart.subtotal)}
            </Text>
          </View>
        </View>
      </View>
    </Modal>
  );
}

function CartBuilderModal({
  lockCustomer,
  initialCustomerId,
  initialItems,
  activeCarts,
  savingCart,
  onClose,
  onSave,
}: {
  lockCustomer: boolean;
  initialCustomerId: string;
  initialItems: CartItem[];
  activeCarts: ActiveCart[];
  savingCart: boolean;
  onClose: () => void;
  onSave: (customer: User | null, customerId: string, items: CartItem[]) => Promise<void>;
}) {
  const { data: customers = [], isLoading: loadingCustomers } = useCustomerDirectory(!lockCustomer);
  const { data: products = [], isLoading: loadingProducts } = useProducts();

  const [customerId, setCustomerId] = useState(initialCustomerId);
  const [step, setStep] = useState<'customer' | 'products'>(
    lockCustomer || initialCustomerId ? 'products' : 'customer',
  );
  const [viewMode, setViewMode] = useState<'catalog' | 'cart'>('catalog');
  const [customerSearch, setCustomerSearch] = useState('');
  const [productSearch, setProductSearch] = useState('');
  const [draftItems, setDraftItems] = useState<CartItem[]>(initialItems);

  const selectedCustomer = useMemo(
    () => customers.find((c) => c.id === customerId) ?? null,
    [customers, customerId],
  );

  const filteredCustomers = useMemo(() => {
    const q = customerSearch.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.area.toLowerCase().includes(q),
    );
  }, [customers, customerSearch]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products
      .filter((p) => p.isActive !== false)
      .filter(
        (p) =>
          !q ||
          p.name.toLowerCase().includes(q) ||
          p.categoryName.toLowerCase().includes(q),
      );
  }, [products, productSearch]);

  const qtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    draftItems.forEach((it) => {
      if (!it.weightOptionId) {
        map.set(it.productId, (map.get(it.productId) ?? 0) + it.quantity);
      }
    });
    return map;
  }, [draftItems]);

  const draftSummary = useMemo(() => {
    const count = draftItems.reduce((sum, item) => sum + item.quantity, 0);
    const subtotal = draftItems.reduce((sum, item) => sum + item.unitPrice * item.quantity, 0);
    return { count, subtotal };
  }, [draftItems]);

  const handleSelectCustomer = useCallback(
    (customer: User) => {
      setCustomerId(customer.id);
      const existing = activeCarts.find((c) => c.userId === customer.id);
      setDraftItems(existing ? [...existing.items] : []);
      setStep('products');
    },
    [activeCarts],
  );

  const handleAdjustProduct = useCallback((product: Product, delta: number) => {
    setDraftItems((prev) => adjustProductInItems(prev, product, delta));
  }, []);

  const existingOwnerCart = activeCarts.find((c) => c.userId === customerId);
  const displayCustomerName =
    selectedCustomer?.name ?? existingOwnerCart?.customerName ?? 'عميل طازج';
  const displayCustomerPhone =
    selectedCustomer?.phone ?? existingOwnerCart?.customerPhone ?? '';

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-on-surface/40 justify-end">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={{ height: '88%' }}
          className="bg-surface-card rounded-t-xl p-lg gap-md border-t border-outline-subtle"
        >
          <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
            <Text className="font-headline text-title-lg text-on-surface">
              {lockCustomer
                ? 'إضافة وتعديل منتجات السلة'
                : step === 'customer'
                  ? 'اختر العميل'
                  : 'إضافة منتجات للسلة'}
            </Text>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.onSurfaceMuted} />
            </Pressable>
          </View>

          {step === 'customer' ? (
            <View className="flex-1 gap-sm">
              <Input
                placeholder="ابحث باسم العميل أو الهاتف أو المنطقة..."
                value={customerSearch}
                onChangeText={setCustomerSearch}
              />
              {loadingCustomers ? (
                <ListSkeleton count={4} />
              ) : (
                <FlatList
                  data={filteredCustomers}
                  keyExtractor={(item) => item.id}
                  initialNumToRender={12}
                  maxToRenderPerBatch={10}
                  windowSize={5}
                  removeClippedSubviews
                  keyboardShouldPersistTaps="handled"
                  ListEmptyComponent={
                    <Text className="font-body text-body-sm text-on-surface-subtle text-center py-lg">
                      لا يوجد عملاء مطابقون
                    </Text>
                  }
                  renderItem={({ item }) => (
                    <CustomerPickerRow
                      customer={item}
                      isSelected={item.id === customerId}
                      onSelect={handleSelectCustomer}
                    />
                  )}
                />
              )}
            </View>
          ) : (
            <View className="flex-1 gap-sm">
              <View className="p-sm rounded-md bg-mint-surface border border-outline flex-row items-center justify-between gap-sm">
                <View className="flex-1 min-w-0">
                  <Text className="font-title text-title-sm text-on-surface text-right" numberOfLines={1}>
                    {displayCustomerName}
                  </Text>
                  {displayCustomerPhone ? (
                    <Text className="font-body text-body-sm text-on-surface-muted text-right">
                      {displayCustomerPhone}
                    </Text>
                  ) : null}
                </View>
                {!lockCustomer ? (
                  <Pressable
                    onPress={() => setStep('customer')}
                    className="px-sm py-xs rounded bg-surface-card border border-outline-subtle"
                  >
                    <Text className="font-label text-label-sm text-primary">تغيير العميل</Text>
                  </Pressable>
                ) : null}
              </View>

              <View className="flex-row items-center justify-between gap-sm">
                <Pressable
                  onPress={() => setViewMode('catalog')}
                  className={`flex-1 py-sm rounded-md border items-center ${
                    viewMode === 'catalog'
                      ? 'bg-primary border-primary'
                      : 'bg-surface border-outline-subtle'
                  }`}
                >
                  <Text
                    className={`font-label-bold text-label-md ${
                      viewMode === 'catalog' ? 'text-on-primary' : 'text-on-surface'
                    }`}
                  >
                    المنتجات ({formatNumber(filteredProducts.length)})
                  </Text>
                </Pressable>
                <Pressable
                  onPress={() => setViewMode('cart')}
                  className={`flex-1 py-sm rounded-md border flex-row items-center justify-center gap-xs ${
                    viewMode === 'cart'
                      ? 'bg-primary border-primary'
                      : 'bg-surface border-outline-subtle'
                  }`}
                >
                  <ShoppingBag
                    size={15}
                    color={viewMode === 'cart' ? colors.onPrimary : colors.primary}
                  />
                  <Text
                    className={`font-label-bold text-label-md ${
                      viewMode === 'cart' ? 'text-on-primary' : 'text-on-surface'
                    }`}
                  >
                    السلة ({formatNumber(draftSummary.count)})
                  </Text>
                </Pressable>
              </View>

              {viewMode === 'catalog' ? (
                <>
                  <Input
                    placeholder="ابحث عن منتج..."
                    value={productSearch}
                    onChangeText={setProductSearch}
                  />
                  {loadingProducts ? (
                    <ListSkeleton count={4} />
                  ) : (
                    <FlatList
                      data={filteredProducts}
                      keyExtractor={(item) => item.id}
                      initialNumToRender={12}
                      maxToRenderPerBatch={10}
                      windowSize={5}
                      removeClippedSubviews
                      keyboardShouldPersistTaps="handled"
                      renderItem={({ item }) => (
                        <ProductPickerRow
                          product={item}
                          quantity={qtyByProductId.get(item.id) ?? 0}
                          onAdjust={handleAdjustProduct}
                        />
                      )}
                    />
                  )}
                </>
              ) : (
                <FlatList
                  data={draftItems}
                  keyExtractor={(it, idx) => `${it.productId}-${it.weightOptionId ?? idx}`}
                  ListEmptyComponent={
                    <Text className="font-body text-body-sm text-on-surface-subtle text-center py-lg">
                      لم يتم إضافة منتجات للسلة بعد
                    </Text>
                  }
                  renderItem={({ item: it }) => (
                    <View className="py-sm flex-row items-center justify-between gap-sm border-b border-outline-subtle/60">
                      <View className="flex-1 min-w-0">
                        <Text
                          className="font-title text-title-sm text-on-surface text-right"
                          numberOfLines={1}
                        >
                          {it.name}
                        </Text>
                        <Text className="font-body text-body-sm text-on-surface-subtle text-right">
                          {formatCurrency(it.unitPrice * it.quantity)}
                        </Text>
                      </View>
                      <View className="flex-row items-center gap-xs">
                        <Pressable
                          onPress={() =>
                            setDraftItems((prev) =>
                              updateItemQuantity(prev, it.productId, it.weightOptionId, -1),
                            )
                          }
                          className="w-8 h-8 rounded bg-surface border border-outline-subtle items-center justify-center"
                        >
                          <Minus size={14} color={colors.onSurface} />
                        </Pressable>
                        <Text className="font-title text-title-sm w-6 text-center">
                          {formatNumber(it.quantity)}
                        </Text>
                        <Pressable
                          onPress={() =>
                            setDraftItems((prev) =>
                              updateItemQuantity(prev, it.productId, it.weightOptionId, 1),
                            )
                          }
                          className="w-8 h-8 rounded bg-surface border border-outline-subtle items-center justify-center"
                        >
                          <Plus size={14} color={colors.onSurface} />
                        </Pressable>
                        <Pressable
                          onPress={() =>
                            setDraftItems((prev) =>
                              removeItemFromList(prev, it.productId, it.weightOptionId),
                            )
                          }
                          className="w-8 h-8 rounded-full items-center justify-center"
                        >
                          <Trash2 size={15} color={colors.error} />
                        </Pressable>
                      </View>
                    </View>
                  )}
                />
              )}

              <View className="flex-row items-center justify-between pt-xs border-t border-outline-subtle">
                <Text className="font-title text-title-sm text-on-surface-muted">
                  {STRINGS.cart.subtotal}
                </Text>
                <Text className="font-headline text-title-md text-primary">
                  {formatCurrency(draftSummary.subtotal)}
                </Text>
              </View>

              <View className="flex-row items-center gap-sm pt-xs">
                <Button
                  variant="primary"
                  size="md"
                  isLoading={savingCart}
                  label={STRINGS.common.save}
                  onPress={() => onSave(selectedCustomer, customerId, draftItems)}
                  className="flex-1"
                />
                <Button variant="outline" size="md" label={STRINGS.common.cancel} onPress={onClose} />
              </View>
            </View>
          )}
        </View>
      </View>
    </Modal>
  );
}

/**
 * Dedicated admin screen listing and managing active customer shopping carts.
 */
export function AdminActiveCartsScreen() {
  const showToast = useUiStore((s) => s.showToast);
  const { data: activeCarts = [], isLoading, isError, refetch } = useActiveCarts();
  const { mutateAsync: saveCustomerCart, isPending: savingCart } = useStaffUpdateCustomerCart();

  const [selectedCartUserId, setSelectedCartUserId] = useState<string | null>(null);
  const selectedCart = useMemo(
    () => activeCarts.find((c) => c.userId === selectedCartUserId) ?? null,
    [activeCarts, selectedCartUserId],
  );

  const [builderState, setBuilderState] = useState<{
    lockCustomer: boolean;
    customerId: string;
    items: CartItem[];
  } | null>(null);

  const ownerFromCart = (cart: ActiveCart): CartOwnerMeta => ({
    userId: cart.userId,
    customerName: cart.customerName,
    customerPhone: cart.customerPhone === 'غير مسجل' ? '' : cart.customerPhone,
    customerArea: cart.customerArea,
  });

  const handleDirectCartMutation = async (cart: ActiveCart, nextItems: CartItem[]) => {
    try {
      await saveCustomerCart({ owner: ownerFromCart(cart), items: nextItems });
      if (nextItems.length === 0) {
        setSelectedCartUserId(null);
        showToast('تم تفريغ السلة');
      }
    } catch {
      showToast(STRINGS.common.errorMessage, 'error');
    }
  };

  const openNewCustomerCartModal = () => {
    setBuilderState({ lockCustomer: false, customerId: '', items: [] });
  };

  const openAddProductsForExistingCart = (cart: ActiveCart) => {
    setSelectedCartUserId(null);
    setBuilderState({ lockCustomer: true, customerId: cart.userId, items: [...cart.items] });
  };

  const handleSaveBuilderCart = async (
    customer: User | null,
    customerId: string,
    draftItems: CartItem[],
  ) => {
    if (!customerId) {
      showToast('يرجى اختيار العميل أولاً', 'error');
      return;
    }
    const existingCart = activeCarts.find((c) => c.userId === customerId);
    const owner: CartOwnerMeta = customer
      ? {
          userId: customer.id,
          customerName: customer.name,
          customerPhone: customer.phone === 'غير مسجل' ? '' : customer.phone,
          customerArea: customer.area,
        }
      : existingCart
        ? ownerFromCart(existingCart)
        : {
            userId: customerId,
            customerName: 'عميل طازج',
            customerPhone: '',
            customerArea: '',
          };

    try {
      const wasLocked = builderState?.lockCustomer ?? false;
      setBuilderState(null);
      await saveCustomerCart({ owner, items: draftItems });
      showToast(draftItems.length === 0 ? 'تم تفريغ السلة' : 'تم حفظ السلة بنجاح');
      if (wasLocked && draftItems.length > 0) {
        setSelectedCartUserId(owner.userId);
      }
    } catch {
      showToast(STRINGS.common.errorMessage, 'error');
    }
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-surface">
      <ScreenHeader
        title={STRINGS.admin.activeCartsTitle}
        rightSlot={
          <Pressable
            onPress={() => router.back()}
            hitSlop={8}
            accessibilityRole="button"
            accessibilityLabel={STRINGS.common.back}
            className="w-9 h-9 rounded-full bg-surface-card border border-outline-subtle items-center justify-center active:bg-mint-surface"
          >
            <ArrowRight size={18} color={colors.onSurface} />
          </Pressable>
        }
        leftSlot={<Badge variant="mint" label={formatNumber(activeCarts.length)} />}
      />

      <View className="px-page-x pt-md pb-xs">
        <Button variant="primary" size="md" onPress={openNewCustomerCartModal}>
          <UserPlus size={18} color={colors.onPrimary} />
          <Text className="font-label-bold text-label-md text-on-primary">إضافة سلة لعميل</Text>
        </Button>
      </View>

      {isLoading ? (
        <ListSkeleton count={4} />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : activeCarts.length === 0 ? (
        <EmptyState
          title={STRINGS.admin.activeCartsEmpty}
          subtitle="يمكنك اختيار أي عميل الآن وإضافة منتجات إلى سلته."
          actionLabel="اختيار عميل وإضافة منتجات"
          onAction={openNewCustomerCartModal}
        />
      ) : (
        <FlashList
          data={activeCarts}
          keyExtractor={(item) => item.userId}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 }}
          renderItem={({ item: cart }) => (
            <Pressable
              onPress={() => setSelectedCartUserId(cart.userId)}
              className="active:opacity-90 mb-md"
            >
              <Card className="flex-row items-center justify-between gap-md">
                <View className="flex-row items-center gap-md flex-1 min-w-0">
                  <View className="w-11 h-11 rounded-md bg-mint-surface items-center justify-center shrink-0">
                    <ShoppingCart size={20} color={colors.primary} />
                  </View>
                  <View className="flex-1 min-w-0 gap-xs">
                    <Text
                      className="font-title text-title-sm text-on-surface text-right"
                      numberOfLines={1}
                    >
                      {cart.customerName}
                    </Text>
                    <Text
                      className="font-body text-body-sm text-on-surface-subtle text-right"
                      style={{ fontVariant: ['tabular-nums'] }}
                      numberOfLines={1}
                    >
                      {formatNumber(cart.itemsCount)} {STRINGS.admin.activeCartsItemsSuffix}
                      {cart.customerArea ? ` • ${cart.customerArea}` : ''}
                    </Text>
                  </View>
                </View>
                <Text
                  className="font-headline text-title-sm text-primary"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  {formatCurrency(cart.subtotal)}
                </Text>
              </Card>
            </Pressable>
          )}
        />
      )}

      {selectedCart ? (
        <CartDetailsModal
          cart={selectedCart}
          savingCart={savingCart}
          onClose={() => setSelectedCartUserId(null)}
          onOpenAddProducts={openAddProductsForExistingCart}
          onMutateItems={handleDirectCartMutation}
        />
      ) : null}

      {builderState ? (
        <CartBuilderModal
          lockCustomer={builderState.lockCustomer}
          initialCustomerId={builderState.customerId}
          initialItems={builderState.items}
          activeCarts={activeCarts}
          savingCart={savingCart}
          onClose={() => setBuilderState(null)}
          onSave={handleSaveBuilderCart}
        />
      ) : null}
    </SafeAreaView>
  );
}
