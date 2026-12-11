import { FlashList } from '@shopify/flash-list';
import { router } from 'expo-router';
import { Pencil, RotateCcw } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { STRINGS } from '@/constants/strings';
import { OrderItemsEditorModal } from '@/features/orders/components/OrderItemsEditorModal';
import { OrderProgressTracker } from '@/features/orders/components/OrderProgressTracker';
import {
  useCustomerUpdateOrderItems,
  useOrders,
} from '@/features/orders/hooks/useOrders';
import { useAppSettings } from '@/features/profile/hooks/useProfile';
import { formatCurrency, formatNumber, formatShortDate } from '@/lib/format';
import { useAuthStore } from '@/store/authStore';
import { useCartStore } from '@/store/cartStore';
import { useUiStore } from '@/store/uiStore';
import { colors } from '@/theme/tokens';
import type { Order } from '@/types/domain';

export function OrdersScreen() {
  const user = useAuthStore((s) => s.user);
  const addItem = useCartStore((s) => s.addItem);
  const showToast = useUiStore((s) => s.showToast);

  const [activeTab, setActiveTab] = useState<'active' | 'past'>('active');
  const [editingOrder, setEditingOrder] = useState<Order | null>(null);

  const {
    data: orders = [],
    isLoading,
    isError,
    refetch,
  } = useOrders({ customerId: user?.id });
  const { mutateAsync: updateCustomerOrder, isPending: isSavingEdit } =
    useCustomerUpdateOrderItems();
  const { data: settings = [] } = useAppSettings();
  const currentFreeThreshold = Number(
    settings.find((s) => s.key === 'free_delivery_threshold')?.value ?? '450',
  ) || 0;

  const activeOrders = orders.filter(
    (o) => o.status === 'pending' || o.status === 'processing' || o.status === 'on_the_way',
  );
  const pastOrders = orders.filter(
    (o) => o.status === 'delivered' || o.status === 'cancelled',
  );

  const displayedOrders = activeTab === 'active' ? activeOrders : pastOrders;

  const handleReorder = (order: Order) => {
    order.items.forEach((item) => {
      addItem(
        {
          productId: item.productId,
          weightOptionId: `${item.productId}-reorder`,
          name: item.name,
          imageKey: item.imageKey,
          unitLabel: item.unitLabel,
          unitPrice: item.unitPrice,
        },
        item.quantity,
      );
    });
    showToast(STRINGS.orders.reorderedSuccess);
    router.push('/(user)/(tabs)/cart');
  };

  const renderOrderItem = ({ item: order }: { item: Order }) => {
    const threshold = order.freeDeliveryThreshold ?? currentFreeThreshold;
    const deliveryNote =
      order.deliveryFee === 0
        ? threshold > 0
          ? `التوصيل مجاني لأن قيمة الطلب (${formatCurrency(order.subtotal)}) تخطت ${formatCurrency(threshold)}`
          : 'التوصيل مجاني'
        : threshold > 0
          ? `رسوم التوصيل ${formatCurrency(order.deliveryFee)} (قيمة الطلب أقل من ${formatCurrency(threshold)})`
          : `رسوم التوصيل ${formatCurrency(order.deliveryFee)}`;

    if (activeTab === 'active') {
      const canCustomerEdit = order.status === 'pending' || order.status === 'processing';
      return (
        <Card className="gap-base mb-md">
          <View className="flex-row items-center justify-between gap-sm pb-sm border-b border-outline-subtle">
            <View className="gap-xs">
              <Text
                className="font-title text-title-md text-on-surface text-right"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {STRINGS.orders.orderPrefix} {order.code}
              </Text>
              <Text
                className="font-body text-body-sm text-on-surface-subtle text-right"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {formatShortDate(order.createdAt)} • {formatNumber(order.itemsCount)}{' '}
                {STRINGS.cart.itemsSuffix}
              </Text>
            </View>
            <Text
              className="font-headline text-title-md text-primary"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatCurrency(order.total)}
            </Text>
          </View>

          <View className="gap-xs">
            <Text className="font-body text-body-sm text-primary text-right">
              {deliveryNote}
            </Text>
            {order.discount > 0 ? (
              <Text className="font-body text-body-sm text-primary text-right">
                {`خصم كوبون${order.promoCode ? ` (${order.promoCode})` : ''}: - ${formatCurrency(order.discount)}`}
              </Text>
            ) : null}
          </View>

          <OrderProgressTracker status={order.status} etaMinutes={order.etaMinutes} />

          {canCustomerEdit ? (
            <Button
              variant="mint-outline"
              size="sm"
              onPress={() => setEditingOrder(order)}
            >
              <Pencil size={15} color={colors.primary} />
              <Text className="font-label-bold text-label-md text-primary">
                تعديل الطلب
              </Text>
            </Button>
          ) : null}
        </Card>
      );
    }

    const isCancelled = order.status === 'cancelled';
    return (
      <Card className="gap-md mb-md">
        <View className="flex-row items-center justify-between gap-sm">
          <View className="gap-xs">
            <Text
              className="font-title text-title-md text-on-surface text-right"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {STRINGS.orders.orderPrefix} {order.code}
            </Text>
            <Text
              className="font-body text-body-sm text-on-surface-subtle text-right"
              style={{ fontVariant: ['tabular-nums'] }}
            >
              {formatShortDate(order.createdAt)} • {formatNumber(order.itemsCount)}{' '}
              {STRINGS.cart.itemsSuffix}
            </Text>
          </View>
          <Badge
            variant={isCancelled ? 'error' : 'mint'}
            label={STRINGS.orders.statusLabels[order.status]}
          />
        </View>

        <Text className="font-body text-body-sm text-on-surface-muted text-right">
          {deliveryNote}
        </Text>
        {order.discount > 0 ? (
          <Text className="font-body text-body-sm text-primary text-right">
            {`خصم كوبون${order.promoCode ? ` (${order.promoCode})` : ''}: - ${formatCurrency(order.discount)}`}
          </Text>
        ) : null}

        <View className="flex-row items-center justify-between gap-sm pt-sm border-t border-outline-subtle">
          <Text
            className="font-headline text-title-md text-on-surface"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatCurrency(order.total)}
          </Text>
          <Button variant="mint" size="sm" onPress={() => handleReorder(order)}>
            <RotateCcw size={16} color={colors.primary} />
            <Text className="font-label text-label-md text-on-mint-surface">
              {STRINGS.orders.reorder}
            </Text>
          </Button>
        </View>
      </Card>
    );
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-surface">
      <ScreenHeader title={STRINGS.orders.title} />

      <View className="px-page-x pt-base pb-md">
        <View className="flex-row gap-xs p-xs bg-surface-subtle rounded-md border border-outline-subtle">
          <Pressable
            onPress={() => setActiveTab('active')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'active' }}
            className={`flex-1 py-sm px-md rounded-sm items-center ${
              activeTab === 'active'
                ? 'bg-surface-card border border-outline-subtle'
                : ''
            }`}
          >
            <Text
              className={`font-label-bold text-label-lg ${
                activeTab === 'active' ? 'text-primary' : 'text-on-surface-muted'
              }`}
            >
              {STRINGS.orders.activeTab}
            </Text>
          </Pressable>

          <Pressable
            onPress={() => setActiveTab('past')}
            accessibilityRole="tab"
            accessibilityState={{ selected: activeTab === 'past' }}
            className={`flex-1 py-sm px-md rounded-sm items-center ${
              activeTab === 'past'
                ? 'bg-surface-card border border-outline-subtle'
                : ''
            }`}
          >
            <Text
              className={`font-label-bold text-label-lg ${
                activeTab === 'past' ? 'text-primary' : 'text-on-surface-muted'
              }`}
            >
              {STRINGS.orders.pastTab}
            </Text>
          </Pressable>
        </View>
      </View>

      {isLoading ? (
        <ListSkeleton count={3} />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : displayedOrders.length === 0 ? (
        <EmptyState
          title={
            activeTab === 'active' ? STRINGS.orders.emptyActive : STRINGS.orders.emptyPast
          }
        />
      ) : (
        <FlashList
          data={displayedOrders}
          renderItem={renderOrderItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 24 }}
        />
      )}

      {editingOrder ? (
        <OrderItemsEditorModal
          order={editingOrder}
          mode="customer"
          isSaving={isSavingEdit}
          onClose={() => setEditingOrder(null)}
          onSave={async (nextItems) => {
            try {
              await updateCustomerOrder({
                orderId: editingOrder.id,
                items: nextItems.map((it) => ({
                  productId: it.productId,
                  quantity: it.quantity,
                })),
              });
              showToast('تم تعديل طلبك وإرساله للمراجعة والتأكيد');
              setEditingOrder(null);
            } catch (err) {
              const msg = err instanceof Error ? err.message : STRINGS.common.errorMessage;
              showToast(msg || STRINGS.common.errorMessage, 'error');
            }
          }}
        />
      ) : null}
    </SafeAreaView>
  );
}
