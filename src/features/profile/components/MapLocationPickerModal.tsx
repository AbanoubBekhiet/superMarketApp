import * as Location from 'expo-location';
import { Check, LocateFixed, X } from 'lucide-react-native';
import { useMemo, useRef, useState, type ComponentType } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { WebView, type WebViewMessageEvent, type WebViewProps } from 'react-native-webview';
import { Button } from '@/components/ui/Button';
import { STRINGS } from '@/constants/strings';
import { formatLatLngCoords, reverseGeocodeCoords, useResolvedGeoAddress } from '@/lib/geocoding';
import { useUiStore } from '@/store/uiStore';
import { colors } from '@/theme/tokens';

const MapWebView = WebView as unknown as ComponentType<
  WebViewProps & { ref?: React.Ref<WebView> }
>;

const DEFAULT_COORDS = { latitude: 31.2001, longitude: 29.9187 };

interface MapLocationPickerModalProps {
  visible: boolean;
  initialLatitude?: number | null;
  initialLongitude?: number | null;
  onClose: () => void;
  onConfirm: (result: {
    latitude: number;
    longitude: number;
    street?: string;
    area?: string;
  }) => void;
}

function buildLeafletHtml(lat: number, lng: number): string {
  return `<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=1.0, user-scalable=no" />
  <link rel="stylesheet" href="https://unpkg.com/leaflet@1.9.4/dist/leaflet.css" />
  <style>
    html, body, #map { margin: 0; padding: 0; width: 100%; height: 100%; }
  </style>
</head>
<body>
  <div id="map"></div>
  <script src="https://unpkg.com/leaflet@1.9.4/dist/leaflet.js"></script>
  <script>
    var map = L.map('map').setView([${lat}, ${lng}], 15);
    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: ''
    }).addTo(map);
    var marker = L.marker([${lat}, ${lng}], { draggable: true }).addTo(map);

    function emitCoords(newLat, newLng) {
      if (window.ReactNativeWebView) {
        window.ReactNativeWebView.postMessage(JSON.stringify({ latitude: newLat, longitude: newLng }));
      }
    }

    map.on('click', function(e) {
      marker.setLatLng(e.latlng);
      emitCoords(e.latlng.lat, e.latlng.lng);
    });

    marker.on('dragend', function() {
      var pos = marker.getLatLng();
      emitCoords(pos.lat, pos.lng);
    });

    window.moveMarkerTo = function(newLat, newLng) {
      marker.setLatLng([newLat, newLng]);
      map.setView([newLat, newLng], 16, { animate: true });
    };
  </script>
</body>
</html>`;
}

/**
 * Interactive OpenStreetMap/Leaflet modal letting the user tap/drag to pick a specific location
 * or jump to their live GPS location.
 */
export function MapLocationPickerModal({
  visible,
  initialLatitude,
  initialLongitude,
  onClose,
  onConfirm,
}: MapLocationPickerModalProps) {
  const showToast = useUiStore((s) => s.showToast);
  const webViewRef = useRef<WebView>(null);

  const startCoords = useMemo(
    () => ({
      latitude: initialLatitude ?? DEFAULT_COORDS.latitude,
      longitude: initialLongitude ?? DEFAULT_COORDS.longitude,
    }),
    [initialLatitude, initialLongitude],
  );

  const [selectedCoords, setSelectedCoords] = useState<{ latitude: number; longitude: number } | null>(
    null,
  );
  const [locating, setLocating] = useState(false);
  const [confirming, setConfirming] = useState(false);

  const activeCoords = selectedCoords ?? startCoords;
  const { address: previewAddress } = useResolvedGeoAddress({
    latitude: activeCoords.latitude,
    longitude: activeCoords.longitude,
    fallback: formatLatLngCoords(activeCoords.latitude, activeCoords.longitude),
  });

  const mapHtml = useMemo(
    () => buildLeafletHtml(startCoords.latitude, startCoords.longitude),
    [startCoords.latitude, startCoords.longitude],
  );

  const handleClose = () => {
    setSelectedCoords(null);
    onClose();
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    try {
      const data = JSON.parse(event.nativeEvent.data) as {
        latitude?: number;
        longitude?: number;
      };
      if (typeof data.latitude === 'number' && typeof data.longitude === 'number') {
        setSelectedCoords({ latitude: data.latitude, longitude: data.longitude });
      }
    } catch {
      // Ignore malformed messages
    }
  };

  const handleUseCurrentLocation = async () => {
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
      const { latitude, longitude } = pos.coords;
      setSelectedCoords({ latitude, longitude });
      webViewRef.current?.injectJavaScript(`window.moveMarkerTo(${latitude}, ${longitude}); true;`);
      showToast(STRINGS.auth.locationDetected);
    } catch {
      showToast(STRINGS.auth.locationFailed, 'error');
    } finally {
      setLocating(false);
    }
  };

  const handleConfirm = async () => {
    setConfirming(true);
    try {
      const geo = await reverseGeocodeCoords(activeCoords.latitude, activeCoords.longitude);
      onConfirm({
        latitude: activeCoords.latitude,
        longitude: activeCoords.longitude,
        street: geo?.street,
        area: geo?.area,
      });
      setSelectedCoords(null);
      onClose();
    } finally {
      setConfirming(false);
    }
  };

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose}>
      <SafeAreaView className="flex-1 bg-surface">
        <View className="bg-surface-card border-b border-outline-subtle px-page-x py-md flex-row items-center justify-between gap-md">
          <Text className="font-headline text-title-lg text-on-surface">
            تحديد الموقع على الخريطة
          </Text>
          <Pressable onPress={handleClose} hitSlop={8}>
            <X size={22} color={colors.onSurfaceMuted} />
          </Pressable>
        </View>

        <View className="flex-1 relative">
          <MapWebView
            ref={webViewRef}
            source={{ html: mapHtml }}
            onMessage={handleMessage}
            javaScriptEnabled
            domStorageEnabled
            style={{ flex: 1 }}
          />
        </View>

        <View className="bg-surface-card border-t border-outline-subtle p-lg gap-md">
          <View className="gap-xs">
            <Text className="font-title text-title-sm text-on-surface text-right">
              اضغط على الخريطة أو اسحب العلامة لتحديد موقع التوصيل:
            </Text>
            <Text className="font-body text-body-sm text-on-surface-muted text-right">
              {previewAddress}
            </Text>
          </View>

          <View className="flex-row gap-sm">
            <View className="flex-1">
              <Button
                variant="mint-outline"
                size="md"
                isLoading={locating}
                onPress={handleUseCurrentLocation}
              >
                <LocateFixed size={16} color={colors.primary} />
                <Text className="font-label-bold text-label-md text-primary">
                  موقعي الحالي
                </Text>
              </Button>
            </View>
            <View className="flex-1">
              <Button
                variant="primary"
                size="md"
                isLoading={confirming}
                onPress={handleConfirm}
              >
                <Check size={16} color={colors.onPrimary} />
                <Text className="font-label-bold text-label-md text-on-primary">
                  تأكيد الموقع
                </Text>
              </Button>
            </View>
          </View>
        </View>
      </SafeAreaView>
    </Modal>
  );
}
