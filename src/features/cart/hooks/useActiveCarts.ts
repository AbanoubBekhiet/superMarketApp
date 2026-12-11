import { useEffect } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { collection, onSnapshot } from 'firebase/firestore';
import {
  fetchActiveCarts,
  saveUserCart,
  type CartOwnerMeta,
} from '@/features/cart/api/cartApi';
import { firestoreDb } from '@/services/firebase/app';
import { useAuthStore } from '@/store/authStore';
import type { ActiveCart, CartItem } from '@/types/domain';

export const activeCartKeys = {
  all: ['active-carts'] as const,
};

export function useActiveCarts() {
  const user = useAuthStore((s) => s.user);
  const isStaff = user?.role === 'admin' || user?.role === 'sub_admin';
  const qc = useQueryClient();

  useEffect(() => {
    if (!isStaff) return undefined;
    let initial = true;
    const unsub = onSnapshot(
      collection(firestoreDb, 'carts'),
      () => {
        if (initial) {
          initial = false;
          return;
        }
        void qc.invalidateQueries({ queryKey: activeCartKeys.all });
      },
      () => undefined,
    );
    return () => unsub();
  }, [isStaff, qc]);

  return useQuery({
    queryKey: activeCartKeys.all,
    queryFn: fetchActiveCarts,
    enabled: isStaff,
  });
}

export function useStaffUpdateCustomerCart() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ owner, items }: { owner: CartOwnerMeta; items: CartItem[] }) =>
      saveUserCart(owner, items),
    onMutate: async ({ owner, items }) => {
      await qc.cancelQueries({ queryKey: activeCartKeys.all });
      const previous = qc.getQueryData<ActiveCart[]>(activeCartKeys.all);
      const valid = items.filter((i) => i.productId && i.quantity > 0);
      const itemsCount = valid.reduce((sum, i) => sum + i.quantity, 0);
      const subtotal = Number(
        valid.reduce((sum, i) => sum + i.unitPrice * i.quantity, 0).toFixed(2),
      );
      qc.setQueryData<ActiveCart[]>(activeCartKeys.all, (old) => {
        const list = old ?? [];
        const existing = list.find((c) => c.userId === owner.userId);
        const nextCart: ActiveCart = {
          ...(existing ?? {
            userId: owner.userId,
            customerName: owner.customerName,
            customerPhone: owner.customerPhone,
            customerArea: owner.customerArea,
          }),
          items: valid,
          itemsCount,
          subtotal,
          updatedAt: new Date().toISOString(),
        };
        const without = list.filter((c) => c.userId !== owner.userId);
        return itemsCount > 0 ? [nextCart, ...without] : without;
      });
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(activeCartKeys.all, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: activeCartKeys.all }),
  });
}
