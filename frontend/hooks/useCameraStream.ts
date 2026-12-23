'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

export type CameraState = 'starting' | 'active' | 'error';

/**
 * Manages the rear-facing `getUserMedia` camera stream lifecycle: starting the
 * feed, mapping permission/device errors, attaching to `<video>`, and always
 * stopping every track on stop or unmount so the camera indicator turns off.
 */
export function useCameraStream() {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraState, setCameraState] = useState<CameraState>('starting');
  const [cameraError, setCameraError] = useState<string | null>(null);

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
  }, []);

  const startCamera = useCallback(async () => {
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraState('error');
      setCameraError('This browser does not expose a camera to web pages.');
      return;
    }
    setCameraState('starting');
    setCameraError(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: { ideal: 'environment' } },
        audio: false,
      });
      streamRef.current = stream;
      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play().catch(() => {});
      }
      setCameraState('active');
    } catch (err) {
      setCameraState('error');
      if (
        err instanceof Error &&
        (err.name === 'NotAllowedError' || err.name === 'SecurityError')
      ) {
        setCameraError(
          'Camera permission was denied. Allow camera access for this site to hunt with AR.',
        );
      } else {
        setCameraError(err instanceof Error ? err.message : 'Could not start the camera.');
      }
    }
  }, []);

  useEffect(() => stopCamera, [stopCamera]);

  return {
    videoRef,
    cameraState,
    cameraError,
    startCamera,
    stopCamera,
  };
}
