import { Check, ChevronDown, MapPin, X } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';
import { Input } from '@/components/ui/Input';
import { useServiceAreas } from '@/features/profile/hooks/useProfile';
import { colors } from '@/theme/tokens';

interface AreaSelectFieldProps {
  label?: string;
  placeholder?: string;
  value: string;
  onChange: (areaValue: string) => void;
  error?: string;
}

/**
 * Flat dropdown-style modal selector backed by Admin-configured Service Areas (e.g. البيطاش، الهانوفيل),
 * falling back to manual text entry only when no areas have been configured yet.
 */
export function AreaSelectField({
  label = 'المنطقة',
  placeholder = 'اختر المنطقة',
  value,
  onChange,
  error,
}: AreaSelectFieldProps) {
  const { data: areas = [] } = useServiceAreas();
  const [open, setOpen] = useState(false);

  if (areas.length === 0) {
    return (
      <Input
        label={label}
        placeholder={placeholder}
        value={value}
        onChangeText={onChange}
        error={error}
        startIcon={<MapPin size={18} color={colors.onSurfaceSubtle} />}
      />
    );
  }

  return (
    <View className="gap-xs">
      {label ? (
        <Text className="font-label text-label-md text-on-surface text-right">{label}</Text>
      ) : null}

      <Pressable
        onPress={() => setOpen(true)}
        accessibilityRole="button"
        accessibilityLabel={label}
        className={`flex-row items-center justify-between bg-surface-card border rounded-md px-md min-h-[46px] ${
          error ? 'border-error' : 'border-outline-subtle'
        }`}
      >
        <View className="flex-row items-center gap-sm flex-1 min-w-0">
          <MapPin size={18} color={colors.onSurfaceSubtle} />
          <Text
            className={`font-body text-body-md flex-1 text-right ${
              value ? 'text-on-surface' : 'text-on-surface-subtle'
            }`}
            numberOfLines={1}
          >
            {value || placeholder}
          </Text>
        </View>
        <ChevronDown size={18} color={colors.onSurfaceMuted} />
      </Pressable>

      {error ? (
        <Text className="font-body text-body-sm text-error text-right">{error}</Text>
      ) : null}

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          className="flex-1 bg-on-surface/40 justify-end"
          onPress={() => setOpen(false)}
        >
          <Pressable
            onPress={(e) => e.stopPropagation()}
            className="bg-surface-card rounded-t-xl p-lg gap-md border-t border-outline-subtle max-h-[70%]"
          >
            <View className="flex-row items-center justify-between pb-sm border-b border-outline-subtle">
              <Text className="font-headline text-title-lg text-on-surface">
                {label || 'اختر المنطقة'}
              </Text>
              <Pressable onPress={() => setOpen(false)} hitSlop={8}>
                <X size={20} color={colors.onSurfaceMuted} />
              </Pressable>
            </View>

            <ScrollView contentContainerClassName="gap-sm pb-md" showsVerticalScrollIndicator={false}>
              {areas.map((area) => {
                const isSelected = value === area.name;
                return (
                  <Pressable
                    key={area.id}
                    onPress={() => {
                      onChange(area.name);
                      setOpen(false);
                    }}
                    className={`flex-row items-center justify-between px-md py-md rounded-md border ${
                      isSelected
                        ? 'bg-mint-surface border-primary'
                        : 'bg-surface border-outline-subtle'
                    }`}
                  >
                    <Text className="font-title text-title-sm text-on-surface text-right">
                      {area.name}
                    </Text>
                    {isSelected ? <Check size={16} color={colors.primary} /> : null}
                  </Pressable>
                );
              })}
            </ScrollView>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}
