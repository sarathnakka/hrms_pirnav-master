import * as FileSystem from 'expo-file-system/legacy';

import { getPayslipPreview } from '../payslip/payslipApi';

const MAX_ADMIN_DOCUMENT_BYTES = 20 * 1024 * 1024;

export async function getAdminPayslipPreview(payslipId, token, filename) {
  const file = await getPayslipPreview(payslipId, token, { filename });
  const mime = String(file?.contentType || '').toLowerCase();
  if (!mime.includes('application/pdf') || !file?.size || file.size > MAX_ADMIN_DOCUMENT_BYTES) {
    if (file?.uri) await FileSystem.deleteAsync(file.uri, { idempotent: true }).catch(() => {});
    throw new Error('The payslip document is not a valid supported PDF.');
  }
  return file;
}

export async function cleanupAdminDocument(file) {
  if (file?.uri) await FileSystem.deleteAsync(file.uri, { idempotent: true }).catch(() => {});
}
