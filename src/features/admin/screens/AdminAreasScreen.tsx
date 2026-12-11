import { router } from 'expo-router';
import { ArrowRight, MapPin, Pencil, Plus, Trash2, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Input } from '@/components/ui/Input';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { EmptyState, ErrorState, ListSkeleton } from '@/components/ui/StateViews';
import { STRINGS } from '@/constants/strings';
import {
  useCreateServiceArea,
  useDeleteServiceArea,
  useServiceAreas,
  useUpdateServiceArea,
} from '@/features/profile/hooks/useProfile';
import { formatCurrency, formatNumber } from '@/lib/format';
import { useUiStore } from '@/store/uiStore';
import { colors } from '@/theme/tokens';
import type { ServiceArea } from '@/types/domain';

/**
 * Dedicated mobile admin & sub-admin screen for managing delivery areas via a modal.
 */
export function AdminAreasScreen() {
  const showToast = useUiStore((s) => s.showToast);
  const { data: areas = [], isLoading, isError, refetch } = useServiceAreas();
  const { mutateAsync: addArea, isPending: addingArea } = useCreateServiceArea();
  const { mutateAsync: editArea, isPending: editingArea } = useUpdateServiceArea();
  const { mutateAsync: removeArea } = useDeleteServiceArea();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<ServiceArea | null>(null);
  const [areaName, setAreaName] = useState('');
  const [minItemsInput, setMinItemsInput] = useState('0');
  const [minTotalInput, setMinTotalInput] = useState('0');

  const openAddModal = () => {
    setEditingItem(null);
    setAreaName('');
    setMinItemsInput('0');
    setMinTotalInput('0');
    setModalOpen(true);
  };

  const openEditModal = (area: ServiceArea) => {
    setEditingItem(area);
    setAreaName(area.name);
    setMinItemsInput(String(area.minItemsCount ?? 0));
    setMinTotalInput(String(area.minOrderTotal ?? 0));
    setModalOpen(true);
  };

  const closeModal = () => {
    setModalOpen(false);
    setEditingItem(null);
  };

  const handleSaveArea = async () => {
    const cleanName = areaName.trim();
    if (!cleanName) {
      showToast(STRINGS.common.requiredField, 'error');
      return;
    }

    const parsedMinItems = Number(minItemsInput.trim() || '0');
    const parsedMinTotal = Number(minTotalInput.trim() || '0');
    if (
      !Number.isFinite(parsedMinItems) ||
      parsedMinItems < 0 ||
      !Number.isFinite(parsedMinTotal) ||
      parsedMinTotal < 0
    ) {
      showToast('يرجى إدخال قيم صحيحة للحد الأدنى', 'error');
      return;
    }

    try {
      if (editingItem) {
        await editArea({
          id: editingItem.id,
          name: cleanName,
          minItemsCount: Math.floor(parsedMinItems),
          minOrderTotal: parsedMinTotal,
        });
        showToast('تم تحديث المنطقة بنجاح');
      } else {
        await addArea({
          name: cleanName,
          minItemsCount: Math.floor(parsedMinItems),
          minOrderTotal: parsedMinTotal,
        });
        showToast('تم إضافة المنطقة بنجاح');
      }
      closeModal();
    } catch {
      showToast(STRINGS.common.errorMessage, 'error');
    }
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-surface">
      <ScreenHeader
        title="إدارة المناطق"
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
        leftSlot={<Badge variant="mint" label={`${formatNumber(areas.length)} منطقة`} />}
      />

      <ScrollView
        contentContainerClassName="px-page-x pt-base pb-xl gap-section"
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Button variant="primary" size="lg" onPress={openAddModal}>
          <Plus size={18} color={colors.onPrimary} />
          <Text className="font-label-bold text-label-md text-on-primary">إضافة المنطقة</Text>
        </Button>

        {isLoading ? (
          <ListSkeleton count={3} />
        ) : isError ? (
          <ErrorState onRetry={refetch} />
        ) : areas.length === 0 ? (
          <EmptyState
            title="لا توجد مناطق مضافة بعد"
            subtitle="اضغط على زر إضافة المنطقة لإضافة منطقة جديدة وتحديد حدودها."
          />
        ) : (
          <Card className="gap-sm">
            {areas.map((area, idx) => (
              <View
                key={area.id}
                className={`py-md flex-row items-center justify-between gap-sm ${
                  idx < areas.length - 1 ? 'border-b border-outline-subtle' : ''
                }`}
              >
                <View className="flex-row items-center gap-sm flex-1 min-w-0">
                  <View className="w-9 h-9 rounded-md bg-mint-surface items-center justify-center shrink-0">
                    <MapPin size={16} color={colors.primary} />
                  </View>
                  <View className="flex-1 min-w-0 gap-xs">
                    <Text
                      className="font-title text-title-sm text-on-surface text-right"
                      numberOfLines={1}
                    >
                      {area.name}
                    </Text>
                    <Text className="font-body text-body-sm text-on-surface-subtle text-right">
                      {area.minItemsCount > 0
                        ? `الأصناف ≥ ${formatNumber(area.minItemsCount)}`
                        : 'الأصناف: بدون حد'}
                      {' • '}
                      {area.minOrderTotal > 0
                        ? `الفاتورة ≥ ${formatCurrency(area.minOrderTotal)}`
                        : 'الفاتورة: بدون حد'}
                    </Text>
                  </View>
                </View>
                <View className="flex-row items-center gap-xs shrink-0">
                  <Pressable
                    onPress={() => openEditModal(area)}
                    hitSlop={8}
                    accessibilityLabel={STRINGS.common.edit}
                    className="w-9 h-9 rounded-full bg-mint-surface items-center justify-center"
                  >
                    <Pencil size={15} color={colors.primary} />
                  </Pressable>
                  <Pressable
                    onPress={async () => {
                      try {
                        await removeArea(area.id);
                        showToast('تم حذف المنطقة');
                      } catch {
                        showToast(STRINGS.common.errorMessage, 'error');
                      }
                    }}
                    hitSlop={8}
                    accessibilityLabel={STRINGS.common.delete}
                    className="w-9 h-9 rounded-full bg-surface items-center justify-center"
                  >
                    <Trash2 size={16} color={colors.error} />
                  </Pressable>
                </View>
              </View>
            ))}
          </Card>
        )}
      </ScrollView>

      {/* Add / Edit Area Modal */}
      <Modal
        visible={modalOpen}
        transparent
        animationType="fade"
        onRequestClose={closeModal}
      >
        <Pressable
          className="flex-1 bg-on-surface/40 justify-center px-page-x"
          onPress={closeModal}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="bg-surface-card rounded-xl p-lg gap-md border border-outline-subtle"
          >
            <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
              <Text className="font-headline text-title-lg text-on-surface">
                {editingItem ? 'تعديل بيانات المنطقة' : 'إضافة منطقة جديدة'}
              </Text>
              <Pressable onPress={closeModal} hitSlop={8}>
                <X size={20} color={colors.onSurfaceMuted} />
              </Pressable>
            </View>

            <Input
              label="اسم المنطقة"
              placeholder="مثال: البيطاش أو الهانوفيل"
              value={areaName}
              onChangeText={setAreaName}
            />
            <Input
              label="الحد الأدنى لعدد الأصناف في الفاتورة"
              placeholder="مثال: 3 (أو 0 لعدم التقييد)"
              value={minItemsInput}
              onChangeText={setMinItemsInput}
              keyboardType="number-pad"
            />
            <Input
              label="الحد الأدنى لقيمة التوتال للفاتورة (ج.م)"
              placeholder="مثال: 500 (أو 0 لعدم التقييد)"
              value={minTotalInput}
              onChangeText={setMinTotalInput}
              keyboardType="decimal-pad"
            />

            <View className="flex-row items-center gap-sm pt-xs">
              <Button
                variant="primary"
                size="md"
                isLoading={addingArea || editingArea}
                label={STRINGS.common.save}
                onPress={handleSaveArea}
                className="flex-1"
              />
              <Button
                variant="outline"
                size="md"
                label={STRINGS.common.cancel}
                onPress={closeModal}
              />
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </SafeAreaView>
  );
}
