"use client";

import { Mic } from "lucide-react";
import { useCallback, useEffect, useState } from "react";

export interface AudioInput {
  deviceId: string;
  label: string;
}

/** Audio inputs, refreshed when devices change. Labels appear once mic permission is granted. */
export function useAudioInputs() {
  const [inputs, setInputs] = useState<AudioInput[]>([]);

  const refresh = useCallback(async () => {
    if (typeof navigator === "undefined" || !navigator.mediaDevices?.enumerateDevices) return;
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setInputs(
        devices
          .filter((device) => device.kind === "audioinput" && device.deviceId)
          .map((device, index) => ({ deviceId: device.deviceId, label: device.label || `Microphone ${index + 1}` }))
      );
    } catch {
      setInputs([]);
    }
  }, []);

  useEffect(() => {
    void refresh();
    navigator.mediaDevices?.addEventListener?.("devicechange", refresh);
    return () => navigator.mediaDevices?.removeEventListener?.("devicechange", refresh);
  }, [refresh]);

  return { inputs, refresh };
}

interface DevicePickerProps {
  inputs: AudioInput[];
  value: string;
  onChange: (deviceId: string) => void;
}

export function DevicePicker({ inputs, value, onChange }: DevicePickerProps) {
  if (inputs.length === 0) return null;

  return (
    <label className="flex h-12 items-center gap-2.5 rounded-2xl bg-lilac-100 px-4">
      <Mic aria-hidden className="h-5 w-5 shrink-0 text-ink-500" />
      <span className="sr-only">Microphone</span>
      <select
        value={value}
        onChange={(event) => onChange(event.target.value)}
        className="min-w-0 flex-1 truncate bg-transparent text-base font-semibold focus:outline-none"
      >
        {inputs.map((input) => (
          <option key={input.deviceId} value={input.deviceId}>
            {input.label}
          </option>
        ))}
      </select>
    </label>
  );
}
