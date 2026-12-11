import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { User, UserAccountStatus } from '@/types/domain';
import {
  fetchCustomerAddresses,
  fetchCustomerDirectory,
  fetchCustomers,
  updateCustomerDetails,
  updateCustomerStatus,
  type UpdateCustomerDetailsPayload,
} from '../api/customersApi';

export const customerKeys = {
  all: ['customers'] as const,
  directory: ['customers', 'directory'] as const,
  addresses: (customerId: string) => ['customers', customerId, 'addresses'] as const,
};

export function useCustomers() {
  return useQuery({
    queryKey: customerKeys.all,
    queryFn: fetchCustomers,
  });
}

export function useCustomerDirectory(enabled = true) {
  return useQuery({
    queryKey: customerKeys.directory,
    queryFn: fetchCustomerDirectory,
    enabled,
    staleTime: 60_000,
  });
}

export function useCustomerAddresses(customerId: string | null) {
  return useQuery({
    queryKey: customerKeys.addresses(customerId ?? ''),
    queryFn: () => fetchCustomerAddresses(customerId!),
    enabled: Boolean(customerId),
  });
}

export function useUpdateCustomerStatus() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ customerId, status }: { customerId: string; status: UserAccountStatus }) =>
      updateCustomerStatus(customerId, status),
    onMutate: async ({ customerId, status }) => {
      await qc.cancelQueries({ queryKey: customerKeys.all });
      const previous = qc.getQueryData<User[]>(customerKeys.all);
      qc.setQueryData<User[]>(customerKeys.all, (old) =>
        old?.map((c) => (c.id === customerId ? { ...c, status } : c)),
      );
      return { previous };
    },
    onError: (_err, _vars, ctx) => {
      if (ctx?.previous) qc.setQueryData(customerKeys.all, ctx.previous);
    },
    onSettled: () => qc.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useUpdateCustomerDetails() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (payload: UpdateCustomerDetailsPayload) => updateCustomerDetails(payload),
    onSuccess: (updated) => {
      void qc.invalidateQueries({ queryKey: customerKeys.all });
      void qc.invalidateQueries({ queryKey: customerKeys.addresses(updated.id) });
    },
  });
}
