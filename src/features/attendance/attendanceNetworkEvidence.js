import { requireOptionalNativeModule } from 'expo-modules-core';
import { Platform } from 'react-native';

const UNKNOWN_EVIDENCE = Object.freeze({ isVpnOrProxyDetected: null, networkTransport: 'unknown' });
const EVIDENCE_TIMEOUT_MS = 1500;
const TRANSPORTS = new Set(['wifi', 'cellular', 'ethernet', 'unknown', 'vpn', 'wifi+vpn', 'cellular+vpn', 'ethernet+vpn']);

export function normalizeNetworkEvidence(value) {
  const detected = value?.vpnOrProxyDetected;
  const transport = value?.transport;
  if (typeof detected !== 'boolean' && detected !== null) return UNKNOWN_EVIDENCE;
  if (typeof transport !== 'string' || !TRANSPORTS.has(transport)) return UNKNOWN_EVIDENCE;
  if (detected === false && transport.includes('vpn')) return UNKNOWN_EVIDENCE;
  return { isVpnOrProxyDetected: detected, networkTransport: transport };
}

export async function getAttendanceNetworkEvidence({
  platform = Platform.OS,
  nativeModule,
  timeoutMs = EVIDENCE_TIMEOUT_MS,
} = {}) {
  if (platform !== 'android') return UNKNOWN_EVIDENCE;
  let timer;
  try {
    const module = nativeModule === undefined
      ? requireOptionalNativeModule('AttendanceNetworkEvidence')
      : nativeModule;
    if (typeof module?.getNetworkEvidence !== 'function') return UNKNOWN_EVIDENCE;
    const result = await Promise.race([
      module.getNetworkEvidence(),
      new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('network-evidence-timeout')), timeoutMs); }),
    ]);
    return normalizeNetworkEvidence(result);
  } catch {
    return UNKNOWN_EVIDENCE;
  } finally {
    clearTimeout(timer);
  }
}
