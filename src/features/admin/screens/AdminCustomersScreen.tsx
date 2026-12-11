import { FlashList } from '@shopify/flash-list';
import { Image } from 'expo-image';
import * as Location from 'expo-location';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Link2,
  LocateFixed,
  Map as MapIcon,
  MapPin,
  MessageCircle,
  Pencil,
  Phone,
  ReceiptText,
  Search,
  Store,
  User as UserIcon,
  X,
} from 'lucide-react-native';
import { useMemo, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { AreaSelectField } from '@/components/ui/AreaSelectField';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { STRINGS } from '@/constants/strings';
import {
  useCustomerAddresses,
  useCustomers,
  useUpdateCustomerDetails,
  useUpdateCustomerStatus,
} from '@/features/customers/hooks/useCustomers';
import { useOrders } from '@/features/orders/hooks/useOrders';
import { MapLocationPickerModal } from '@/features/profile/components/MapLocationPickerModal';
import { callPhoneNumber, openMapLocation, openWhatsappChat } from '@/lib/contact';
import { env } from '@/lib/env';
import { formatCurrency, formatNumber, formatShortDate } from '@/lib/format';
import {
  formatLatLngCoords,
  resolveGoogleMapsLocation,
  useResolvedGeoAddress,
} from '@/lib/geocoding';
import { getLocalImage } from '@/lib/images';
import { firebaseAuth } from '@/services/firebase/app';
import { useUiStore } from '@/store/uiStore';
import { colors } from '@/theme/tokens';
import type { Order, OrderStatus, User } from '@/types/domain';

const PAGE_SIZE = 15;

type CustomerModalMode = null | 'details' | 'orders' | 'edit';

const STATUS_BADGE_VARIANT: Record<OrderStatus, 'mint' | 'warning' | 'neutral' | 'error'> = {
  pending: 'warning',
  processing: 'mint',
  on_the_way: 'mint',
  delivered: 'neutral',
  cancelled: 'error',
};

function CustomerHistoryOrderCard({
  order,
  expanded,
  onToggle,
}: {
  order: Order;
  expanded: boolean;
  onToggle: () => void;
}) {
  const { address: resolvedAddress, coordsText } = useResolvedGeoAddress({
    latitude: expanded ? order.customerLatitude : null,
    longitude: expanded ? order.customerLongitude : null,
    fallback: order.customerAddress || order.customerArea,
  });

  return (
    <View className="p-md rounded-lg border border-outline-subtle bg-surface gap-sm">
      <Pressable
        onPress={onToggle}
        className="flex-row items-center justify-between gap-sm active:opacity-80"
      >
        <View className="flex-1 min-w-0 gap-xs">
          <View className="flex-row items-center gap-xs flex-wrap">
            <Text className="font-title text-title-sm text-on-surface text-right">
              {order.code}
            </Text>
            <Badge
              variant={STATUS_BADGE_VARIANT[order.status]}
              label={STRINGS.orders.statusLabels[order.status]}
            />
          </View>
          <Text className="font-body text-body-sm text-on-surface-subtle text-right">
            {formatShortDate(order.createdAt)} • {formatNumber(order.itemsCount)}{' '}
            {STRINGS.admin.activeCartsItemsSuffix}
          </Text>
        </View>
        <View className="flex-row items-center gap-xs shrink-0">
          <Text
            className="font-headline text-title-sm text-primary"
            style={{ fontVariant: ['tabular-nums'] }}
          >
            {formatCurrency(order.total)}
          </Text>
          {expanded ? (
            <ChevronUp size={18} color={colors.primary} />
          ) : (
            <ChevronDown size={18} color={colors.onSurfaceMuted} />
          )}
        </View>
      </Pressable>

      {expanded ? (
        <View className="gap-sm pt-sm border-t border-outline-subtle">
          <View className="gap-xs">
            <Text className="font-body text-body-sm text-on-surface-muted text-right">
              {resolvedAddress}
            </Text>
            {coordsText ? (
              <Text
                className="font-body text-body-sm text-primary text-right"
                style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}
              >
                {coordsText}
              </Text>
            ) : null}
          </View>

          <View className="gap-xs">
            {order.items.map((it, idx) => (
              <View
                key={`${it.productId}-${idx}`}
                className="p-sm rounded-md border border-outline-subtle bg-surface-card flex-row items-center justify-between gap-sm"
              >
                <View className="flex-row items-center gap-sm flex-1 min-w-0">
                  <Image
                    source={getLocalImage(it.imageKey)}
                    contentFit="cover"
                    style={{ width: 40, height: 40, borderRadius: 8 }}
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
            ))}
          </View>

          <View className="gap-xs p-sm rounded-md bg-surface-card border border-outline-subtle">
            <View className="flex-row items-center justify-between">
              <Text className="font-body text-body-sm text-on-surface-muted">
                {STRINGS.cart.subtotal}
              </Text>
              <Text
                className="font-label text-label-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {formatCurrency(order.subtotal)}
              </Text>
            </View>
            <View className="flex-row items-center justify-between">
              <Text className="font-body text-body-sm text-on-surface-muted">
                {STRINGS.cart.deliveryFee}
              </Text>
              <Text
                className="font-label text-label-md text-on-surface"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {order.deliveryFee === 0 ? 'مجاني' : formatCurrency(order.deliveryFee)}
              </Text>
            </View>
            {order.discount > 0 ? (
              <View className="flex-row items-center justify-between">
                <Text className="font-body text-body-sm text-primary">
                  {`خصم كوبون${order.promoCode ? ` (${order.promoCode})` : ''}`}
                </Text>
                <Text
                  className="font-label text-label-md text-primary"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  - {formatCurrency(order.discount)}
                </Text>
              </View>
            ) : null}
            <View className="flex-row items-center justify-between pt-xs border-t border-outline-subtle">
              <Text className="font-headline text-title-sm text-on-surface">
                {STRINGS.cart.total}
              </Text>
              <Text
                className="font-headline text-title-md text-primary"
                style={{ fontVariant: ['tabular-nums'] }}
              >
                {formatCurrency(order.total)}
              </Text>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

export function AdminCustomersScreen() {
  const showToast = useUiStore((s) => s.showToast);
  const { data: customers = [], isLoading, isError, refetch } = useCustomers();
  const { mutateAsync: updateStatus, isPending: isUpdating } = useUpdateCustomerStatus();
  const { mutateAsync: updateDetails, isPending: isSavingDetails } = useUpdateCustomerDetails();

  const [visibleCount, setVisibleCount] = useState(PAGE_SIZE);
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCustomer, setSelectedCustomer] = useState<User | null>(null);
  const [modalMode, setModalMode] = useState<CustomerModalMode>(null);
  const [expandedOrderId, setExpandedOrderId] = useState<string | null>(null);

  // Edit form states
  const [editName, setEditName] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editArea, setEditArea] = useState('');
  const [editStoreName, setEditStoreName] = useState('');
  const [editManualAddress, setEditManualAddress] = useState('');
  const [editPassword, setEditPassword] = useState('');
  const [editCoords, setEditCoords] = useState<{ latitude: number; longitude: number } | null>(null);
  const [mapsLink, setMapsLink] = useState('');
  const [resolvingLink, setResolvingLink] = useState(false);
  const [locating, setLocating] = useState(false);
  const [mapPickerOpen, setMapPickerOpen] = useState(false);

  const { data: customerOrders = [] } = useOrders(
    selectedCustomer && modalMode === 'orders' ? { customerId: selectedCustomer.id } : {},
  );
  const { data: customerAddresses = [] } = useCustomerAddresses(
    selectedCustomer && (modalMode === 'details' || modalMode === 'edit')
      ? selectedCustomer.id
      : null,
  );

  const filteredCustomers = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return customers;
    return customers.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.area.toLowerCase().includes(q) ||
        (c.storeName?.toLowerCase().includes(q) ?? false) ||
        c.email.toLowerCase().includes(q),
    );
  }, [customers, searchQuery]);

  const visibleCustomers = filteredCustomers.slice(0, visibleCount);
  const hasMore = visibleCustomers.length < filteredCustomers.length;

  const handleLoadMore = () => {
    if (hasMore) {
      setVisibleCount((prev) => Math.min(filteredCustomers.length, prev + PAGE_SIZE));
    }
  };

  const openCustomerModal = (customer: User, mode: 'details' | 'orders' | 'edit') => {
    setSelectedCustomer(customer);
    setModalMode(mode);
    setExpandedOrderId(null);
    if (mode === 'edit') {
      setEditName(customer.name);
      setEditPhone(customer.phone === 'غير مسجل' ? '' : customer.phone);
      setEditArea(customer.area);
      setEditStoreName(customer.storeName ?? '');
      setEditManualAddress(customer.manualAddress ?? '');
      setEditPassword('');
      setMapsLink('');
      setEditCoords(
        customer.latitude != null && customer.longitude != null
          ? { latitude: customer.latitude, longitude: customer.longitude }
          : null,
      );
    }
  };

  const closeCustomerModal = () => {
    setModalMode(null);
    setSelectedCustomer(null);
    setExpandedOrderId(null);
    setMapPickerOpen(false);
  };

  const handleToggleStatus = async (customer: User) => {
    const nextStatus = customer.status === 'active' ? 'suspended' : 'active';
    const updated = await updateStatus({ customerId: customer.id, status: nextStatus });
    setSelectedCustomer(updated);
    showToast(STRINGS.admin.statusUpdated);
  };

  const handleDetectCurrentLocation = async () => {
    setLocating(true);
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        showToast(STRINGS.auth.locationPermissionDenied, 'error');
        return;
      }
      let pos = await Location.getCurrentPositionAsync({
        accuracy: Location.Accuracy.Balanced,
      }).catch(() => null);
      if (!pos) {
        pos = await Location.getLastKnownPositionAsync().catch(() => null);
      }
      if (!pos) {
        showToast(STRINGS.auth.locationFailed, 'error');
        return;
      }
      setEditCoords({ latitude: pos.coords.latitude, longitude: pos.coords.longitude });
      showToast(STRINGS.auth.locationDetected);
    } catch {
      showToast(STRINGS.auth.locationFailed, 'error');
    } finally {
      setLocating(false);
    }
  };

  const handleResolveMapsLink = async () => {
    if (!mapsLink.trim()) {
      showToast('أدخل رابط خرائط جوجل أولاً', 'error');
      return;
    }
    setResolvingLink(true);
    try {
      const idToken = (await firebaseAuth.currentUser?.getIdToken().catch(() => null)) ?? null;
      const coords = await resolveGoogleMapsLocation({
        url: mapsLink.trim(),
        workerBaseUrl: env.r2UploadUrl,
        idToken,
      });
      setEditCoords(coords);
      showToast('تم استخراج الموقع من الرابط بنجاح');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذر قراءة الرابط';
      showToast(msg, 'error');
    } finally {
      setResolvingLink(false);
    }
  };

  const handleSaveEdit = async () => {
    if (!selectedCustomer) return;
    if (!editName.trim() || !editPhone.trim() || !editArea.trim()) {
      showToast(STRINGS.common.requiredField, 'error');
      return;
    }
    if (editPassword.trim() && editPassword.trim().length < 6) {
      showToast(STRINGS.auth.validation.passwordMin, 'error');
      return;
    }
    try {
      const updated = await updateDetails({
        customerId: selectedCustomer.id,
        fullName: editName.trim(),
        phone: editPhone.trim(),
        area: editArea.trim(),
        storeName: editStoreName.trim() || null,
        manualAddress: editManualAddress.trim() || null,
        latitude: editCoords?.latitude ?? null,
        longitude: editCoords?.longitude ?? null,
        ...(editPassword.trim() ? { newPassword: editPassword.trim() } : {}),
      });
      setSelectedCustomer(updated);
      showToast('تم تحديث بيانات العميل بنجاح');
      closeCustomerModal();
    } catch (err) {
      const msg = err instanceof Error ? err.message : STRINGS.common.errorMessage;
      showToast(msg || STRINGS.common.errorMessage, 'error');
    }
  };

  const defaultAddress =
    customerAddresses.find((a) => a.isDefault) ?? customerAddresses[0] ?? null;

  const resolvedLat = defaultAddress?.latitude ?? selectedCustomer?.latitude ?? null;
  const resolvedLng = defaultAddress?.longitude ?? selectedCustomer?.longitude ?? null;
  const resolvedAddressText =
    selectedCustomer?.manualAddress ||
    (defaultAddress
      ? `${defaultAddress.street}، ${defaultAddress.area}، ${defaultAddress.city}`
      : selectedCustomer?.area ?? '');
  const { address: geoCustomerAddress, coordsText: customerCoordsText } = useResolvedGeoAddress({
    latitude: resolvedLat,
    longitude: resolvedLng,
    fallback: resolvedAddressText,
  });

  const handleOpenLocation = () =>
    openMapLocation({
      latitude: resolvedLat,
      longitude: resolvedLng,
      addressText: resolvedAddressText,
    });

  const handleCallCustomer = (phone: string) => callPhoneNumber(phone);
  const handleWhatsappCustomer = (phone: string) => openWhatsappChat(phone);

  const editCoordsText = formatLatLngCoords(editCoords?.latitude, editCoords?.longitude);

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-surface">
      <ScreenHeader
        title={STRINGS.admin.customersTitle}
        leftSlot={
          <Badge
            variant="mint"
            label={`${formatNumber(customers.length)} ${STRINGS.admin.customersBadgeSuffix}`}
          />
        }
      />

      <View className="px-page-x pt-md pb-xs">
        <View className="flex-row items-center gap-sm bg-surface-card border border-outline-subtle rounded-md px-md min-h-[44px]">
          <Search size={18} color={colors.onSurfaceSubtle} />
          <TextInput
            value={searchQuery}
            onChangeText={(text) => {
              setSearchQuery(text);
              setVisibleCount(PAGE_SIZE);
            }}
            placeholder={STRINGS.admin.searchCustomersPlaceholder}
            placeholderTextColor={colors.onSurfaceSubtle}
            textAlign="right"
            className="flex-1 font-body text-body-md text-on-surface py-xs"
          />
          {searchQuery ? (
            <Pressable
              onPress={() => {
                setSearchQuery('');
                setVisibleCount(PAGE_SIZE);
              }}
              hitSlop={8}
            >
              <X size={16} color={colors.onSurfaceSubtle} />
            </Pressable>
          ) : null}
        </View>
      </View>

      {isLoading ? (
        <ListSkeleton count={4} />
      ) : isError ? (
        <ErrorState onRetry={refetch} />
      ) : filteredCustomers.length === 0 ? (
        <EmptyState />
      ) : (
        <FlashList
          data={visibleCustomers}
          keyExtractor={(item) => item.id}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.4}
          contentContainerStyle={{ paddingHorizontal: 16, paddingTop: 12, paddingBottom: 24 }}
          renderItem={({ item: customer }) => {
            const isSuspended = customer.status === 'suspended';
            return (
              <Card className="gap-sm mb-md">
                <View className="flex-row items-center justify-between gap-md">
                  <View className="flex-row items-center gap-md flex-1 min-w-0">
                    {customer.avatarKey ? (
                      <Image
                        source={getLocalImage(customer.avatarKey)}
                        contentFit="cover"
                        style={{ width: 44, height: 44, borderRadius: 9999 }}
                        accessibilityLabel={customer.name}
                      />
                    ) : (
                      <View
                        className={`w-11 h-11 rounded-full items-center justify-center shrink-0 ${
                          isSuspended ? 'bg-surface-subtle' : 'bg-mint-surface'
                        }`}
                      >
                        <Text
                          className={`font-headline text-title-md ${
                            isSuspended ? 'text-on-surface-muted' : 'text-primary-deep'
                          }`}
                        >
                          {customer.name.charAt(0)}
                        </Text>
                      </View>
                    )}

                    <View className="flex-1 min-w-0 gap-xs">
                      <Text
                        className="font-title text-title-sm text-on-surface text-right"
                        numberOfLines={1}
                      >
                        {customer.name}
                        {customer.storeName ? ` • ${customer.storeName}` : ''}
                      </Text>
                      <Text
                        className="font-body text-body-sm text-on-surface-subtle text-right"
                        style={{ fontVariant: ['tabular-nums'] }}
                      >
                        {formatNumber(customer.ordersCount)} {STRINGS.admin.customerOrdersSuffix} •{' '}
                        {formatCurrency(customer.totalSpent)}
                      </Text>
                    </View>
                  </View>

                  <Badge
                    variant={isSuspended ? 'error' : 'mint'}
                    label={
                      isSuspended
                        ? STRINGS.admin.customerStatusSuspended
                        : STRINGS.admin.customerStatusActive
                    }
                  />
                </View>

                <View className="flex-row gap-xs pt-xs border-t border-outline-subtle">
                  <Button
                    variant="mint"
                    size="sm"
                    onPress={() => openCustomerModal(customer, 'details')}
                    className="flex-1"
                  >
                    <UserIcon size={14} color={colors.primary} />
                    <Text className="font-label-bold text-label-sm text-on-mint-surface">
                      التفاصيل
                    </Text>
                  </Button>

                  <Button
                    variant="mint-outline"
                    size="sm"
                    onPress={() => openCustomerModal(customer, 'edit')}
                    className="flex-1"
                  >
                    <Pencil size={14} color={colors.primary} />
                    <Text className="font-label-bold text-label-sm text-primary">
                      تعديل
                    </Text>
                  </Button>

                  <Button
                    variant="outline"
                    size="sm"
                    onPress={() => openCustomerModal(customer, 'orders')}
                    className="flex-1"
                  >
                    <ReceiptText size={14} color={colors.primary} />
                    <Text className="font-label-bold text-label-sm text-primary">
                      الطلبات
                    </Text>
                  </Button>
                </View>
              </Card>
            );
          }}
          ListFooterComponent={
            filteredCustomers.length > 0 ? (
              <View className="py-md items-center gap-xs">
                {hasMore ? <ActivityIndicator size="small" color={colors.primary} /> : null}
                <Text
                  className="font-body text-body-sm text-on-surface-subtle"
                  style={{ fontVariant: ['tabular-nums'] }}
                >
                  عرض {formatNumber(visibleCustomers.length)} من {formatNumber(filteredCustomers.length)}
                </Text>
              </View>
            ) : null
          }
        />
      )}

      {/* Customer Details / Edit / Orders Modal */}
      <Modal
        visible={selectedCustomer !== null && modalMode !== null}
        transparent
        animationType="fade"
        onRequestClose={closeCustomerModal}
      >
        <View className="flex-1 bg-on-surface/40 justify-end">
          <Pressable style={StyleSheet.absoluteFill} onPress={closeCustomerModal} />
          <KeyboardAvoidingView
            behavior={Platform.OS === 'ios' ? 'padding' : undefined}
            style={{ maxHeight: '90%' }}
            className="bg-surface-card rounded-t-xl p-lg gap-md border-t border-outline-subtle"
          >
            {selectedCustomer && modalMode === 'details' ? (
              <>
                <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
                  <Text className="font-headline text-title-lg text-on-surface">
                    {STRINGS.admin.customerDetailsBtn}
                  </Text>
                  <Pressable onPress={closeCustomerModal} hitSlop={8}>
                    <X size={20} color={colors.onSurfaceMuted} />
                  </Pressable>
                </View>

                <ScrollView
                  style={{ flexShrink: 1 }}
                  contentContainerClassName="gap-md pb-sm"
                  showsVerticalScrollIndicator={false}
                >
                  <View className="flex-row items-center justify-between gap-sm">
                    <View className="flex-1 gap-xs">
                      <Text className="font-headline text-title-md text-on-surface text-right">
                        {selectedCustomer.name}
                      </Text>
                      {selectedCustomer.storeName ? (
                        <View className="flex-row items-center gap-xs">
                          <Store size={14} color={colors.primary} />
                          <Text className="font-label text-body-sm text-primary text-right">
                            {selectedCustomer.storeName}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                    <Badge
                      variant={selectedCustomer.status === 'suspended' ? 'error' : 'mint'}
                      label={
                        selectedCustomer.status === 'suspended'
                          ? STRINGS.admin.customerStatusSuspended
                          : STRINGS.admin.customerStatusActive
                      }
                    />
                  </View>

                  {/* Phone + Call / WhatsApp */}
                  <View className="p-md rounded-lg bg-surface border border-outline-subtle gap-sm">
                    <Text className="font-label text-label-md text-on-surface-muted text-right">
                      {STRINGS.admin.customerPhoneLabel}
                    </Text>
                    <Text
                      className="font-headline text-title-md text-on-surface text-right"
                      style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}
                    >
                      {selectedCustomer.phone}
                    </Text>
                    {selectedCustomer.phone && selectedCustomer.phone !== 'غير مسجل' ? (
                      <View className="flex-row gap-sm pt-xs">
                        <Button
                          variant="primary"
                          size="sm"
                          onPress={() => handleCallCustomer(selectedCustomer.phone)}
                          className="flex-1"
                        >
                          <Phone size={15} color={colors.onPrimary} />
                          <Text className="font-label-bold text-label-md text-on-primary">
                            {STRINGS.admin.callCustomerBtn}
                          </Text>
                        </Button>
                        <Button
                          variant="mint-outline"
                          size="sm"
                          onPress={() => handleWhatsappCustomer(selectedCustomer.phone)}
                          className="flex-1"
                        >
                          <MessageCircle size={15} color={colors.primary} />
                          <Text className="font-label-bold text-label-md text-primary">
                            {STRINGS.admin.whatsappCustomerBtn}
                          </Text>
                        </Button>
                      </View>
                    ) : null}
                  </View>

                  {/* Address + Location */}
                  <View className="p-md rounded-lg bg-surface border border-outline-subtle gap-sm">
                    <Text className="font-label text-label-md text-on-surface-muted text-right">
                      {STRINGS.admin.customerAddressLabel} ({selectedCustomer.area})
                    </Text>
                    {selectedCustomer.manualAddress ? (
                      <Text className="font-title text-body-md text-on-surface text-right">
                        {selectedCustomer.manualAddress}
                      </Text>
                    ) : null}
                    <Text className="font-body text-body-sm text-on-surface-muted text-right">
                      {geoCustomerAddress}
                    </Text>
                    {customerCoordsText ? (
                      <Text
                        className="font-body text-body-sm text-primary text-right"
                        style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}
                      >
                        {customerCoordsText}
                      </Text>
                    ) : null}
                    <Button
                      variant="mint"
                      size="sm"
                      onPress={handleOpenLocation}
                    >
                      <MapPin size={15} color={colors.primary} />
                      <Text className="font-label-bold text-label-md text-on-mint-surface">
                        {STRINGS.admin.openLocationBtn}
                      </Text>
                      <ExternalLink size={14} color={colors.primary} />
                    </Button>
                  </View>

                  <View className="flex-row gap-sm">
                    <Button
                      variant="mint-outline"
                      size="md"
                      onPress={() => openCustomerModal(selectedCustomer, 'edit')}
                      className="flex-1"
                    >
                      <Pencil size={15} color={colors.primary} />
                      <Text className="font-label-bold text-label-md text-primary">
                        تعديل البيانات
                      </Text>
                    </Button>
                    <Button
                      variant={selectedCustomer.status === 'active' ? 'danger' : 'mint-outline'}
                      size="md"
                      isLoading={isUpdating}
                      label={STRINGS.admin.toggleCustomerStatus}
                      onPress={() => handleToggleStatus(selectedCustomer)}
                      className="flex-1"
                    />
                  </View>
                </ScrollView>
              </>
            ) : null}

            {selectedCustomer && modalMode === 'edit' ? (
              <>
                <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
                  <Text className="font-headline text-title-lg text-on-surface">
                    تعديل بيانات العميل
                  </Text>
                  <Pressable onPress={closeCustomerModal} hitSlop={8}>
                    <X size={20} color={colors.onSurfaceMuted} />
                  </Pressable>
                </View>

                <ScrollView
                  style={{ flexShrink: 1 }}
                  contentContainerClassName="gap-md pb-md"
                  keyboardShouldPersistTaps="handled"
                  showsVerticalScrollIndicator={true}
                >
                  <Input
                    label="اسم العميل"
                    value={editName}
                    onChangeText={setEditName}
                  />
                  <Input
                    label="رقم التليفون"
                    value={editPhone}
                    onChangeText={setEditPhone}
                    keyboardType="phone-pad"
                  />
                  <Input
                    label="اسم المحل"
                    placeholder="مثال: سوبر ماركت النور"
                    value={editStoreName}
                    onChangeText={setEditStoreName}
                  />
                  <AreaSelectField
                    label="المنطقة"
                    placeholder="اختر المنطقة"
                    value={editArea}
                    onChange={setEditArea}
                  />
                  <Input
                    label="العنوان المكتوب بالإيد"
                    placeholder="الشارع، رقم العقار، علامة مميزة"
                    value={editManualAddress}
                    onChangeText={setEditManualAddress}
                  />

                  {/* Location Controls */}
                  <View className="p-md rounded-lg bg-surface border border-outline-subtle gap-sm">
                    <Text className="font-label text-label-md text-on-surface text-right">
                      تحديد موقع العميل
                    </Text>
                    {editCoordsText ? (
                      <Text
                        className="font-body text-body-sm text-primary text-right"
                        style={{ writingDirection: 'ltr', fontVariant: ['tabular-nums'] }}
                      >
                        {editCoordsText}
                      </Text>
                    ) : (
                      <Text className="font-body text-body-sm text-on-surface-subtle text-right">
                        لم يتم تحديد إحداثيات بعد
                      </Text>
                    )}

                    <View className="flex-row gap-sm">
                      <View className="flex-1">
                        <Button
                          variant="mint-outline"
                          size="sm"
                          isLoading={locating}
                          onPress={handleDetectCurrentLocation}
                        >
                          <LocateFixed size={14} color={colors.primary} />
                          <Text className="font-label-bold text-label-sm text-primary">
                            موقعي الحالي
                          </Text>
                        </Button>
                      </View>
                      <View className="flex-1">
                        <Button
                          variant="mint"
                          size="sm"
                          onPress={() => setMapPickerOpen(true)}
                        >
                          <MapIcon size={14} color={colors.primary} />
                          <Text className="font-label-bold text-label-sm text-on-mint-surface">
                            من الخريطة
                          </Text>
                        </Button>
                      </View>
                    </View>

                    <View className="flex-row items-end gap-xs">
                      <View className="flex-1">
                        <Input
                          label="أو رابط من خرائط جوجل"
                          placeholder="https://maps.google.com/..."
                          value={mapsLink}
                          onChangeText={setMapsLink}
                        />
                      </View>
                      <Button
                        variant="outline"
                        size="sm"
                        isLoading={resolvingLink}
                        onPress={handleResolveMapsLink}
                      >
                        <Link2 size={14} color={colors.primary} />
                        <Text className="font-label-bold text-label-sm text-primary">
                          استخراج
                        </Text>
                      </Button>
                    </View>
                  </View>

                  <Input
                    label="كلمة المرور الجديدة (اختياري)"
                    placeholder="اتركه فارغاً إذا لا تريد تغييره"
                    value={editPassword}
                    onChangeText={setEditPassword}
                    secureTextEntry
                  />
                </ScrollView>

                <View className="pt-sm border-t border-outline-subtle">
                  <Button
                    variant="primary"
                    size="lg"
                    isLoading={isSavingDetails}
                    label={STRINGS.common.save}
                    onPress={handleSaveEdit}
                  />
                </View>
              </>
            ) : null}

            {selectedCustomer && modalMode === 'orders' ? (
              <>
                <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
                  <Text className="font-headline text-title-lg text-on-surface">
                    {STRINGS.admin.customerOrdersHistory} — {selectedCustomer.name}
                  </Text>
                  <Pressable onPress={closeCustomerModal} hitSlop={8}>
                    <X size={20} color={colors.onSurfaceMuted} />
                  </Pressable>
                </View>

                <ScrollView
                  style={{ flexShrink: 1 }}
                  contentContainerClassName="gap-sm pb-sm"
                  showsVerticalScrollIndicator={true}
                >
                  {customerOrders.filter((o) => o.customerId === selectedCustomer.id).length === 0 ? (
                    <EmptyState />
                  ) : (
                    customerOrders
                      .filter((o) => o.customerId === selectedCustomer.id)
                      .map((o) => (
                        <CustomerHistoryOrderCard
                          key={o.id}
                          order={o}
                          expanded={expandedOrderId === o.id}
                          onToggle={() =>
                            setExpandedOrderId((prev) => (prev === o.id ? null : o.id))
                          }
                        />
                      ))
                  )}
                </ScrollView>
              </>
            ) : null}
          </KeyboardAvoidingView>
        </View>
      </Modal>

      <MapLocationPickerModal
        visible={mapPickerOpen}
        initialLatitude={editCoords?.latitude}
        initialLongitude={editCoords?.longitude}
        onClose={() => setMapPickerOpen(false)}
        onConfirm={({ latitude, longitude }) => {
          setEditCoords({ latitude, longitude });
          showToast('تم تحديد الموقع من الخريطة بنجاح');
        }}
      />
    </SafeAreaView>
  );
}
