import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { Order, OrderItem, OrderStatus } from '@/types/domain';
import {
  createOrder,
  customerUpdateOrderItems,
  fetchOrders,
  staffUpdateOrderItems,
  updateOrderStatus,
  type CreateOrderPayload,
} from '../api/ordersApi';

export const orderKeys = {
  all: ['orders'] as const,
  list: (params: { customerId?: string; status?: string }) => ['orders', params] as const,
};

export function useOrders(params: { customerId?: string; status?: string } = {}) {
  return useQuery({
    queryKey: orderKeys.list(params),
    queryFn: () => fetchOrders(params),
    refetchInterval: 20_000,
    refetchOnWindowFocus: true,
  });
}

export function useCreateOrder() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: CreateOrderPayload) => createOrder(payload),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useUpdateOrderStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, status }: { orderId: string; status: OrderStatus }) =>
      updateOrderStatus(orderId, status),
    onMutate: async ({ orderId, status }) => {
      await qc.cancelQueries({ queryKey: orderKeys.all });
      const previous = qc.getQueriesData<Order[]>({ queryKey: orderKeys.all });
      qc.setQueriesData<Order[]>({ queryKey: orderKeys.all }, (old) =>
        old?.map((o) => (o.id === orderId ? { ...o, status } : o)),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      ctx?.previous.forEach(([key, data]) => qc.setQueryData(key, data));
    },
    onSettled: () => {
      qc.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useStaffUpdateOrderItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, items }: { orderId: string; items: OrderItem[] }) =>
      staffUpdateOrderItems(orderId, items),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}

export function useCustomerUpdateOrderItems() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({
      orderId,
      items,
    }: {
      orderId: string;
      items: { productId: string; quantity: number }[];
    }) => customerUpdateOrderItems(orderId, items),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: orderKeys.all });
    },
  });
}
