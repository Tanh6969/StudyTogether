import { useEffect, useState } from 'react';

type PreviewKind = 'audio' | 'video';
type PreviewResult = { deviceId: string; stream: MediaStream | null; failed: boolean };

export function usePreviewDevice(
  kind: PreviewKind,
  enabled: boolean,
  deviceId: string,
  onDevices: (devices: MediaDeviceInfo[]) => void,
) {
  const [result, setResult] = useState<PreviewResult | null>(null);

  useEffect(() => {
    setResult(null);
    if (!enabled) return;

    let disposed = false;
    let stream: MediaStream | null = null;
    const device = deviceId ? { deviceId: { exact: deviceId } } : true;
    const constraints = kind === 'video' ? { video: device, audio: false } : { audio: device, video: false };

    void (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia(constraints);
      } catch {
        if (!disposed) setResult({ deviceId, stream: null, failed: true });
        return;
      }
      if (disposed) {
        stream.getTracks().forEach((track) => track.stop());
        return;
      }
      setResult({ deviceId, stream, failed: false });

      // Device labels can become available after capture. Enumeration failure
      // must not invalidate a working stream.
      try {
        const devices = await navigator.mediaDevices.enumerateDevices();
        if (!disposed) onDevices(devices);
      } catch {
        // The system default remains usable even if the picker cannot be populated.
      }
    })();

    return () => {
      disposed = true;
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [kind, enabled, deviceId, onDevices]);

  const current = enabled && result?.deviceId === deviceId ? result : null;
  return { stream: current?.stream ?? null, pending: enabled && !current, failed: current?.failed ?? false };
}
