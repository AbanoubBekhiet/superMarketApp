import { Redirect } from 'expo-router';
import { AdminAreasScreen } from '@/features/admin/screens/AdminAreasScreen';
import { useAuthStore } from '@/store/authStore';

export default function AdminAreasRootRoute() {
  const user = useAuthStore((s) => s.user);
  if (!user) return <Redirect href="/(auth)/login" />;
  if (user.role !== 'admin' && user.role !== 'sub_admin') return <Redirect href="/(user)/(tabs)" />;
  return <AdminAreasScreen />;
}
