import * as FileSystem from 'expo-file-system/legacy';

const SELFIE_DIRECTORY = FileSystem.cacheDirectory
  ? `${FileSystem.cacheDirectory}attendance-selfies/`
  : '';
export const MAX_ATTENDANCE_SELFIE_BYTES = 5 * 1024 * 1024;

export async function prepareAttendanceSelfie(photo, attendanceType) {
  if (!photo?.uri || !SELFIE_DIRECTORY) {
    throw new Error('The captured selfie could not be prepared. Please retake it.');
  }

  await FileSystem.makeDirectoryAsync(SELFIE_DIRECTORY, { intermediates: true });
  const prefix = attendanceType === 'checkout' ? 'checkout' : 'checkin';
  const name = `peoplehrsync-${prefix}-${Date.now()}.jpg`;
  const uri = `${SELFIE_DIRECTORY}${name}`;
  await FileSystem.copyAsync({ from: photo.uri, to: uri });
  const info = await FileSystem.getInfoAsync(uri);

  if (!info.exists || Number(info.size || 0) <= 0) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
    throw new Error('The captured selfie is empty. Please retake it.');
  }

  if (Number(info.size) > MAX_ATTENDANCE_SELFIE_BYTES) {
    await FileSystem.deleteAsync(uri, { idempotent: true });
    throw new Error('The captured selfie is larger than 5 MB. Please retake it.');
  }

  return {
    uri,
    name,
    fileName: name,
    type: 'image/jpeg',
    mimeType: 'image/jpeg',
    size: Number(info.size || 0),
  };
}

export async function removeAttendanceSelfie(selfie) {
  const uri = typeof selfie === 'string' ? selfie : selfie?.uri;
  if (!uri || !SELFIE_DIRECTORY || !uri.startsWith(SELFIE_DIRECTORY)) return;

  try {
    await FileSystem.deleteAsync(uri, { idempotent: true });
  } catch {
    // Temporary-file cleanup must never interrupt attendance recovery.
  }
}

