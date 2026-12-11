import { Image } from 'expo-image';
import { Minus, Plus, ShoppingBag, Trash2, X } from 'lucide-react-native';
import { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { ListSkeleton } from '@/components/ui/StateViews';
import { STRINGS } from '@/constants/strings';
import { useProducts } from '@/features/products/hooks/useProducts';
import { useAppSettings, useServiceAreas } from '@/features/profile/hooks/useProfile';
import { formatCurrency, formatNumber } from '@/lib/format';
import { getLocalImage } from '@/lib/images';
import { colors } from '@/theme/tokens';
import type { Order, OrderItem, Product } from '@/types/domain';

function adjustProductInOrder(items: OrderItem[], product: Product, delta: number): OrderItem[] {
  const idx = items.findIndex((it) => it.productId === product.id);
  if (idx >= 0) {
    const nextQty = items[idx].quantity + delta;
    if (nextQty <= 0) {
      return items.filter((_, i) => i !== idx);
    }
    return items.map((it, i) => (i === idx ? { ...it, quantity: nextQty } : it));
  }
  if (delta <= 0) return items;
  return [
    ...items,
    {
      productId: product.id,
      name: product.name,
      unitLabel: product.unitLabel || 'عبوة',
      unitPrice: product.price,
      quantity: delta,
      imageKey: product.imageKey,
    },
  ];
}

const CatalogProductRow = memo(function CatalogProductRow({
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
      <View className="flex-row items-center gap-sm flex-1 min-w-0">
        <Image
          source={getLocalImage(product.imageKey)}
          contentFit="cover"
          style={{ width: 40, height: 40, borderRadius: 8 }}
          accessibilityLabel={product.name}
        />
        <View className="flex-1 min-w-0">
          <Text className="font-title text-title-sm text-on-surface text-right" numberOfLines={1}>
            {product.name}
          </Text>
          <Text className="font-body text-body-sm text-primary text-right">
            {formatCurrency(product.price)} / {product.unitLabel}
          </Text>
        </View>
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
          className="px-md py-xs rounded-md bg-mint-surface border border-outline flex-row items-center gap-xs shrink-0"
        >
          <Plus size={14} color={colors.primary} />
          <Text className="font-label-bold text-label-sm text-primary">إضافة</Text>
        </Pressable>
      )}
    </View>
  );
});

export function OrderItemsEditorModal({
  order,
  mode,
  isSaving,
  onClose,
  onSave,
}: {
  order: Order;
  mode: 'staff' | 'customer';
  isSaving: boolean;
  onClose: () => void;
  onSave: (items: OrderItem[]) => Promise<void>;
}) {
  const { data: products = [], isLoading: loadingProducts } = useProducts();
  const { data: settings = [] } = useAppSettings();
  const { data: serviceAreas = [] } = useServiceAreas();

  const [viewMode, setViewMode] = useState<'items' | 'catalog'>('items');
  const [productSearch, setProductSearch] = useState('');
  const [draftItems, setDraftItems] = useState<OrderItem[]>(() => [...order.items]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    return products
      .filter((p) => p.isActive !== false)
      .filter(
        (p) =>
          !q || p.name.toLowerCase().includes(q) || p.categoryName.toLowerCase().includes(q),
      );
  }, [products, productSearch]);

  const qtyByProductId = useMemo(() => {
    const map = new Map<string, number>();
    draftItems.forEach((it) => {
      map.set(it.productId, (map.get(it.productId) ?? 0) + it.quantity);
    });
    return map;
  }, [draftItems]);

  const baseDeliveryFee =
    Number(settings.find((s) => s.key === 'delivery_fee')?.value ?? '20') || 20;
  const freeThreshold =
    order.freeDeliveryThreshold ??
    (Number(settings.find((s) => s.key === 'free_delivery_threshold')?.value ?? '450') || 0);

  const subtotal = useMemo(
    () => Number(draftItems.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0).toFixed(2)),
    [draftItems],
  );
  const deliveryFee =
    freeThreshold > 0 && subtotal >= freeThreshold ? 0 : baseDeliveryFee;
  const discount = Number(Math.min(order.discount ?? 0, subtotal).toFixed(2));
  const total = Number(Math.max(0, subtotal + deliveryFee - discount).toFixed(2));
  const totalQty = useMemo(
    () => draftItems.reduce((sum, i) => sum + i.quantity, 0),
    [draftItems],
  );

  const matchedArea = useMemo(
    () => serviceAreas.find((a) => a.name.trim() === order.customerArea.trim()) ?? null,
    [serviceAreas, order.customerArea],
  );
  const minAreaItems = mode === 'customer' ? matchedArea?.minItemsCount ?? 0 : 0;
  const minAreaTotal = mode === 'customer' ? matchedArea?.minOrderTotal ?? 0 : 0;
  const missingItems =
    minAreaItems > 0 && draftItems.length < minAreaItems ? minAreaItems - draftItems.length : 0;
  const missingTotal =
    minAreaTotal > 0 && total < minAreaTotal ? Number((minAreaTotal - total).toFixed(2)) : 0;
  const belowAreaLimits = missingItems > 0 || missingTotal > 0;

  const handleAdjustProduct = useCallback((product: Product, delta: number) => {
    setDraftItems((prev) => adjustProductInOrder(prev, product, delta));
  }, []);

  const handleAdjustOrderItem = useCallback((productId: string, delta: number) => {
    setDraftItems((prev) =>
      prev
        .map((it) => (it.productId === productId ? { ...it, quantity: it.quantity + delta } : it))
        .filter((it) => it.quantity > 0),
    );
  }, []);

  return (
    <Modal visible transparent animationType="slide" onRequestClose={onClose}>
      <View className="flex-1 bg-on-surface/40 justify-end">
        <Pressable style={StyleSheet.absoluteFill} onPress={onClose} />
        <View
          style={{ height: '88%' }}
          className="bg-surface-card rounded-t-xl p-lg gap-md border-t border-outline-subtle"
        >
          <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
            <View className="flex-1 min-w-0">
              <Text className="font-headline text-title-lg text-on-surface text-right">
                تعديل الطلب {order.code}
              </Text>
              <Text className="font-body text-body-sm text-on-surface-subtle text-right">
                {mode === 'customer'
                  ? 'بعد الحفظ سيعود الطلب لحالة المراجعة لتأكيده من المتجر'
                  : 'سيصل إشعار للعميل فور حفظ التعديلات'}
              </Text>
            </View>
            <Pressable onPress={onClose} hitSlop={8}>
              <X size={20} color={colors.onSurfaceMuted} />
            </Pressable>
          </View>

          <View className="flex-row items-center gap-sm">
            <Pressable
              onPress={() => setViewMode('items')}
              className={`flex-1 py-sm rounded-md border flex-row items-center justify-center gap-xs ${
                viewMode === 'items'
                  ? 'bg-primary border-primary'
                  : 'bg-surface border-outline-subtle'
              }`}
            >
              <ShoppingBag
                size={15}
                color={viewMode === 'items' ? colors.onPrimary : colors.primary}
              />
              <Text
                className={`font-label-bold text-label-md ${
                  viewMode === 'items' ? 'text-on-primary' : 'text-on-surface'
                }`}
              >
                أصناف الطلب ({formatNumber(totalQty)})
              </Text>
            </Pressable>
            <Pressable
              onPress={() => setViewMode('catalog')}
              className={`flex-1 py-sm rounded-md border flex-row items-center justify-center gap-xs ${
                viewMode === 'catalog'
                  ? 'bg-primary border-primary'
                  : 'bg-surface border-outline-subtle'
              }`}
            >
              <Plus size={15} color={viewMode === 'catalog' ? colors.onPrimary : colors.primary} />
              <Text
                className={`font-label-bold text-label-md ${
                  viewMode === 'catalog' ? 'text-on-primary' : 'text-on-surface'
                }`}
              >
                إضافة منتجات
              </Text>
            </Pressable>
          </View>

          {viewMode === 'items' ? (
            <FlatList
              data={draftItems}
              keyExtractor={(it, idx) => `${it.productId}-${idx}`}
              style={{ flex: 1 }}
              ListEmptyComponent={
                <Text className="font-body text-body-sm text-error text-center py-lg">
                  يجب أن يحتوي الطلب على منتج واحد على الأقل
                </Text>
              }
              renderItem={({ item: it }) => (
                <View className="py-sm px-xs flex-row items-center justify-between gap-sm border-b border-outline-subtle/60">
                  <View className="flex-row items-center gap-sm flex-1 min-w-0">
                    <Image
                      source={getLocalImage(it.imageKey)}
                      contentFit="cover"
                      style={{ width: 42, height: 42, borderRadius: 8 }}
                      accessibilityLabel={it.name}
                    />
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
                  </View>
                  <View className="flex-row items-center gap-xs">
                    <Pressable
                      onPress={() => handleAdjustOrderItem(it.productId, -1)}
                      className="w-8 h-8 rounded bg-surface border border-outline-subtle items-center justify-center"
                    >
                      <Minus size={14} color={colors.onSurface} />
                    </Pressable>
                    <Text className="font-title text-title-sm w-6 text-center">
                      {formatNumber(it.quantity)}
                    </Text>
                    <Pressable
                      onPress={() => handleAdjustOrderItem(it.productId, 1)}
                      className="w-8 h-8 rounded bg-surface border border-outline-subtle items-center justify-center"
                    >
                      <Plus size={14} color={colors.onSurface} />
                    </Pressable>
                    <Pressable
                      onPress={() =>
                        setDraftItems((prev) => prev.filter((p) => p.productId !== it.productId))
                      }
                      className="w-8 h-8 rounded-full items-center justify-center"
                    >
                      <Trash2 size={15} color={colors.error} />
                    </Pressable>
                  </View>
                </View>
              )}
            />
          ) : (
            <View className="flex-1 gap-sm">
              <Input
                placeholder="ابحث عن منتج لإضافته..."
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
                    <CatalogProductRow
                      product={item}
                      quantity={qtyByProductId.get(item.id) ?? 0}
                      onAdjust={handleAdjustProduct}
                    />
                  )}
                />
              )}
            </View>
          )}

          {belowAreaLimits ? (
            <View className="p-sm rounded-md bg-error-container/60 border border-error/40 gap-xs">
              {missingItems > 0 ? (
                <Text className="font-body text-body-sm text-error text-right">
                  • الحد الأدنى لمنطقة {order.customerArea}: {formatNumber(minAreaItems)} صنف (متبقي{' '}
                  {formatNumber(missingItems)})
                </Text>
              ) : null}
              {missingTotal > 0 ? (
                <Text className="font-body text-body-sm text-error text-right">
                  • الحد الأدنى للفاتورة: {formatCurrency(minAreaTotal)} (متبقي{' '}
                  {formatCurrency(missingTotal)})
                </Text>
              ) : null}
            </View>
          ) : null}

          <View className="p-sm rounded-md bg-surface border border-outline-subtle gap-xs">
            <View className="flex-row items-center justify-between">
              <Text className="font-body text-body-sm text-on-surface-muted">
                {STRINGS.cart.subtotal} • {STRINGS.cart.deliveryFee}
              </Text>
              <Text className="font-label text-label-md text-on-surface">
                {formatCurrency(subtotal)} •{' '}
                {deliveryFee === 0 ? 'مجاني' : formatCurrency(deliveryFee)}
              </Text>
            </View>
            <View className="flex-row items-center justify-between pt-xs border-t border-outline-subtle">
              <Text className="font-headline text-title-sm text-on-surface">الإجمالي الجديد</Text>
              <Text className="font-headline text-title-md text-primary">
                {formatCurrency(total)}
              </Text>
            </View>
          </View>

          <View className="flex-row items-center gap-sm">
            <Button
              variant="primary"
              size="md"
              disabled={draftItems.length === 0 || belowAreaLimits}
              isLoading={isSaving}
              label="حفظ التعديلات"
              onPress={() => onSave(draftItems)}
              className="flex-1"
            />
            <Button variant="outline" size="md" label={STRINGS.common.cancel} onPress={onClose} />
          </View>
        </View>
      </View>
    </Modal>
  );
}
